import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const migrationsDir = new URL('../migrations/', import.meta.url);

test('0010_optional_staff_email preserves 0001-0009 schema, data, triggers and allows staff without email', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  const finalMigration = '0010_optional_staff_email.sql';
  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql') && file <= finalMigration)
    .sort();
  assert.deepEqual(files.slice(-4), [
    '0007_appointment_customer_names.sql',
    '0008_admin_audit_history.sql',
    '0009_optional_customer_phone.sql',
    '0010_optional_staff_email.sql',
  ]);

  for (const file of files.slice(0, -1)) {
    db.exec(readFileSync(new URL(file, migrationsDir), 'utf8'));
  }

  db.exec(`
    INSERT INTO stores (id, name, address, open_time, close_time)
    VALUES ('store', 'Neko Nail', 'Ha Noi', '09:00', '20:30');
    INSERT INTO users (id, full_name, email_normalized, role, is_active)
    VALUES ('u0', 'Admin', 'admin@example.invalid', 'admin', 1),
           ('u1', 'Linh', 'linh@example.invalid', 'staff', 1);
    INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
    VALUES ('c1', 'Ten Ho So Moi', 'ten ho so moi', '0901234567', '0901234567'),
           ('c2', 'Khach Khong SDT', 'khach khong sdt', '', NULL);
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, created_by)
    VALUES ('a1', 'c1', '2026-12-25', '10:00', 'organic', 50000, 'u0'),
           ('a2', 'c2', '2026-12-25', '11:00', 'walk_in', 0, 'u0');
    UPDATE appointments SET customer_name = 'Ten Dat Lich Cu', customer_name_search = 'ten dat lich cu' WHERE id = 'a1';
  `);
  db.prepare('INSERT INTO admin_credentials (user_id, username, password_hash) VALUES (?, ?, ?)')
    .run('u0', 'admin', 'pbkdf2-sha256$100000$' + '0'.repeat(32) + '$' + '0'.repeat(64));
  db.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run('1'.repeat(64), 'u0', 9999999999);
  db.prepare('INSERT INTO mutation_keys (id, actor_id, operation, target_key, request_key, payload_hash, result_id, audit_before) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('mk1', 'u0', 'appointment.update', 'a1', 'rk1', 'ph1', 'a1', '{"deposit":0}');
  db.prepare('INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('al1', 'u0', 'appointment.update', 'appointment', 'a1', 'req1', '{"ok":true}');

  const triggersBefore = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all().map((row) => row.name);
  const indexesBefore = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name);

  db.exec(readFileSync(new URL('0010_optional_staff_email.sql', migrationsDir), 'utf8'));

  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(
    { ...db.prepare('SELECT customer_name, customer_name_search FROM appointments WHERE id = ?').get('a1') },
    { customer_name: 'Ten Dat Lich Cu', customer_name_search: 'ten dat lich cu' },
  );
  assert.equal(db.prepare('SELECT audit_before FROM mutation_keys WHERE id = ?').get('mk1').audit_before, '{"deposit":0}');
  assert.deepEqual(
    { ...db.prepare('SELECT phone_raw, phone_normalized FROM customers WHERE id = ?').get('c2') },
    { phone_raw: '', phone_normalized: null },
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM admin_sessions').get().count, 1);

  const triggersAfter = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all().map((row) => row.name);
  const indexesAfter = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(triggersAfter, triggersBefore);
  assert.deepEqual(indexesAfter, indexesBefore);

  // Staff without email, with phone succeeds.
  db.prepare("INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role) VALUES ('u2', 'Mai', NULL, '0912345678', '0912345678', 'staff')").run();
  // Admin without email fails.
  assert.throws(() => db.prepare("INSERT INTO users (id, full_name, email_normalized, role) VALUES ('u3', 'Admin2', NULL, 'admin')").run());
  // Duplicate staff phone fails.
  assert.throws(() => db.prepare("INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role) VALUES ('u4', 'Lan', NULL, '0912 345 678', '0912345678', 'staff')").run());
});
