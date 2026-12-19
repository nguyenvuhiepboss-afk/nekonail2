CREATE TABLE stores (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'store'),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    address TEXT NOT NULL,
    open_time TEXT NOT NULL CHECK (open_time GLOB '[0-2][0-9]:[0-5][0-9]' AND open_time < '24:00'),
    close_time TEXT NOT NULL CHECK (close_time GLOB '[0-2][0-9]:[0-5][0-9]' AND close_time < '24:00'),
    timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh' CHECK (timezone = 'Asia/Ho_Chi_Minh'),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (open_time < close_time)
) STRICT;

CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
    email_normalized TEXT NOT NULL UNIQUE CHECK (email_normalized = lower(trim(email_normalized)) AND length(email_normalized) > 0),
    identity_issuer TEXT,
    identity_sub TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (identity_issuer, identity_sub),
    CHECK (
        (identity_issuer IS NULL AND identity_sub IS NULL)
        OR (identity_issuer IS NOT NULL AND identity_sub IS NOT NULL
            AND length(identity_issuer) > 0 AND length(identity_sub) > 0)
    )
) STRICT;

CREATE INDEX users_active_admins ON users(id) WHERE role = 'admin' AND is_active = 1;

CREATE TABLE customers (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
    name_search TEXT NOT NULL CHECK (length(trim(name_search)) > 0),
    phone_raw TEXT NOT NULL CHECK (length(trim(phone_raw)) > 0),
    phone_normalized TEXT NOT NULL UNIQUE CHECK (
        phone_normalized GLOB '0[0-9]*'
        AND phone_normalized NOT GLOB '*[^0-9]*'
        AND length(phone_normalized) BETWEEN 10 AND 11
    ),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE appointments (
    id TEXT PRIMARY KEY NOT NULL,
    customer_id TEXT NOT NULL REFERENCES customers(id),
    appointment_date TEXT NOT NULL CHECK (date(appointment_date, '+0 days') IS appointment_date),
    appointment_time TEXT NOT NULL CHECK (
        appointment_time GLOB '[0-2][0-9]:[0-5][0-9]' AND appointment_time < '24:00'
    ),
    source TEXT NOT NULL CHECK (source IN ('ads', 'organic', 'walk_in')),
    deposit_vnd INTEGER NOT NULL DEFAULT 0 CHECK (deposit_vnd BETWEEN 0 AND 9007199254740991),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
    cancelled_at TEXT,
    cancelled_by TEXT REFERENCES users(id),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (
        (status = 'active' AND cancelled_at IS NULL AND cancelled_by IS NULL)
        OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)
    )
) STRICT;

CREATE INDEX appointments_active_schedule
    ON appointments(appointment_date DESC, appointment_time DESC, id DESC) WHERE status = 'active';
CREATE INDEX appointments_customer_history
    ON appointments(customer_id, appointment_date DESC, appointment_time DESC, id DESC);

CREATE TABLE bills (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    bill_code TEXT GENERATED ALWAYS AS ('#NK-' || printf('%04d', sequence)) STORED UNIQUE,
    appointment_id TEXT NOT NULL REFERENCES appointments(id),
    staff_id TEXT NOT NULL REFERENCES users(id),
    business_date TEXT NOT NULL CHECK (date(business_date, '+0 days') IS business_date),
    total_amount_vnd INTEGER NOT NULL CHECK (total_amount_vnd BETWEEN 1 AND 9007199254740991),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('bank_transfer', 'cash')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'cancelled')),
    approved_by TEXT REFERENCES users(id),
    approved_at TEXT,
    cancelled_by TEXT REFERENCES users(id),
    cancelled_at TEXT,
    cancel_reason TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
    CHECK (status <> 'approved' OR approved_at IS NOT NULL),
    CHECK (status <> 'pending' OR approved_at IS NULL),
    CHECK (
        (status <> 'cancelled' AND cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL)
        OR (status = 'cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL
            AND cancel_reason IS NOT NULL AND length(trim(cancel_reason)) > 0)
    )
) STRICT;

CREATE UNIQUE INDEX bills_one_effective_per_appointment
    ON bills(appointment_id) WHERE status IN ('pending', 'approved');
CREATE INDEX bills_appointment_history ON bills(appointment_id, business_date DESC, created_at DESC, id DESC);
CREATE INDEX bills_recent
    ON bills(business_date DESC, created_at DESC, id DESC) WHERE status IN ('pending', 'approved');
CREATE INDEX bills_by_status ON bills(status, business_date DESC, created_at DESC, id DESC);
CREATE INDEX bills_by_staff
    ON bills(staff_id, business_date DESC, created_at DESC, id DESC) WHERE status IN ('pending', 'approved');

CREATE TABLE bill_images (
    id TEXT PRIMARY KEY NOT NULL,
    bill_id TEXT NOT NULL REFERENCES bills(id),
    drive_file_id TEXT UNIQUE CHECK (length(drive_file_id) > 0),
    upload_key TEXT NOT NULL UNIQUE CHECK (length(upload_key) > 0),
    state TEXT NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'ready', 'failed')),
    mime_type TEXT CHECK (mime_type IN ('image/jpeg', 'image/webp')),
    size_bytes INTEGER CHECK (size_bytes > 0),
    sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
    uploaded_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    uploaded_at TEXT,
    UNIQUE (bill_id, sort_order),
    CHECK (
        (state <> 'ready' AND uploaded_at IS NULL)
        OR (state = 'ready' AND drive_file_id IS NOT NULL AND mime_type IS NOT NULL
            AND size_bytes IS NOT NULL AND uploaded_at IS NOT NULL)
    )
) STRICT;

