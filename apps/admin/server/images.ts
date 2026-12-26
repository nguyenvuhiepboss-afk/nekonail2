import type { AdminDatabase, AdminRepository, BillImage } from './d1.ts';
import { ApiProblem, changed, digest, missing, readBody, requestKey, reused } from './http.ts';

type Mime = 'image/jpeg' | 'image/webp';
type ImageMetadata = { billId: string; imageId: string; digest: string; mime: string };
export type StoredImage = ImageMetadata & { size: number };
interface ImageStore {
  head(id: string, requestId?: string): Promise<StoredImage | null>;
  put(id: string, bytes: Uint8Array<ArrayBuffer>, metadata: ImageMetadata, requestId?: string): Promise<StoredImage | null>;
  get(id: string, requestId?: string): Promise<(StoredImage & { body: ReadableStream }) | null>;
}

export type BillImageStore = ImageStore & (
  { folderId: string; reserve(requestId?: string): Promise<string> } | { folderId?: undefined; reserve?: undefined }
);

export { googleDriveImages } from './drive-images.ts';

export function r2PreviewImages(bucket: R2Bucket): BillImageStore {
  function metadata(object: R2Object): StoredImage {
    return {
      billId: object.customMetadata?.billId ?? '',
      imageId: object.customMetadata?.imageId ?? '',
      digest: object.customMetadata?.digest ?? '',
      mime: object.httpMetadata?.contentType ?? '',
      size: object.size,
    };
  }
  return {
    async head(id) {
      const object = await bucket.head(id);
      return object && metadata(object);
    },
    async put(id, bytes, attributes) {
      const object = await bucket.put(id, bytes, {
        onlyIf: new Headers({ 'If-None-Match': '*' }),
        httpMetadata: { contentType: attributes.mime },
        customMetadata: { billId: attributes.billId, imageId: attributes.imageId, digest: attributes.digest },
        sha256: attributes.digest,
      });
      return object && metadata(object);
    },
    async get(id) {
      const object = await bucket.get(id);
      return object && { ...metadata(object), body: object.body };
    },
  };
}

function sameImage(actual: StoredImage, expected: StoredImage): boolean {
  return actual.billId === expected.billId && actual.imageId === expected.imageId
    && actual.digest === expected.digest && actual.mime === expected.mime && actual.size === expected.size;
}

function imageMissing(): never {
  throw new ApiProblem(404, 'IMAGE_MISSING', 'Không có nội dung ảnh trong kho.');
}

function storeMismatch(): never {
  throw new ApiProblem(502, 'DRIVE_DENIED', 'Kho ảnh trả về tệp không khớp.');
}

