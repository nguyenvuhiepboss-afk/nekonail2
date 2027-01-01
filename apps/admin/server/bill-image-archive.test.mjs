import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clock, setup } from './admin-test-harness.mjs';
import { archiveBillImages } from './bill-image-archive.ts';

const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
const thumbnail = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ/AB//Z', 'base64');
const due = clock().getTime() + 60 * 86_400_000;

async function archiveFixture(t) {
  const readers = {};
  const fixture = setup(t, { imageReaders: readers });
  const files = new Map();
  const folders = new Map();
  let nextId = 0;
  const reserve = async () => 'drive-' + ++nextId;
  const forFolder = (folderId) => ({
    folderId, reserve,
    async put(id, bytes, metadata) {
      if (files.has(id)) return null;
      const file = { ...metadata, size: bytes.length, bytes, folderId };
      files.set(id, file);
      if (drive.interruptCopy) throw new Error('Drive committed without a response');
      return file;
    },
    async head(id) {
      const file = files.get(id);
      return file?.folderId === folderId ? file : null;
    },
    async get(id) {
      if (drive.unavailable) throw new Error('Drive offline');
      const file = await this.head(id);
      return file && { ...file, body: new Response(file.bytes).body };
    },
  });
  const drive = {
    ...forFolder('drive-root'), forFolder,
    async ensureFolder(id, parent, name) {
      folders.set(id, { parent, name });
    },
  };
  readers.r2 = fixture.images;
  readers.drive = drive;

  const bill = await fixture.api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 500000, paymentMethod: 'cash', uploadKeys: ['photo'],
  }, 'new-bill');
  assert.equal(bill.status, 201);
  const { id } = bill.data.images[0];
  const path = '/bills/' + bill.data.id + '/images/' + id;
  const upload = await fixture.api(path, 'PUT', photo, 'photo', 'u1');
  assert.equal(upload.status, 200);
  assert.equal(upload.data.thumbnailUpload, true);
  const row = () => fixture.sqlite.prepare('SELECT * FROM bill_images WHERE id = ?').get(id);
  const run = (time) => archiveBillImages(fixture.db, fixture.images, drive,
    async (key) => { fixture.stored.delete(key); }, new Date(time));
  return { ...fixture, files, folders, drive, path, row, run };
}

test('image and thumbnail stay private across the 60-day R2 to Drive move', async (t) => {
  const { api, files, folders, drive, stored, path, row, run } = await archiveFixture(t);
  const original = row().preview_object_id;
  const preview = path + '?variant=thumbnail';
  const jpeg = new Blob([thumbnail], { type: 'image/jpeg' });
  assert.equal((await api(preview, 'PUT', jpeg, 'photo', 'u2')).status, 403);
  assert.equal((await api(preview, 'PUT', jpeg, 'wrong-key', 'u1')).error.code, 'KEY_REUSED');
  assert.equal((await api(preview, 'PUT', jpeg, 'photo', 'u1')).status, 200);
  assert.equal((await api(preview, 'PUT', jpeg, 'photo', 'u1')).status, 200);
  assert.deepEqual(Buffer.from((await api(path)).bytes), photo);
  assert.deepEqual(await run(due - 1), { moved: 0, deleted: 0, failed: 0 });
  assert.deepEqual(await run(due), { moved: 1, deleted: 0, failed: 0 });
  assert.deepEqual([...folders.values()].map((folder) => folder.name), ['2026', '12']);
  assert.equal([...files.values()][0].name, 'NK-0004-01');
  assert.ok(stored.has(original), 'R2 remains available during the changeover');
  drive.unavailable = true;
  assert.deepEqual(Buffer.from((await api(path)).bytes), photo);
  drive.unavailable = false;
  assert.deepEqual(Buffer.from((await api(path)).bytes), photo);
  assert.deepEqual(await run(due + 300_000), { moved: 0, deleted: 1, failed: 0 });
  assert.equal(row().preview_object_id, null);
  assert.equal(stored.has(original), false);
  assert.deepEqual(Buffer.from((await api(path)).bytes), photo);
  drive.unavailable = true;
  assert.deepEqual(Buffer.from((await api(preview)).bytes), thumbnail);
  assert.equal((await api(path)).status, 503);
  assert.equal((await api(preview, 'GET', undefined, undefined, 'u2')).status, 403);
  assert.equal((await api(preview, 'GET', undefined, undefined, null)).status, 401);
});

test('a lost Drive upload response keeps serving R2 and reuses the existing Drive copy', async (t) => {
  const { api, files, drive, path, row, run, stored } = await archiveFixture(t);
  const original = row().preview_object_id;
  drive.interruptCopy = true;
  assert.deepEqual(await run(due), { moved: 0, deleted: 0, failed: 1 });
  assert.equal(row().drive_folder_id, null);
  assert.equal(row().archive_attempts, 1);
  const reserved = row().archive_drive_id;
  assert.ok(files.has(reserved));
  assert.deepEqual(Buffer.from((await api(path)).bytes), photo);
  assert.deepEqual(await run(due + 3_600_000), { moved: 1, deleted: 0, failed: 0 });
  assert.equal(files.size, 1);
  assert.equal(row().drive_file_id, reserved);

  // A missing destination at cleanup must leave the original in R2.
  const destination = files.get(reserved);
  files.delete(reserved);
  assert.deepEqual(await run(due + 3_900_000), { moved: 0, deleted: 0, failed: 1 });
  assert.ok(stored.has(original));
  files.set(reserved, destination);
  assert.deepEqual(await run(due + 7_500_000), { moved: 0, deleted: 1, failed: 0 });
  assert.equal(stored.has(original), false);
});