CREATE TABLE commission_history (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id),
    rate_bp INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000 AND rate_bp % 50 = 0),
    effective_from TEXT NOT NULL CHECK (date(effective_from, '+0 days') IS effective_from),
    changed_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (user_id, effective_from)
) STRICT;

CREATE TABLE salary_history (
    id TEXT PRIMARY KEY NOT NULL,
    staff_id TEXT NOT NULL REFERENCES users(id),
    basis TEXT NOT NULL CHECK (basis IN ('day', 'month')),
    amount_vnd INTEGER NOT NULL CHECK (amount_vnd BETWEEN 0 AND 9007199254740991),
    effective_from TEXT NOT NULL CHECK (date(effective_from, '+0 days') IS effective_from),
    changed_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (staff_id, effective_from)
) STRICT;

CREATE TABLE payroll_adjustments (
    id TEXT PRIMARY KEY NOT NULL,
    staff_id TEXT NOT NULL REFERENCES users(id),
    adjustment_date TEXT NOT NULL CHECK (date(adjustment_date, '+0 days') IS adjustment_date),
    kind TEXT NOT NULL CHECK (kind = 'penalty'),
    amount_vnd INTEGER NOT NULL CHECK (amount_vnd BETWEEN 1 AND 9007199254740991),
    reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX payroll_adjustments_period ON payroll_adjustments(adjustment_date, staff_id);

CREATE TABLE audit_log (
    id TEXT PRIMARY KEY NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    change_summary TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(change_summary))
) STRICT;

CREATE INDEX audit_log_entity ON audit_log(entity_type, entity_id, created_at DESC, id DESC);

CREATE TABLE mutation_keys (
    id TEXT PRIMARY KEY NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id),
    operation TEXT NOT NULL,
    target_key TEXT NOT NULL DEFAULT '',
    request_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    result_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (actor_id, operation, target_key, request_key)
) STRICT;

CREATE TRIGGER users_keep_active_admin BEFORE UPDATE OF role, is_active ON users
WHEN OLD.role = 'admin' AND OLD.is_active = 1
    AND (NEW.role <> 'admin' OR NEW.is_active <> 1)
    AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND is_active = 1 AND id <> OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'LAST_ADMIN');
END;

CREATE TRIGGER users_keep_history BEFORE DELETE ON users BEGIN
    SELECT RAISE(ABORT, 'USER_HISTORY');
END;

CREATE TRIGGER appointments_keep_history BEFORE DELETE ON appointments BEGIN
    SELECT RAISE(ABORT, 'APPOINTMENT_HISTORY');
END;

CREATE TRIGGER bills_keep_history BEFORE DELETE ON bills BEGIN
    SELECT RAISE(ABORT, 'BILL_HISTORY');
END;

CREATE TRIGGER appointments_guard_bill BEFORE UPDATE ON appointments
WHEN (NEW.customer_id IS NOT OLD.customer_id OR NEW.appointment_date IS NOT OLD.appointment_date
    OR NEW.appointment_time IS NOT OLD.appointment_time OR NEW.deposit_vnd IS NOT OLD.deposit_vnd
    OR NEW.source IS NOT OLD.source OR NEW.status IS NOT OLD.status)
    AND EXISTS (SELECT 1 FROM bills WHERE appointment_id = OLD.id AND status IN ('pending', 'approved'))
BEGIN
    SELECT RAISE(ABORT, 'APPOINTMENT_HAS_BILL');
END;

CREATE TRIGGER bills_require_active_appointment BEFORE INSERT ON bills
WHEN NEW.status IN ('pending', 'approved')
    AND NOT EXISTS (SELECT 1 FROM appointments WHERE id = NEW.appointment_id AND status = 'active')
BEGIN
    SELECT RAISE(ABORT, 'APPOINTMENT_NOT_ACTIVE');
END;

CREATE TRIGGER bills_preserve_record BEFORE UPDATE ON bills
WHEN NEW.sequence IS NOT OLD.sequence OR NEW.id IS NOT OLD.id
    OR NEW.appointment_id IS NOT OLD.appointment_id OR NEW.staff_id IS NOT OLD.staff_id
    OR NEW.business_date IS NOT OLD.business_date OR NEW.total_amount_vnd IS NOT OLD.total_amount_vnd
    OR NEW.payment_method IS NOT OLD.payment_method OR NEW.created_by IS NOT OLD.created_by
    OR NEW.created_at IS NOT OLD.created_at
    OR (OLD.status = 'cancelled' AND (
        NEW.status IS NOT OLD.status OR NEW.cancelled_at IS NOT OLD.cancelled_at
        OR NEW.cancelled_by IS NOT OLD.cancelled_by OR NEW.cancel_reason IS NOT OLD.cancel_reason
    ))
    OR (OLD.status = 'approved' AND NEW.status = 'pending')
    OR ((OLD.status <> 'pending' OR NEW.status <> 'approved')
        AND (NEW.approved_at IS NOT OLD.approved_at OR NEW.approved_by IS NOT OLD.approved_by))
BEGIN
    SELECT RAISE(ABORT, 'BILL_IMMUTABLE');
END;

CREATE TRIGGER bills_require_ready_images BEFORE UPDATE OF status ON bills
WHEN OLD.status = 'pending' AND NEW.status = 'approved'
    AND EXISTS (SELECT 1 FROM bill_images WHERE bill_id = OLD.id AND state <> 'ready')
BEGIN
    SELECT RAISE(ABORT, 'BILL_IMAGES_NOT_READY');
END;

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN
    SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN
    SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY');
END;
