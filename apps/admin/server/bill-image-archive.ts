import type { AdminDatabase } from './d1.ts';
import { ApiProblem, digest } from './http.ts';
import type { ArchiveDriveStore } from './drive-images.ts';
import { sameImage, type R2ImageStore, type StoredImage } from './images.ts';

type ArchiveRow = StoredImage & {
  objectId: string;
  reservedId: string | null;
  reservedFolder: string | null;
  driveId: string;
  driveFolder: string | null;
  attempts: number;
  rootId: string | null;
  businessDate: string;
  billCode: string;
  photoNumber: number;
};

const day = 86_400_000;
const hour = 3_600_000;
const projection = `bill_id AS billId, id AS imageId, preview_object_id AS objectId,
  mime_type AS mime, size_bytes AS size, upload_digest AS digest, drive_file_id AS driveId,
  drive_folder_id AS driveFolder, archive_drive_id AS reservedId,
  archive_folder_id AS reservedFolder, archive_attempts AS attempts, archive_root_id AS rootId,
  sort_order + 1 AS photoNumber,
  (SELECT business_date FROM bills WHERE id = bill_images.bill_id) AS businessDate,
  (SELECT bill_code FROM bills WHERE id = bill_images.bill_id) AS billCode`;

async function archiveFolder(db: AdminDatabase, drive: ArchiveDriveStore, parentId: string, name: string, requestId: string) {
  const read = () => db.prepare(`
    SELECT drive_id AS id, ready FROM bill_archive_folders WHERE parent_id = ? AND name = ?
  `).bind(parentId, name).first<{ id: string; ready: number }>();
  let folder = await read();
  if (!folder) {
    const id = await drive.reserve(requestId);
    await db.prepare(`
      INSERT INTO bill_archive_folders (parent_id, name, drive_id) VALUES (?, ?, ?)
      ON CONFLICT (parent_id, name) DO NOTHING
    `).bind(parentId, name, id).all();
    folder = await read();
    if (!folder) throw new Error('archive_folder_unavailable');
  }
  if (!folder.ready) {
    await drive.ensureFolder(folder.id, parentId, name, requestId);
    await db.prepare(`
      UPDATE bill_archive_folders SET ready = 1 WHERE parent_id = ? AND name = ? AND drive_id = ?
    `).bind(parentId, name, folder.id).all();
  }
  return folder.id;
}

