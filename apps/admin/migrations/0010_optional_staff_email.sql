-- Make staff email optional (NULL, never a fake placeholder) and store optional user phone numbers.
-- Uses PRAGMA defer_foreign_keys = ON and snapshots/clears/restores dependent tables so the rebuild
-- succeeds inside a single Cloudflare D1 transaction with foreign_keys = ON and preserves
-- admin_credentials, admin_sessions, bills (including sequence/bill_code), audit_log, and mcp_tokens.
-- 0001-0009 remain immutable. Preserves appointments.customer_name*, mutation_keys.audit_before, and 0007-0009 objects. Back up Production D1 via Time Travel bookmark before applying.

PRAGMA defer_foreign_keys = ON;

-- 1. Snapshot dependent tables (exact column lists; excludes generated column bills.bill_code).
CREATE TABLE _mig_appointments AS
    SELECT id, customer_id, appointment_date, appointment_time, source, deposit_vnd,
           status, cancelled_at, cancelled_by, created_by, created_at, updated_at, revision,
           customer_name, customer_name_search
    FROM appointments;
CREATE TABLE _mig_bills AS
    SELECT sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
           status, approved_by, approved_at, cancelled_by, cancelled_at, cancel_reason,
           created_by, created_at, updated_at
    FROM bills;
CREATE TABLE _mig_bill_images AS
    SELECT id, bill_id, drive_file_id, upload_key, state, mime_type, size_bytes, sort_order,
           uploaded_by, created_at, uploaded_at, preview_object_id, upload_digest,
           upload_request_key, drive_folder_id
    FROM bill_images;
CREATE TABLE _mig_commission_history AS
    SELECT id, user_id, rate_bp, effective_from, changed_by, created_at
    FROM commission_history;
CREATE TABLE _mig_salary_history AS
    SELECT id, staff_id, basis, amount_vnd, effective_from, changed_by, created_at
    FROM salary_history;
CREATE TABLE _mig_payroll_adjustments AS
    SELECT id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by, created_at
    FROM payroll_adjustments;
CREATE TABLE _mig_audit_log AS
    SELECT id, actor_id, action, entity_type, entity_id, request_id, created_at, change_summary
    FROM audit_log;
CREATE TABLE _mig_mutation_keys AS
    SELECT id, actor_id, operation, target_key, request_key, payload_hash, result_id, created_at, audit_before
    FROM mutation_keys;
CREATE TABLE _mig_admin_write_windows AS
    SELECT actor_id, minute, requests
    FROM admin_write_windows;
CREATE TABLE _mig_admin_credentials AS
    SELECT user_id, username, password_hash, password_changed_at
    FROM admin_credentials;
CREATE TABLE _mig_admin_sessions AS
    SELECT token_digest, user_id, expires_at
    FROM admin_sessions;
CREATE TABLE _mig_mcp_tokens AS
    SELECT id, name, env, token_prefix, token_digest, user_id, scopes_json, expires_at,
           revoked_at, revoked_by, last_used_at, created_by, created_at
    FROM mcp_tokens;

-- 2. Temporarily drop DELETE guards and external triggers that reference users.
DROP TRIGGER IF EXISTS appointments_keep_history;
DROP TRIGGER IF EXISTS appointments_capture_customer_name;
DROP TRIGGER IF EXISTS bills_keep_history;
DROP TRIGGER IF EXISTS audit_log_no_delete;
DROP TRIGGER IF EXISTS mcp_tokens_no_delete;
DROP TRIGGER IF EXISTS mcp_service_no_credentials_insert;
DROP TRIGGER IF EXISTS mcp_service_no_credentials_update;

-- 3. Clear dependent rows leaves-first so DROP TABLE users neither cascades nor leaves deferred FK counts.
DELETE FROM bill_images;
DELETE FROM admin_sessions;
DELETE FROM mcp_tokens;
DELETE FROM audit_log;
DELETE FROM mutation_keys;
DELETE FROM admin_write_windows;
DELETE FROM commission_history;
DELETE FROM salary_history;
DELETE FROM payroll_adjustments;
DELETE FROM bills;
DELETE FROM admin_credentials;
DELETE FROM appointments;

