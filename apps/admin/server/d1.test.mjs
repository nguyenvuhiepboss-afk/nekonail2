import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const migration = new URL('../migrations/0001_admin_foundation.sql', import.meta.url);
const phase2Migration = new URL('../migrations/0002_admin_workflows.sql', import.meta.url);
const fixture = new URL('../fixtures/admin-demo.sql', import.meta.url);

function openDatabase(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(readFileSync(migration, 'utf8'));
  database.exec(readFileSync(fixture, 'utf8'));
  database.exec(readFileSync(phase2Migration, 'utf8'));
  return database;
}

function binding(database) {
  const prepare = (sql, values = []) => ({
    bind: (...bound) => prepare(sql, bound),
    first: async () => database.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: database.prepare(sql).all(...values) }),
  });
  return { prepare, batch: (statements) => Promise.all(statements.map((query) => query.all())) };
}

function createBill(database, id, appointmentId) {
  return database.prepare(`
    INSERT INTO bills (id, appointment_id, staff_id, business_date, total_amount_vnd,
                       payment_method, created_by)
    VALUES (?, ?, 'u1', '2026-12-19', 100000, 'cash', 'u0')
    RETURNING bill_code AS billCode
  `).get(id, appointmentId);
}

test('migration and fixture preserve foreign keys and can be seeded twice', (t) => {
  assert.ok(existsSync(migration), 'D1 foundation migration is required');
  const database = openDatabase(t);
  database.exec(readFileSync(fixture, 'utf8'));
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM bills').get().count, 3);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM bill_images').get().count, 2);
  assert.throws(() => database.exec("UPDATE appointments SET customer_id = 'missing' WHERE id = 'a4'"),
    /FOREIGN KEY/);
});

