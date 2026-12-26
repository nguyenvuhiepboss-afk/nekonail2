import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setup } from './admin-test-harness.mjs';
import * as imageStores from './images.ts';

const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
const secondPhoto = readFileSync(new URL('../src/demo-assets/bill-2.webp', import.meta.url));
const bill = {
  appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20',
  totalAmountVnd: 500000, paymentMethod: 'cash', uploadKeys: ['take1', 'take2'],
};

function fakeDrive() {
  const objects = new Map();
  let nextId = 0;
  let creates = 0;
  let denied = false;
  let conflictFolder;
  let beforeCreate = () => {};
  const folderId = 'private-fixture-folder';
  const credentials = { clientId: 'fixture-client', clientSecret: 'fixture-secret', refreshToken: 'fixture-refresh' };
  const fetchDrive = async (input, init) => {
    const url = new URL(input);
    assert.equal(init.redirect, 'error');
    if (url.origin === 'https://oauth2.googleapis.com') {
      assert.equal(url.pathname, '/token');
      assert.equal(init.body.get('grant_type'), 'refresh_token');
      assert.equal(init.body.get('refresh_token'), credentials.refreshToken);
      return Response.json({ access_token: 'fixture-token' });
    }
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
    if (url.pathname === '/drive/v3/files/generateIds') {
      assert.equal(url.searchParams.get('count'), '1');
      return Response.json({ ids: ['drive-fixture-' + ++nextId] });
    }
    assert.equal(url.searchParams.get('supportsAllDrives'), 'true');
    if (url.pathname === '/upload/drive/v3/files') {
      creates++;
      assert.equal(url.searchParams.get('uploadType'), 'multipart');
      const contentType = new Headers(init.headers).get('content-type');
      const boundary = /^multipart\/related; boundary=(.+)$/.exec(contentType)[1];
      const raw = Buffer.from(await new Response(init.body).arrayBuffer());
      const metadataStart = raw.indexOf('\r\n\r\n') + 4;
      const metadataEnd = raw.indexOf('\r\n--' + boundary, metadataStart);
      const metadata = JSON.parse(raw.subarray(metadataStart, metadataEnd));
      const mediaStart = raw.indexOf('\r\n\r\n', metadataEnd) + 4;
      const bytes = raw.subarray(mediaStart, raw.lastIndexOf('\r\n--' + boundary + '--'));
      assert.deepEqual(metadata.parents, [folderId]);
      assert.match(metadata.name, /^[0-9a-f-]+\.webp$/);
      beforeCreate(metadata);
      if (objects.has(metadata.id)) return new Response(null, { status: 409 });
      const sha256Checksum = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
      const file = { ...metadata, size: String(bytes.length), sha256Checksum, trashed: false };
      objects.set(metadata.id, { file, bytes });
      if (conflictFolder) {
        file.parents = [conflictFolder];
        conflictFolder = undefined;
        return new Response(null, { status: 409 });
      }
      return Response.json(file);
    }
    const object = objects.get(url.pathname.split('/').at(-1));
    if (denied) return new Response(null, { status: 403 });
    if (!object) return new Response(null, { status: 404 });
    if (url.searchParams.get('alt') === 'media') return new Response(object.bytes, { headers: { 'Content-Type': object.file.mimeType } });
    return Response.json(object.file);
  };
  return {
    folderId, credentials, fetchDrive, objects, creates: () => creates,
    beforeCreate: (callback) => { beforeCreate = callback; },
    deny: () => { denied = true; },
    conflict: (parent) => { conflictFolder = parent; },
  };
}

test('Drive reserves IDs in D1 before upload and retries a committed file after failed D1 finalize', async (t) => {
  assert.equal(typeof imageStores.googleDriveImages, 'function', 'Drive adapter must be available');
  const drive = fakeDrive();
  const { api, sqlite } = setup(t, {
    images: imageStores.googleDriveImages(drive.folderId, drive.credentials, drive.fetchDrive),
  });
  drive.beforeCreate(({ id, appProperties }) => {
    const row = sqlite.prepare('SELECT drive_file_id, state FROM bill_images WHERE id = ?').get(appProperties.imageId);
    assert.equal(row.drive_file_id, id);
    assert.equal(row.state, 'uploading');
  });
  const { data: created } = await api('/bills', 'POST', bill, 'create-drive-bill');
  const [first, second] = created.images.map(({ id }) => '/bills/' + created.id + '/images/' + id);
  assert.equal((await api(first, 'PUT', photo, 'take1')).status, 200);
  sqlite.exec("CREATE TRIGGER fail_drive_finalize BEFORE INSERT ON audit_log WHEN NEW.action = 'bill.image.ready' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).status, 503);
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'blocked')).error.code, 'BILL_IMAGES_NOT_READY');
  assert.equal(drive.objects.size, 2);
  sqlite.exec('DROP TRIGGER fail_drive_finalize');
  const storedSecond = drive.objects.get('drive-fixture-2');
  storedSecond.file.parents = ['wrong-folder'];
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).error.code, 'DRIVE_DENIED');
  storedSecond.file.parents = [drive.folderId];
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).status, 200);
  assert.equal(drive.creates(), 2);
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'approve')).status, 200);
  assert.deepEqual(Buffer.from((await api(first)).bytes), photo);
  assert.deepEqual(Buffer.from((await api(second)).bytes), secondPhoto);
  assert.equal((await api('/bills/b1/images/' + created.images[0].id)).status, 404);
  drive.deny();
  assert.equal((await api(second)).error.code, 'DRIVE_DENIED');
});