-- 4. Rebuild users with nullable email_normalized and optional unique phone columns.
CREATE TABLE users_new (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
    email_normalized TEXT UNIQUE CHECK (
        email_normalized IS NULL
        OR (email_normalized = lower(trim(email_normalized)) AND length(email_normalized) > 0)
    ),
    phone_raw TEXT CHECK (
        phone_raw IS NULL
        OR (phone_raw = trim(phone_raw) AND length(phone_raw) > 0)
    ),
    phone_normalized TEXT UNIQUE CHECK (
        phone_normalized IS NULL
        OR (
            phone_normalized GLOB '0[0-9]*'
            AND phone_normalized NOT GLOB '*[^0-9]*'
            AND length(phone_normalized) BETWEEN 10 AND 11
        )
    ),
    identity_issuer TEXT,
    identity_sub TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    is_service_account INTEGER NOT NULL DEFAULT 0 CHECK (is_service_account IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (identity_issuer, identity_sub),
    CHECK (
        (identity_issuer IS NULL AND identity_sub IS NULL)
        OR (identity_issuer IS NOT NULL AND identity_sub IS NOT NULL
            AND length(identity_issuer) > 0 AND length(identity_sub) > 0)
    ),
    CHECK ((phone_raw IS NULL) = (phone_normalized IS NULL)),
    CHECK (
        role <> 'admin'
        OR is_service_account = 1
        OR (email_normalized IS NOT NULL AND length(email_normalized) > 0)
    )
) STRICT;

INSERT INTO users_new (
    id, full_name, email_normalized, phone_raw, phone_normalized,
    identity_issuer, identity_sub, role, is_active, is_service_account, created_at, updated_at
)
SELECT
    id, full_name, email_normalized, NULL, NULL,
    identity_issuer, identity_sub, role, is_active, is_service_account, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

-- 5. Recreate users indexes and latest triggers (from 0001, 0004, 0005, 0006).
CREATE INDEX users_active_admins ON users(id) WHERE role = 'admin' AND is_active = 1;
CREATE INDEX users_active_human_admins ON users(id)
    WHERE role = 'admin' AND is_active = 1 AND is_service_account = 0;

CREATE TRIGGER users_keep_active_admin
BEFORE UPDATE OF role, is_active, is_service_account ON users
WHEN OLD.role = 'admin' AND OLD.is_active = 1 AND OLD.is_service_account = 0
    AND (NEW.role <> 'admin' OR NEW.is_active <> 1 OR NEW.is_service_account <> 0)
    AND NOT EXISTS (
        SELECT 1 FROM users
        WHERE role = 'admin' AND is_active = 1 AND is_service_account = 0 AND id <> OLD.id
    )
BEGIN
    SELECT RAISE(ABORT, 'LAST_ADMIN');
END;

CREATE TRIGGER users_keep_history BEFORE DELETE ON users BEGIN
    SELECT RAISE(ABORT, 'USER_HISTORY');
END;

CREATE TRIGGER admin_permission_change_revokes_sessions
AFTER UPDATE OF role, is_active ON users
WHEN NEW.role <> 'admin' OR NEW.is_active = 0
BEGIN
    DELETE FROM admin_sessions WHERE user_id = OLD.id;
END;

CREATE TRIGGER mcp_user_to_service_guard
BEFORE UPDATE OF is_service_account ON users
WHEN OLD.is_service_account = 0 AND NEW.is_service_account = 1
    AND (
        EXISTS (SELECT 1 FROM admin_credentials WHERE user_id = OLD.id)
        OR EXISTS (SELECT 1 FROM bills WHERE staff_id = OLD.id)
    )
BEGIN
    SELECT RAISE(ABORT, 'USER_CANNOT_BECOME_SERVICE_ACCOUNT');
END;

CREATE TRIGGER mcp_user_permission_revokes_tokens
AFTER UPDATE OF role, is_active, is_service_account ON users
WHEN NEW.role <> 'admin' OR NEW.is_active = 0 OR NEW.is_service_account <> OLD.is_service_account
BEGIN
    UPDATE mcp_tokens
    SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER)
    WHERE user_id = OLD.id AND revoked_at IS NULL;
END;

-- 6. Restore dependent rows parent-first.
INSERT INTO appointments (
    id, customer_id, appointment_date, appointment_time, source, deposit_vnd,
    status, cancelled_at, cancelled_by, created_by, created_at, updated_at, revision,
    customer_name, customer_name_search
)
SELECT id, customer_id, appointment_date, appointment_time, source, deposit_vnd,
       status, cancelled_at, cancelled_by, created_by, created_at, updated_at, revision,
       customer_name, customer_name_search
FROM _mig_appointments;

INSERT INTO admin_credentials (user_id, username, password_hash, password_changed_at)
SELECT user_id, username, password_hash, password_changed_at
FROM _mig_admin_credentials;