test('only an active appointment without an effective bill can receive a new bill', (t) => {
  const database = openDatabase(t);
  assert.throws(() => createBill(database, 'extra', 'a2'), /UNIQUE/);
  assert.throws(() => createBill(database, 'inactive', 'a4'), /APPOINTMENT_NOT_ACTIVE/);
  assert.throws(() => database.exec(`
    UPDATE appointments SET status = 'cancelled', cancelled_at = '2026-12-19T09:00:00.000Z',
      cancelled_by = 'u0' WHERE id = 'a2'
  `), /APPOINTMENT_HAS_BILL/);
  assert.throws(() => database.exec("UPDATE appointments SET deposit_vnd = 1000 WHERE id = 'a2'"),
    /APPOINTMENT_HAS_BILL/);
  assert.match(createBill(database, 'replacement', 'a3').billCode, /^#NK-\d{4,}$/);
  assert.equal(database.prepare("SELECT status FROM bills WHERE id = 'b3'").get().status, 'cancelled');
});

test('pending images block approval and approved bill values cannot be rewritten', (t) => {
  const database = openDatabase(t);
  const approve = database.prepare(`
    UPDATE bills SET status = 'approved', approved_at = '2026-12-20T01:00:00.000Z', approved_by = 'u0'
    WHERE id = 'b2' AND status = 'pending'
  `);
  assert.throws(() => approve.run(), /BILL_IMAGES_NOT_READY/);
  database.exec(`
    UPDATE bill_images SET state = 'ready', drive_file_id = 'fake-2',
      mime_type = 'image/webp', size_bytes = 128, uploaded_at = '2026-12-19T09:00:00.000Z'
    WHERE id = 'i2'
  `);
  assert.equal(approve.run().changes, 1);
  assert.equal(approve.run().changes, 0);
  assert.throws(() => database.exec("UPDATE bills SET total_amount_vnd = 1 WHERE id = 'b2'"),
    /BILL_IMMUTABLE/);
});

test('invalid date, clock, money, commission and duplicate phone fail at storage', (t) => {
  const database = openDatabase(t);
  assert.throws(() => database.exec("UPDATE appointments SET appointment_date = '2026-02-30' WHERE id = 'a4'"), /CHECK/);
  assert.throws(() => database.exec("UPDATE stores SET open_time = '24:00'"), /CHECK/);
  assert.throws(() => database.exec("UPDATE appointments SET deposit_vnd = -1 WHERE id = 'a4'"), /CHECK/);
  assert.throws(() => database.exec("UPDATE commission_history SET rate_bp = 10001"), /CHECK/);
  assert.throws(() => database.exec("UPDATE customers SET phone_normalized = '0000000001' WHERE id = 'c2'"), /UNIQUE/);
});

test('last active Admin stays active and audit history is append-only', (t) => {
  const database = openDatabase(t);
  assert.throws(() => database.exec("UPDATE users SET is_active = 0 WHERE id = 'u0'"), /LAST_ADMIN/);
  database.exec(`
    INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id)
    VALUES ('log-1', 'u0', 'bill.approve', 'bill', 'b1', 'request-test')
  `);
  assert.throws(() => database.exec("DELETE FROM audit_log WHERE id = 'log-1'"), /AUDIT_APPEND_ONLY/);
});

test('appointment reads paginate by date, time and ID and keep same-name customers separate', async (t) => {
  const { AdminRepository, normalizePhone } = await import('./d1.ts');
  const database = openDatabase(t);
  const repository = new AdminRepository(binding(database));
  const first = await repository.listAppointments({ limit: 2, from: '2026-12-19', to: '2026-12-19' });
  const second = await repository.listAppointments({ limit: 2, cursor: first.nextCursor });
  const allRows = [...first.items, ...second.items];
  assert.deepEqual(allRows.map((row) => [row.id, row.customerId, row.billId, row.staffId]), [
    ['a3', 'c2', null, null], ['a2', 'c1', 'b2', 'u2'], ['a1', 'c1', 'b1', 'u1'],
  ]);
  assert.equal(second.nextCursor, null);
  assert.equal(normalizePhone('+84 000 000 001'), '0000000001');
  assert.equal((await repository.listAppointments({ limit: 5, q: '+84 000 000 001' })).items.length, 2);
  assert.equal((await repository.listAppointments({ limit: 5, q: '%' })).items.length, 0);
});

test('bill pagination keeps full totals, customer links and private Drive IDs out of DTOs', async (t) => {
  const { AdminRepository } = await import('./d1.ts');
  const repository = new AdminRepository(binding(openDatabase(t)));
  const page = await repository.listBills({ limit: 1 });
  assert.deepEqual([page.count, page.totalVnd], [2, 690000]);
  const next = await repository.listBills({ limit: 1, cursor: page.nextCursor });
  assert.deepEqual([next.count, next.totalVnd], [2, 690000]);
  assert.equal(next.nextCursor, null);
  assert.deepEqual(page.items.map((bill) => [bill.id, bill.customer.id]), [['b2', 'c1']]);
  assert.deepEqual(page.items[0].images, [
    { id: 'i1', billId: 'b2', uploadKey: 'demo-upload-1', sortOrder: 0, state: 'ready' },
    { id: 'i2', billId: 'b2', uploadKey: 'demo-upload-2', sortOrder: 1, state: 'uploading' },
  ]);
  assert.deepEqual(await repository.getRevenue('2026-12-19', '2026-12-19'), {
    approvedCount: 1, revenueVnd: 410000, cashVnd: 410000, bankTransferVnd: 0,
  });
});

test('image lookups require matching bill and active Admin by default', async (t) => {
  const { AdminRepository } = await import('./d1.ts');
  const repository = new AdminRepository(binding(openDatabase(t)));
  assert.equal((await repository.findBillImage('b2', 'i1', 'u0')).driveFileId, 'demo-drive-1');
  assert.equal(await repository.findBillImage('b1', 'i1', 'u0'), null);
  assert.equal(await repository.findBillImage('b2', 'i1', 'u1'), null);
  assert.equal(await repository.findBillImage('b2', 'i1', 'u2'), null);
  assert.equal(await repository.findBillImage('b2', 'i1', 'u3'), null);
});

const { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } = await import('jose');
const { cloudflareAccessVerifier, verifyAccessToken } = await import('./access.ts');
const { handleAdminRequest } = await import('./api.ts');

const issuer = 'https://identity.example.invalid';
const audience = 'neko-admin-test';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });

function signAccessToken({
  sub = 'demo-admin', email = 'admin@example.invalid', iss = issuer, aud = audience,
  exp = '5m', nbf = '0s', type = 'app', claims = {}, signingKey = privateKey,
} = {}) {
  const token = new SignJWT({ type, email, ...claims })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(iss)
    .setAudience(aud)
    .setSubject(sub)
    .setNotBefore(nbf);
  return (exp === null ? token : token.setExpirationTime(exp)).sign(signingKey);
}

function adminRequest(database, path, token, init = {}, next = () => Promise.resolve(new Response('admin shell'))) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
  return handleAdminRequest(
    new Request(new URL(path, 'https://preview.example.invalid'), { ...init, headers }),
    binding(database),
    (request) => verifyAccessToken(request, issuer, audience, keys),
    next,
  );
}

test('Pages configuration accepts only a pinned Cloudflare Access issuer and audience', () => {
  assert.throws(() => cloudflareAccessVerifier(undefined, 'configured-audience'));
  assert.throws(() => cloudflareAccessVerifier('https://identity.example.invalid', 'configured-audience'));
  assert.throws(() => cloudflareAccessVerifier('https://team.cloudflareaccess.com/other', 'configured-audience'));
  assert.throws(() => cloudflareAccessVerifier('https://team.cloudflareaccess.com', ''));
  assert.equal(typeof cloudflareAccessVerifier('https://team.cloudflareaccess.com', 'configured-audience'), 'function');
});

test('API rejects absent, malformed, expired, premature and wrong-scope sessions', async (t) => {
  const db = openDatabase(t);
  const { privateKey: unrelatedKey } = await generateKeyPair('RS256');
  const invalid = [
    undefined, 'invalid', await signAccessToken({ exp: '-1m' }), await signAccessToken({ exp: null }),
    await signAccessToken({ nbf: '1m' }), await signAccessToken({ iss: 'https://other.example.invalid' }),
    await signAccessToken({ aud: 'other' }), await signAccessToken({ type: 'org' }),
    await signAccessToken({ sub: '', email: '' }), await signAccessToken({ claims: { email_verified: false } }),
    await signAccessToken({ signingKey: unrelatedKey }),
  ];
  for (const token of invalid) {
    const response = await adminRequest(db, '/api/me', token);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    const { error } = await response.json();
    assert.equal(error.code, 'UNAUTHENTICATED');
    assert.equal(error.requestId, response.headers.get('X-Request-ID'));
  }
});

test('the API reloads D1 permissions for each request and keeps both Staff accounts disabled', async (t) => {
  const db = openDatabase(t);
  const admin = await signAccessToken();
  const response = await adminRequest(db, '/api/me', admin);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: { id: 'u0', fullName: 'Admin Mẫu', email: 'admin@example.invalid', role: 'admin', isActive: true },
  });

  db.prepare('UPDATE users SET identity_issuer = ?, identity_sub = id WHERE id IN (?, ?)').run(issuer, 'u1', 'u2');
  for (const identity of [
    { sub: 'unknown', email: 'unknown@example.invalid' }, { sub: 'demo-locked', email: 'locked@example.invalid' },
    { sub: 'u1', email: 'linh@example.invalid' }, { sub: 'u2', email: 'mai@example.invalid' },
  ]) {
    const jwt = await signAccessToken(identity);
    for (const path of ['/api/me', '/api/bills/b1', '/api/bills/b2/images/i1', '/api/reports/payroll', '/api/bills.csv']) {
      assert.equal((await adminRequest(db, path, jwt)).status, 403);
    }
  }
  db.prepare("UPDATE users SET is_active = 1 WHERE id = 'u3'").run();
  db.prepare("UPDATE users SET is_active = 0 WHERE id = 'u0'").run();
  assert.equal((await adminRequest(db, '/api/me', admin)).status, 403);
});

