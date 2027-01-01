import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const migration = new URL('../migrations/0001_admin_foundation.sql', import.meta.url);
const phase2Migration = new URL('../migrations/0002_admin_workflows.sql', import.meta.url);
const driveReservationsMigration = new URL('../migrations/0003_drive_image_reservations.sql', import.meta.url);
const appointmentNamesMigration = new URL('../migrations/0007_appointment_customer_names.sql', import.meta.url);
const optionalPhoneMigration = new URL('../migrations/0009_optional_customer_phone.sql', import.meta.url);
const billDepositMigration = new URL('../migrations/0011_bill_deposit.sql', import.meta.url);
const billArchiveMigration = new URL('../migrations/0012_bill_image_archive.sql', import.meta.url);
const fixture = new URL('../fixtures/admin-demo.sql', import.meta.url);

function openDatabase(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(readFileSync(migration, 'utf8'));
  database.exec(readFileSync(fixture, 'utf8'));
  database.exec(readFileSync(phase2Migration, 'utf8'));
  database.exec(readFileSync(driveReservationsMigration, 'utf8'));
  database.exec(readFileSync(appointmentNamesMigration, 'utf8'));
  database.exec(readFileSync(billArchiveMigration, 'utf8'));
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

test('optional phone migration preserves customer data and links in a populated database', (t) => {
  const database = openDatabase(t);
  const tables = ['customers', 'appointments', 'bills', 'bill_images'];
  const snapshot = () => tables.map((table) => database.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  const before = snapshot();
  database.exec('BEGIN');
  database.exec(readFileSync(optionalPhoneMigration, 'utf8'));
  database.exec('COMMIT');
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);

  database.exec(`
    INSERT INTO customers (id, full_name, name_search, phone_raw) VALUES ('no-phone', 'Mẫu', 'mẫu', '');
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, created_by)
      VALUES ('after-migration', 'no-phone', '2026-12-20', '12:00', 'organic', 'u0');
  `);
  assert.equal(database.prepare("SELECT customer_name FROM appointments WHERE id = 'after-migration'").get().customer_name, 'Mẫu');
});

test('existing appointments and inserts by older clients retain the names captured in D1', async (t) => {
  const { AdminRepository } = await import('./d1.ts');
  const database = openDatabase(t);
  const repository = new AdminRepository(binding(database));
  database.exec(`
    UPDATE customers SET full_name = 'Tên lần hai', name_search = 'tên lần hai' WHERE id = 'c1';
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, created_by)
      VALUES ('legacy-write', 'c1', '2026-12-20', '12:00', 'organic', 'u0');
    UPDATE customers SET full_name = 'Tên lần ba', name_search = 'tên lần ba' WHERE id = 'c1';
  `);
  assert.equal((await repository.getAppointment('a1')).customer.fullName, 'Mẫu');
  assert.equal((await repository.getAppointment('legacy-write')).customer.fullName, 'Tên lần hai');
  assert.equal((await repository.listAppointments({ q: 'TÊN LẦN HAI' })).items[0].id, 'legacy-write');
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
  const database = openDatabase(t);
  database.exec(readFileSync(billDepositMigration, 'utf8'));
  const repository = new AdminRepository(binding(database));
  assert.equal(database.prepare("SELECT deposit_vnd FROM bills WHERE id = 'b1'").get().deposit_vnd, 70000);
  const page = await repository.listBills({ limit: 1 });
  assert.deepEqual([page.count, page.totalVnd], [2, 690000]);
  const next = await repository.listBills({ limit: 1, cursor: page.nextCursor });
  assert.deepEqual([next.count, next.totalVnd], [2, 690000]);
  assert.equal(next.nextCursor, null);
  assert.equal(next.items[0].depositVnd, 70000);
  assert.deepEqual(page.items.map((bill) => [bill.id, bill.customer.id]), [['b2', 'c1']]);
  assert.deepEqual(page.items[0].images, [
    { id: 'i1', billId: 'b2', uploadKey: 'demo-upload-1', sortOrder: 0, state: 'ready' },
    { id: 'i2', billId: 'b2', uploadKey: 'demo-upload-2', sortOrder: 1, state: 'uploading' },
  ]);
  assert.deepEqual(await repository.getRevenue('2026-12-19', '2026-12-19'), {
    approvedCount: 1, revenueVnd: 410000, cashVnd: 410000, bankTransferVnd: 0,
  });
});

test('image lookups require matching bill and active Admin or owning staff', async (t) => {
  const { AdminRepository } = await import('./d1.ts');
  const repository = new AdminRepository(binding(openDatabase(t)));
  assert.equal((await repository.findBillImage('b2', 'i1', 'u0')).driveFileId, 'demo-drive-1');
  assert.equal(await repository.findBillImage('b1', 'i1', 'u0'), null);
  assert.equal(await repository.findBillImage('b2', 'i1', 'u1'), null);
  assert.equal((await repository.findBillImage('b2', 'i1', 'u2')).driveFileId, 'demo-drive-1');
  assert.equal(await repository.findBillImage('b2', 'i1', 'u3'), null);
});

const { setup } = await import('./admin-test-harness.mjs');

test('Admin read routes follow pagination, hide Drive IDs, and reject invalid filters', async (t) => {
  const { api } = setup(t, { phase2: false });
  const page = await api('/appointments?limit=1&from=2026-12-19&to=2026-12-19');
  assert.equal(page.status, 200);
  const { data } = page;
  assert.equal(data.items.length, 1);
  const next = await api('/appointments?limit=1&cursor=' + encodeURIComponent(data.nextCursor));
  assert.notEqual(next.data.items[0].id, data.items[0].id);
  for (const path of ['/api/appointments?limit=0', '/api/appointments?from=2026-02-31', '/api/appointments?cursor=bad', '/api/bills?status=unknown']) {
    assert.equal((await api(path.slice(4))).status, 422);
  }
  const cancelledBills = await api('/bills?status=cancelled');
  assert.equal(cancelledBills.status, 200);
  assert.ok(cancelledBills.data.items.every((row) => row.status === 'cancelled'));
  const bills = await api('/bills?status=pending&staffId=u2');
  assert.equal(bills.data.count, 1);
  const detail = await api('/bills/b2');
  assert.equal(detail.status, 200);
  const bill = detail.data;
  assert.equal(bill.images[0].id, 'i1');
  assert.equal('driveFileId' in bill.images[0], false);
  assert.equal((await api('/bills/unknown')).status, 404);
  assert.equal((await api('/bills/b2/images/i1')).status, 404);
});