export async function archiveBillImages(
  db: AdminDatabase, r2: R2ImageStore, drive: ArchiveDriveStore,
  deleteOriginal: (id: string) => Promise<void>, now: Date,
) {
  const before = now.toISOString();
  const retryAt = new Date(now.getTime() + hour).toISOString();
  const cutoff = new Date(now.getTime() - 60 * day).toISOString();

  const cleanup = await db.prepare(`
    SELECT ${projection} FROM bill_images
    WHERE state = 'ready' AND preview_object_id IS NOT NULL AND drive_folder_id IS NOT NULL
      AND archive_drive_id = drive_file_id AND archive_folder_id = drive_folder_id
      AND archive_retry_at <= ?
    ORDER BY archive_retry_at, id LIMIT 4
  `).bind(before).all<ArchiveRow>();
  const candidates = await db.prepare(`
    SELECT ${projection} FROM bill_images
    WHERE state = 'ready' AND preview_object_id IS NOT NULL AND drive_folder_id IS NULL
      AND upload_digest IS NOT NULL AND uploaded_at <= ?
      AND (archive_retry_at IS NULL OR archive_retry_at <= ?)
    ORDER BY uploaded_at, id LIMIT 4
  `).bind(cutoff, before).all<ArchiveRow>();

  const folders = new Map<string, string>();
  let moved = 0;
  let deleted = 0;
  let failed = 0;
  for (const image of [...cleanup.results, ...candidates.results]) {
    const claimed = await db.prepare(`
      UPDATE bill_images SET archive_retry_at = ?, archive_attempts = archive_attempts + 1
      WHERE id = ? AND state = 'ready' AND preview_object_id = ? AND drive_folder_id IS ?
        AND (archive_retry_at IS NULL OR archive_retry_at <= ?)
      RETURNING id
    `).bind(retryAt, image.imageId, image.objectId, image.driveFolder, before).first();
    if (!claimed) continue;

    const requestId = crypto.randomUUID();
    try {
      if (image.driveFolder) {
        // Verify the copied file again before removing the remaining source.
        if (image.rootId !== drive.folderId) throw new Error('archive_folder_changed');
        const stored = await drive.forFolder(image.driveFolder).head(image.driveId, requestId);
        if (!stored || !sameImage(stored, image)) throw new Error('archive_copy_unverified');
        await deleteOriginal(image.objectId);
        await db.prepare(`
          UPDATE bill_images SET preview_object_id = NULL, archive_retry_at = NULL,
            archive_drive_id = NULL, archive_folder_id = NULL, archive_attempts = 0
          WHERE id = ? AND preview_object_id = ? AND drive_file_id = ? AND drive_folder_id = ?
        `).bind(image.imageId, image.objectId, image.driveId, image.driveFolder).all();
        deleted += 1;
        continue;
      }

      if (image.rootId && image.rootId !== drive.folderId) throw new Error('archive_folder_changed');
      const month = image.businessDate.slice(0, 7);
      let folderId = image.reservedFolder ?? folders.get(month);
      if (!folderId) {
        const yearId = await archiveFolder(db, drive, drive.folderId, month.slice(0, 4), requestId);
        folderId = await archiveFolder(db, drive, yearId, month.slice(5, 7), requestId);
        folders.set(month, folderId);
      }
      const destination = drive.forFolder(folderId);
      let fileId = image.reservedId;
      if (!fileId) {
        fileId = await destination.reserve(requestId);
        const reserved = await db.prepare(`
          UPDATE bill_images SET archive_drive_id = ?, archive_folder_id = ?, archive_root_id = ?
          WHERE id = ? AND preview_object_id = ? AND drive_folder_id IS NULL
            AND archive_drive_id IS NULL AND archive_retry_at = ?
          RETURNING id
        `).bind(fileId, folderId, drive.folderId, image.imageId, image.objectId, retryAt).first();
        if (!reserved) continue;
      }

      let copy = image.reservedId ? await destination.head(fileId, requestId) : null;
      if (!copy) {
        const source = await r2.get(image.objectId, requestId);
        if (!source || !sameImage(source, image)) {
          await source?.body.cancel().catch(() => {});
          throw new Error('archive_source_unverified');
        }
        const bytes = new Uint8Array(await new Response(source.body).arrayBuffer());
        if (bytes.byteLength !== image.size || await digest(bytes) !== image.digest) {
          throw new Error('archive_source_unverified');
        }
        const name = image.billCode.replace(/^#/, '') + '-' + String(image.photoNumber).padStart(2, '0');
        copy = await destination.put(fileId, bytes, { ...image, name }, requestId)
          ?? await destination.head(fileId, requestId);
      }
      if (!copy || !sameImage(copy, image)) throw new Error('archive_copy_unverified');

      const updated = await db.prepare(`
        UPDATE bill_images SET drive_file_id = ?, drive_folder_id = ?, archive_attempts = 0,
          archive_retry_at = ?
        WHERE id = ? AND preview_object_id = ? AND drive_folder_id IS NULL
          AND archive_drive_id = ? AND archive_folder_id = ? AND archive_retry_at = ?
        RETURNING id
      `).bind(fileId, folderId, new Date(now.getTime() + 5 * 60_000).toISOString(),
        image.imageId, image.objectId, fileId, folderId, retryAt).first();
      if (updated) moved += 1;
    } catch (error) {
      failed += 1;
      const code = error instanceof ApiProblem ? error.code
        : error instanceof Error && /^archive_[a-z_]+$/.test(error.message) ? error.message : 'UNAVAILABLE';
      console.error(JSON.stringify({ event: 'bill_image_archive_failed',
        phase: image.driveFolder ? 'delete' : 'copy', requestId, code, attempts: image.attempts + 1 }));
    }
  }
  return { moved, deleted, failed };
}
