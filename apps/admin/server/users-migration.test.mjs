import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const migrationDir = new URL('../migrations/', import.meta.url);
const preMigrations = [
  '0001_admin_foundation.sql',
  '0002_admin_workflows.sql',
  '0003_drive_image_reservations.sql',
  '0004_admin_password_auth.sql',
  '0005_mcp_integration.sql',
  '0006_mcp_hardening.sql',
];
const targetMigration = '0007_optional_staff_email.sql';
const demoFixture = new URL('../fixtures/admin-demo.sql', import.meta.url);

function loadPopulatedPreUpgradeDb(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON;');
  for (const name of preMigrations) {
    db.exec(readFileSync(new URL(name, migrationDir), 'utf8'));
  }
  db.exec(readFileSync(demoFixture, 'utf8'));
  // Populate remaining tables referencing users(id) / admin_credentials(user_id)
  db.exec(`
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
      VALUES ('svc1', 'MCP Reader', 'svc1@service.invalid', 'admin', 1, 1);
    INSERT INTO admin_credentials (user_id, username, password_hash, password_changed_at)
      VALUES ('u0', 'hong', 'scrypt$fixture-hash', '2026-12-20T00:00:00.000Z');
    INSERT INTO admin_sessions (token_digest, user_id, expires_at)
      VALUES ('${'a'.repeat(64)}', 'u0', 1900000000);
    INSERT INTO mcp_tokens (id, name, env, token_prefix, token_digest, user_id, scopes_json, expires_at, created_by, created_at)
      VALUES ('tok1', 'Reader 1', 'production', 'nk_mcp_prod_', '${'b'.repeat(64)}', 'svc1', '["read:today"]', 1900000000, 'u0', 1797800000);
    INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by)
      VALUES ('sal1', 'u1', 'month', 7000000, '2026-12-01', 'u0');
    INSERT INTO payroll_adjustments (id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by)
      VALUES ('adj1', 'u1', '2026-12-19', 'penalty', 10000, 'Đi muộn', 'u0');
    INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
      VALUES ('log1', 'u0', 'bill.approve', 'bill', 'b1', 'req-1', '{"ok":true}');
    INSERT INTO mutation_keys (id, actor_id, operation, target_key, request_key, payload_hash, result_id)
      VALUES ('mk1', 'u0', 'bill.approve', 'b1', 'key-1', 'hash-1', 'b1');
    INSERT INTO admin_write_windows (actor_id, minute, requests)
      VALUES ('u0', 29963000, 3);
  `);
  return db;
}

const snapshotTables = [
  'stores', 'customers', 'appointments', 'bills', 'bill_images',
  'commission_history', 'salary_history', 'payroll_adjustments',
  'audit_log', 'mutation_keys', 'admin_write_windows',
  'admin_credentials', 'admin_sessions', 'mcp_tokens',
];