test('Drive 409 requires checking the reserved file before marking ready', async (t) => {
  const drive = fakeDrive();
  const { api } = setup(t, {
    images: imageStores.googleDriveImages(drive.folderId, drive.credentials, drive.fetchDrive),
  });
  const { data: created } = await api('/bills', 'POST', bill, 'create-drive-conflict');
  const [first, second] = created.images.map(({ id }) => '/bills/' + created.id + '/images/' + id);
  drive.conflict(drive.folderId);
  assert.equal((await api(first, 'PUT', photo, 'take1')).data.state, 'ready');
  drive.conflict('wrong-folder');
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).error.code, 'DRIVE_DENIED');
  assert.equal((await api('/bills/' + created.id)).data.images[1].state, 'failed');
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'blocked')).error.code, 'BILL_IMAGES_NOT_READY');
});

test('private CSV exports use list filters, neutralize formulas and audit only authorized exports', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.prepare("UPDATE customers SET full_name = ?, phone_raw = ? WHERE id = 'c1'").run('Tên mới', '+84 000 000 001');
  sqlite.prepare("UPDATE appointments SET customer_name = ? WHERE id = 'a1'").run('=14+2,"mẫu"');

  for (const path of ['/bills.csv', '/customers.csv']) {
    assert.equal((await api(path, 'GET', undefined, undefined, null)).status, 401);
    for (const subject of ['u1', 'u2', 'demo-locked']) {
      assert.equal((await api(path, 'GET', undefined, undefined, subject)).status, 403);
    }
  }

  const response = await api('/bills.csv?status=approved&staffId=u1&from=2026-12-19&to=2026-12-19');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.match(response.headers.get('Content-Disposition'), /attachment.*bills\.csv/);
  const csv = new TextDecoder().decode(response.bytes).trimEnd();
  assert.equal(csv.split('\r\n').length, 2);
  assert.match(csv, /#NK-0001/);
  assert.match(csv, /"'=14\+2,""mẫu"""/);

  const customers = await api('/customers.csv?q=%2B84000000001');
  assert.equal(customers.status, 200);
  const customerCsv = new TextDecoder().decode(customers.bytes).trimEnd();
  assert.equal(customerCsv.split('\r\n').length, 2);
  assert.match(customerCsv, /"Tên mới"/);
  assert.match(customerCsv, /"'\+84 000 000 001"/);
  assert.equal((await api('/bills.csv?limit=1')).status, 422);
  assert.deepEqual(sqlite.prepare("SELECT action, actor_id FROM audit_log WHERE action LIKE 'export.%' ORDER BY action")
    .all().map(({ action, actor_id }) => [action, actor_id]), [['export.bills', 'u0'], ['export.customers', 'u0']]);
});

test('Drive renews an expired access token before a later image read', async () => {
  let exchanges = 0;
  let reads = 0;
  const folderId = 'fixture-folder';
  const store = imageStores.googleDriveImages(folderId,
    { clientId: 'fixture', clientSecret: 'fixture', refreshToken: 'fixture' },
    async (input, init) => {
      if (input === 'https://oauth2.googleapis.com/token') {
        exchanges++;
        return Response.json({ access_token: 'token-' + exchanges });
      }
      reads++;
      if (reads > 1 && init.headers.get('Authorization') === 'Bearer token-1') return new Response(null, { status: 401 });
      return Response.json({ id: 'image-1', parents: [folderId], trashed: false,
        sha256Checksum: 'digest', mimeType: 'image/webp', size: '10',
        appProperties: { billId: 'bill-1', imageId: 'image-1', digest: 'digest' } });
    });
  assert.ok(await store.head('image-1'));
  assert.ok(await store.head('image-1'));
  assert.equal(exchanges, 2);
});

test('Drive retries token exchange after a temporary failure', async () => {
  let exchanges = 0;
  const folderId = 'fixture-folder';
  const store = imageStores.googleDriveImages(folderId,
    { clientId: 'fixture', clientSecret: 'fixture', refreshToken: 'fixture' },
    async (input) => {
      if (input === 'https://oauth2.googleapis.com/token') {
        exchanges++;
        return exchanges === 1 ? new Response(null, { status: 503 }) : Response.json({ access_token: 'token-2' });
      }
      return Response.json({ id: 'image-1', parents: [folderId], trashed: false,
        sha256Checksum: 'digest', mimeType: 'image/webp', size: '10',
        appProperties: { billId: 'bill-1', imageId: 'image-1', digest: 'digest' } });
    });
  await assert.rejects(store.head('image-1'), { status: 503 });
  assert.ok(await store.head('image-1'));
  assert.equal(exchanges, 2);
});