export async function handleBillImage(
  request: Request, db: AdminDatabase, repository: AdminRepository, store: BillImageStore | undefined,
  billId: string, imageId: string, actor: string, requestId: string, now: Date,
  actorRole: 'admin' | 'staff' = 'admin',
): Promise<Response> {
  let image = await repository.findBillImage(billId, imageId, actor, true);
  if (!image) {
    if (actorRole === 'staff') {
      throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    }
    missing();
  }
  if (!store) throw new ApiProblem(503, 'UNAVAILABLE', 'Chưa cấu hình kho ảnh.');
  const folder = store.folderId ?? null;
  const objectId = (record: typeof image) => folder === null ? record?.previewObjectId : record?.driveFileId;
  const savedId = objectId(image);
  if (request.method === 'GET') {
    if (image.state !== 'ready' || !savedId || image.driveFolderId !== folder || image.digest == null
        || image.mimeType == null || image.sizeBytes == null) imageMissing();
    const object = await store.get(savedId, requestId);
    if (!object) imageMissing();
    if (!sameImage(object, { billId, imageId, digest: image.digest, mime: image.mimeType, size: image.sizeBytes })) {
      await object.body.cancel().catch(() => {});
      storeMismatch();
    }
    return new Response(object.body, {
      headers: { 'Content-Type': image.mimeType, 'Content-Length': String(image.sizeBytes), 'Content-Disposition': 'inline' },
    });
  }

  const key = requestKey(request);
  const mime = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'image/jpeg' && mime !== 'image/webp') invalidImage();
  const bytes = await readBody(request, 5_000_000);
  assertBillImage(bytes, mime);
  const hash = await digest(bytes);

  let createdReservation = false;
  if (!savedId && image.state !== 'ready' && image.billStatus === 'pending') {
    // The column comes from the configured provider. Bytes always use the winning D1 reservation.
    const reservation = store.reserve ? await store.reserve(requestId) : crypto.randomUUID();
    const columns = folder === null ? 'preview_object_id' : 'drive_file_id';
    const claimed = await db.prepare(`
      UPDATE bill_images SET ${columns} = ?, drive_folder_id = ?, upload_digest = ?, upload_request_key = ?,
        mime_type = ?, size_bytes = ?, state = 'uploading'
      WHERE id = ? AND bill_id = ? AND preview_object_id IS NULL AND drive_file_id IS NULL AND state <> 'ready'
        AND EXISTS (SELECT 1 FROM bills WHERE id = ? AND status = 'pending')
        AND EXISTS (SELECT 1 FROM users WHERE id = ? AND is_active = 1 AND is_service_account = 0
          AND (role = 'admin' OR (role = 'staff' AND EXISTS (SELECT 1 FROM bills WHERE id = ? AND staff_id = ? AND status = 'pending'))))
      RETURNING id
    `).bind(reservation, folder, hash, key, mime, bytes.byteLength, imageId, billId, billId, actor, billId, actor).first();
    createdReservation = claimed !== null;
    image = await repository.findBillImage(billId, imageId, actor, true);
  }
  const id = objectId(image);
  if (!image || !id || image.driveFolderId !== folder) changed();
  if (image.digest !== hash || image.requestKey !== key || image.mimeType !== mime || image.sizeBytes !== bytes.byteLength) reused();
  if (image.state === 'ready') return imageDto(image);
  if (image.billStatus !== 'pending') changed();

  const column = folder === null ? 'preview_object_id' : 'drive_file_id';
  const expected = { billId, imageId, digest: hash, mime, size: bytes.byteLength };
  try {
    // A fresh reservation can upload directly. An upload conflict still needs a lookup.
    const existing = createdReservation ? null : await store.head(id, requestId);
    const stored = existing ?? await store.put(id, bytes, expected, requestId) ?? await store.head(id, requestId);
    if (!stored || !sameImage(stored, expected)) storeMismatch();
  } catch (error) {
    await db.prepare(`UPDATE bill_images SET state = 'failed'
      WHERE id = ? AND state <> 'ready' AND ${column} = ?`).bind(imageId, id).all();
    throw error;
  }

  await db.batch([
    db.prepare(`
      UPDATE bill_images SET state = 'ready', drive_file_id = ?, uploaded_at = ?
      WHERE id = ? AND bill_id = ? AND ${column} = ? AND upload_digest = ? AND state <> 'ready'
        AND EXISTS (SELECT 1 FROM bills WHERE id = ? AND status = 'pending')
        AND EXISTS (SELECT 1 FROM users WHERE id = ? AND is_active = 1 AND is_service_account = 0
          AND (role = 'admin' OR (role = 'staff' AND EXISTS (SELECT 1 FROM bills WHERE id = ? AND staff_id = ? AND status = 'pending'))))
    `).bind(folder === null ? 'preview:' + id : id, now.toISOString(), imageId, billId, id, hash, billId, actor, billId, actor),
    db.prepare(`
      INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
      SELECT ?, ?, 'bill.image.ready', 'bill_image', id, ?,
        json_object('after', json_object('imageNumber', sort_order + 1, 'imageState', state))
      FROM bill_images WHERE id = ? AND changes() > 0
    `).bind(crypto.randomUUID(), actor, requestId, imageId),
  ]);
  const current = await repository.findBillImage(billId, imageId, actor, true);
  if (!current || current.state !== 'ready') changed();
  return imageDto(current);
}

function imageDto({ id, billId, uploadKey, sortOrder, state }: BillImage) {
  return Response.json({ data: { id, billId, uploadKey, sortOrder, state } });
}

function invalidImage(): never {
  throw new ApiProblem(415, 'INVALID_IMAGE', 'Cần JPEG hoặc WebP hợp lệ, tối đa 1600 px và không kèm siêu dữ liệu.');
}