test('0007 upgrades a populated database inside a transaction with foreign_keys ON', (t) => {
  const db = loadPopulatedPreUpgradeDb(t);
  const before = Object.fromEntries(
    snapshotTables.map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()]),
  );
  const usersBefore = db.prepare('SELECT id, full_name, email_normalized, identity_issuer, identity_sub, role, is_active, is_service_account, created_at, updated_at FROM users ORDER BY id').all();
  const triggersBefore = db.prepare("SELECT tbl_name, name FROM sqlite_master WHERE type = 'trigger' ORDER BY tbl_name, name").all();
  const indexesBefore = db.prepare("SELECT tbl_name, name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'users' AND name NOT LIKE 'sqlite_autoindex_%' ORDER BY name").all();

  const sql = readFileSync(new URL(targetMigration, migrationDir), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  // Foreign keys clean
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

  // Every child table row (including bill_code, admin_credentials, admin_sessions, mcp_tokens, audit_log) is identical
  for (const table of snapshotTables) {
    const after = db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all();
    assert.deepEqual(after, before[table], `table ${table} drifted`);
  }

  // Existing users preserved verbatim with NULL phones
  const usersAfter = db.prepare('SELECT id, full_name, email_normalized, phone_raw, phone_normalized, identity_issuer, identity_sub, role, is_active, is_service_account, created_at, updated_at FROM users ORDER BY id').all();
  assert.deepEqual(
    usersAfter.map((row) => ({ ...row })),
    usersBefore.map((row) => ({ ...row, phone_raw: null, phone_normalized: null })),
  );

  // All triggers and users indexes remain installed
  assert.deepEqual(
    db.prepare("SELECT tbl_name, name FROM sqlite_master WHERE type = 'trigger' ORDER BY tbl_name, name").all(),
    triggersBefore,
  );
  assert.deepEqual(
    db.prepare("SELECT tbl_name, name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'users' AND name NOT LIKE 'sqlite_autoindex_%' ORDER BY name").all(),
    indexesBefore,
  );

  // Storage constraints work as specified
  // 1. Multiple staff without email allowed
  db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-new-1', 'NV Một', NULL, '0901 111 222', '0901111222', 'staff');
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-new-2', 'NV Hai', NULL, '0902 222 333', '0902222333', 'staff');
  `);
  // 2. Duplicate normalized phone rejected
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-dup', 'NV Trùng', NULL, '+84901111222', '0901111222', 'staff');
  `), /UNIQUE/);
  // 3. Phone raw/normalized must both be NULL or both non-NULL
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-half-1', 'NV Thiếu norm', NULL, '0903333444', NULL, 'staff');
  `), /CHECK/);
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-half-2', 'NV Thiếu raw', NULL, NULL, '0903333444', 'staff');
  `), /CHECK/);
  // 4. Invalid phone_normalized rejected
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('s-bad-phone', 'NV SĐT lỗi', NULL, '12345', '12345', 'staff');
  `), /CHECK/);
  // 5. Human admin without email or with blank email rejected
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
      VALUES ('a-no-email', 'Admin thiếu', NULL, '0904444555', '0904444555', 'admin');
  `), /CHECK/);
  assert.throws(() => db.exec(`
    INSERT INTO users (id, full_name, email_normalized, role)
      VALUES ('a-empty-email', 'Admin rỗng', '', 'admin');
  `), /CHECK/);
  // 6. Promoting emailless staff to admin rejected
  assert.throws(() => db.exec("UPDATE users SET role = 'admin' WHERE id = 's-new-1'"), /CHECK/);

  // 7. Critical triggers still enforce rules after upgrade
  assert.throws(() => db.exec("UPDATE users SET is_active = 0 WHERE id = 'u0'"), /LAST_ADMIN/);
  assert.throws(() => db.exec("DELETE FROM users WHERE id = 'u1'"), /USER_HISTORY/);
  assert.throws(() => db.exec("DELETE FROM appointments WHERE id = 'a1'"), /APPOINTMENT_HISTORY/);
  assert.throws(() => db.exec("DELETE FROM bills WHERE id = 'b1'"), /BILL_HISTORY/);
  assert.throws(() => db.exec("DELETE FROM audit_log WHERE id = 'log1'"), /AUDIT_APPEND_ONLY/);
  assert.throws(() => db.exec("DELETE FROM mcp_tokens WHERE id = 'tok1'"), /MCP_TOKEN_HISTORY/);
  assert.throws(() => db.exec("INSERT INTO admin_credentials (user_id, username, password_hash) VALUES ('svc1', 'svc1', 'x')"), /SERVICE_ACCOUNT_CREDENTIALS/);

  // 8. Permission change still revokes sessions & MCP tokens
  db.exec(`
    INSERT INTO users (id, full_name, email_normalized, role, is_active) VALUES ('u-temp', 'Admin Temp', 'temp@example.invalid', 'admin', 1);
    INSERT INTO admin_credentials (user_id, username, password_hash) VALUES ('u-temp', 'utemp', 'hash');
    INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES ('${'c'.repeat(64)}', 'u-temp', 1900000000);
  `);
  db.exec("UPDATE users SET is_active = 0 WHERE id = 'u-temp'");
  assert.equal(db.prepare("SELECT count(*) AS n FROM admin_sessions WHERE user_id = 'u-temp'").get().n, 0);
  db.exec("UPDATE users SET is_active = 0 WHERE id = 'svc1'");
  assert.ok(db.prepare("SELECT revoked_at FROM mcp_tokens WHERE id = 'tok1'").get().revoked_at > 0);
});