INSERT INTO bills (
    sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
    status, approved_by, approved_at, cancelled_by, cancelled_at, cancel_reason,
    created_by, created_at, updated_at
)
SELECT sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
       status, approved_by, approved_at, cancelled_by, cancelled_at, cancel_reason,
       created_by, created_at, updated_at
FROM _mig_bills;

INSERT INTO bill_images (
    id, bill_id, drive_file_id, upload_key, state, mime_type, size_bytes, sort_order,
    uploaded_by, created_at, uploaded_at, preview_object_id, upload_digest,
    upload_request_key, drive_folder_id
)
SELECT id, bill_id, drive_file_id, upload_key, state, mime_type, size_bytes, sort_order,
       uploaded_by, created_at, uploaded_at, preview_object_id, upload_digest,
       upload_request_key, drive_folder_id
FROM _mig_bill_images;

INSERT INTO admin_sessions (token_digest, user_id, expires_at)
SELECT token_digest, user_id, expires_at
FROM _mig_admin_sessions;

INSERT INTO mcp_tokens (
    id, name, env, token_prefix, token_digest, user_id, scopes_json, expires_at,
    revoked_at, revoked_by, last_used_at, created_by, created_at
)
SELECT id, name, env, token_prefix, token_digest, user_id, scopes_json, expires_at,
       revoked_at, revoked_by, last_used_at, created_by, created_at
FROM _mig_mcp_tokens;

INSERT INTO commission_history (id, user_id, rate_bp, effective_from, changed_by, created_at)
SELECT id, user_id, rate_bp, effective_from, changed_by, created_at
FROM _mig_commission_history;

INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by, created_at)
SELECT id, staff_id, basis, amount_vnd, effective_from, changed_by, created_at
FROM _mig_salary_history;

INSERT INTO payroll_adjustments (id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by, created_at)
SELECT id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by, created_at
FROM _mig_payroll_adjustments;

INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, created_at, change_summary)
SELECT id, actor_id, action, entity_type, entity_id, request_id, created_at, change_summary
FROM _mig_audit_log;

INSERT INTO mutation_keys (id, actor_id, operation, target_key, request_key, payload_hash, result_id, created_at, audit_before)
SELECT id, actor_id, operation, target_key, request_key, payload_hash, result_id, created_at, audit_before
FROM _mig_mutation_keys;

INSERT INTO admin_write_windows (actor_id, minute, requests)
SELECT actor_id, minute, requests
FROM _mig_admin_write_windows;

-- 7. Remove snapshot tables.
DROP TABLE _mig_bill_images;
DROP TABLE _mig_admin_sessions;
DROP TABLE _mig_mcp_tokens;
DROP TABLE _mig_audit_log;
DROP TABLE _mig_mutation_keys;
DROP TABLE _mig_admin_write_windows;
DROP TABLE _mig_commission_history;
DROP TABLE _mig_salary_history;
DROP TABLE _mig_payroll_adjustments;
DROP TABLE _mig_bills;
DROP TABLE _mig_admin_credentials;
DROP TABLE _mig_appointments;

-- 8. Recreate temporarily dropped triggers verbatim.
CREATE TRIGGER appointments_keep_history BEFORE DELETE ON appointments BEGIN
    SELECT RAISE(ABORT, 'APPOINTMENT_HISTORY');
END;

CREATE TRIGGER appointments_capture_customer_name AFTER INSERT ON appointments
BEGIN
    UPDATE appointments
    SET (customer_name, customer_name_search) = (
        SELECT full_name, name_search FROM customers WHERE id = NEW.customer_id
    )
    WHERE id = NEW.id;
END;

CREATE TRIGGER bills_keep_history BEFORE DELETE ON bills BEGIN
    SELECT RAISE(ABORT, 'BILL_HISTORY');
END;

CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN
    SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER mcp_tokens_no_delete
BEFORE DELETE ON mcp_tokens
BEGIN
    SELECT RAISE(ABORT, 'MCP_TOKEN_HISTORY');
END;

CREATE TRIGGER mcp_service_no_credentials_insert
BEFORE INSERT ON admin_credentials
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_service_account = 1)
BEGIN
    SELECT RAISE(ABORT, 'SERVICE_ACCOUNT_CREDENTIALS');
END;

CREATE TRIGGER mcp_service_no_credentials_update
BEFORE UPDATE OF user_id ON admin_credentials
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_service_account = 1)
BEGIN
    SELECT RAISE(ABORT, 'SERVICE_ACCOUNT_CREDENTIALS');
END;