function safeDimensions(width: number, height: number): boolean {
  return width > 0 && height > 0 && width <= 1600 && height <= 1600;
}

function assertBillImage(bytes: Uint8Array<ArrayBuffer>, mime: Mime) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!(mime === 'image/webp' ? validWebp(data) : validJpeg(data))) invalidImage();
}

function validWebp(data: DataView): boolean {
  if (data.byteLength < 20 || data.getUint32(0) !== 0x52494646 || data.getUint32(8) !== 0x57454250
      || data.getUint32(4, true) + 8 !== data.byteLength) return false;
  let width = 0;
  let height = 0;
  let hasFrame = false;
  const uint24 = (at: number) => data.getUint16(at, true) + (data.getUint8(at + 2) << 16);
  for (let offset = 12; offset < data.byteLength;) {
    if (offset + 8 > data.byteLength) return false;
    const type = data.getUint32(offset);
    const length = data.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + length + length % 2;
    if (end > data.byteLength) return false;
    if (type === 0x56503858 && offset === 12 && length === 10) { // VP8X, only alpha flag allowed.
      if (data.getUint32(start) & 0xefffffff) return false;
      width = uint24(start + 4) + 1;
      height = uint24(start + 7) + 1;
      if (!safeDimensions(width, height)) return false;
    } else if (type === 0x414c5048 && width && !hasFrame && length > 1) { // ALPH
      // The alpha data is contained in the frame and has no metadata.
    } else {
      if (hasFrame) return false;
      let frameWidth: number;
      let frameHeight: number;
      if (type === 0x56503820 && length > 10 && !(data.getUint8(start) & 1)
          && data.getUint16(start + 3) === 0x9d01 && data.getUint8(start + 5) === 0x2a) {
        frameWidth = data.getUint16(start + 6, true) & 0x3fff;
        frameHeight = data.getUint16(start + 8, true) & 0x3fff;
      } else if (type === 0x5650384c && length > 5 && data.getUint8(start) === 0x2f) {
        const dimensions = data.getUint32(start + 1, true);
        frameWidth = (dimensions & 0x3fff) + 1;
        frameHeight = ((dimensions >>> 14) & 0x3fff) + 1;
      } else {
        return false;
      }
      if (!safeDimensions(frameWidth, frameHeight) || (width && (width !== frameWidth || height !== frameHeight))) return false;
      hasFrame = true;
    }
    offset = end;
  }
  return hasFrame;
}

function validJpeg(data: DataView): boolean {
  if (data.byteLength < 8 || data.getUint16(0) !== 0xffd8) return false;
  let dimensionsFound = false;
  let hasScan = false;
  let scanning = false;
  for (let offset = 2; offset < data.byteLength;) {
    if (data.getUint8(offset++) !== 0xff) {
      if (!scanning) return false;
      continue;
    }
    while (offset < data.byteLength && data.getUint8(offset) === 0xff) offset++;
    if (offset >= data.byteLength) return false;
    const marker = data.getUint8(offset++);
    if (scanning && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) return hasScan && offset === data.byteLength;
    if (offset + 2 > data.byteLength) return false;
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) return false;
    // Allow the frame, tables, scan and fixed JFIF/Adobe headers. Reject comments and other APP segments.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (dimensionsFound || length < 11 || !safeDimensions(data.getUint16(offset + 5), data.getUint16(offset + 3))) return false;
      dimensionsFound = true;
    } else if (marker === 0xe0) {
      if (length !== 16 || data.getUint32(offset + 2) !== 0x4a464946 || data.getUint8(offset + 6) !== 0
          || data.getUint16(offset + 14) !== 0) return false;
    } else if (marker === 0xee) {
      if (length !== 14 || data.getUint32(offset + 2) !== 0x41646f62 || data.getUint8(offset + 6) !== 0x65) return false;
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xdd && marker !== 0xda) {
      return false;
    }
    scanning = marker === 0xda;
    if (scanning) {
      if (!dimensionsFound || length < 8) return false;
      hasScan = true;
    }
    offset += length;
  }
  return false;
}