test('first sign-in links a provisioned Admin by verified email once and preserves the stable subject', async (t) => {
  const db = openDatabase(t);
  db.prepare("INSERT INTO users (id, full_name, email_normalized, role) VALUES ('u4', 'Admin Mời', 'invite@example.invalid', 'admin')").run();
  for (const claims of [{}, { email_verified: 'true' }]) {
    const missingProof = await signAccessToken({ sub: 'unknown', email: 'invite@example.invalid', claims });
    assert.equal((await adminRequest(db, '/api/me', missingProof)).status, 403);
    assert.equal(db.prepare("SELECT identity_sub FROM users WHERE id = 'u4'").get().identity_sub, null);
  }
  const jwt = await signAccessToken({ sub: 'new-admin', email: 'Invite@example.invalid', claims: { email_verified: true } });
  const responses = await Promise.all([adminRequest(db, '/api/me', jwt), adminRequest(db, '/api/me', jwt)]);
  assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
  assert.equal((await responses[0].json()).data.id, 'u4');
  const otherSubject = await signAccessToken({ sub: 'different-user', email: 'invite@example.invalid', claims: { email_verified: true } });
  assert.equal((await adminRequest(db, '/api/me', otherSubject)).status, 403);
  const changedEmail = await signAccessToken({ sub: 'new-admin', email: 'renamed@example.invalid' });
  assert.equal((await adminRequest(db, '/api/me', changedEmail)).status, 200);
  assert.equal(db.prepare("SELECT identity_sub FROM users WHERE id = 'u4'").get().identity_sub, 'new-admin');
});

test('Admin read routes follow pagination, hide Drive IDs, and reject invalid filters', async (t) => {
  const db = openDatabase(t);
  const jwt = await signAccessToken();
  const page = await adminRequest(db, '/api/appointments?limit=1&from=2026-12-19&to=2026-12-19', jwt);
  assert.equal(page.status, 200);
  const { data } = await page.json();
  assert.equal(data.items.length, 1);
  const next = await adminRequest(db, '/api/appointments?limit=1&cursor=' + encodeURIComponent(data.nextCursor), jwt);
  assert.notEqual((await next.json()).data.items[0].id, data.items[0].id);
  for (const path of ['/api/appointments?limit=0', '/api/appointments?from=2026-02-31', '/api/appointments?cursor=bad', '/api/bills?status=cancelled']) {
    assert.equal((await adminRequest(db, path, jwt)).status, 422);
  }
  const bills = await adminRequest(db, '/api/bills?status=pending&staffId=u2', jwt);
  assert.equal((await bills.json()).data.count, 1);
  const detail = await adminRequest(db, '/api/bills/b2', jwt);
  assert.equal(detail.status, 200);
  const bill = (await detail.json()).data;
  assert.equal(bill.images[0].id, 'i1');
  assert.equal('driveFileId' in bill.images[0], false);
  assert.equal((await adminRequest(db, '/api/bills/unknown', jwt)).status, 404);
  assert.equal((await adminRequest(db, '/api/bills/b2/images/i1', jwt)).status, 404);
});

test('the Pages guard covers assets and rejects unsafe cross-origin requests before dispatch', async (t) => {
  const db = openDatabase(t);
  const jwt = await signAccessToken();
  for (const path of ['/', '/index.html', '/assets/index.js']) {
    assert.equal((await adminRequest(db, path)).status, 401);
  }
  const app = await adminRequest(db, '/', jwt);
  assert.equal(await app.text(), 'admin shell');
  assert.equal(app.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(app.headers.get('X-Content-Type-Options'), 'nosniff');

  const path = '/api/bills/b2/approve';
  for (const headers of [{}, { Origin: 'https://other.example.invalid' }]) {
    assert.equal((await adminRequest(db, path, jwt, { method: 'POST', headers })).status, 403);
  }
  const headers = { Origin: 'https://preview.example.invalid', 'Sec-Fetch-Site': 'same-origin' };
  assert.equal((await adminRequest(db, '/api/me', jwt, { method: 'POST', headers })).status, 405);
  assert.equal((await adminRequest(db, path, jwt, { method: 'POST', headers })).status, 404);
});
