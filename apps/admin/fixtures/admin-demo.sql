-- Synthetic fixture for an isolated development database. No deliverable email or phone numbers.
INSERT INTO stores (id, name, address, open_time, close_time, updated_at)
VALUES ('store', 'Neko Nail', 'Địa chỉ mẫu', '09:00', '20:30', '2026-12-19T01:00:00.000Z')
ON CONFLICT(id) DO NOTHING;

INSERT INTO users (id, full_name, email_normalized, identity_issuer, identity_sub, role, is_active)
VALUES
    ('u0', 'Admin Mẫu', 'admin@example.invalid', 'https://identity.example.invalid', 'demo-admin', 'admin', 1),
    ('u1', 'Linh', 'linh@example.invalid', NULL, NULL, 'staff', 1),
    ('u2', 'Mai', 'mai@example.invalid', NULL, NULL, 'staff', 1),
    ('u3', 'Admin Đã khóa', 'locked@example.invalid', 'https://identity.example.invalid', 'demo-locked', 'admin', 0)
ON CONFLICT(id) DO NOTHING;

INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
VALUES ('c1', 'Mẫu', 'mẫu', '000 000 0001', '0000000001'), ('c2', 'Mẫu', 'mẫu', '000 000 0002', '0000000002')
ON CONFLICT(id) DO NOTHING;

INSERT INTO appointments (
    id, customer_id, appointment_date, appointment_time, source, deposit_vnd,
    status, cancelled_at, cancelled_by, created_by
)
VALUES
    ('a1', 'c1', '2026-12-19', '09:30', 'organic', 70000, 'active', NULL, NULL, 'u0'),
    ('a2', 'c1', '2026-12-19', '11:00', 'ads', 0, 'active', NULL, NULL, 'u0'),
    ('a3', 'c2', '2026-12-19', '15:00', 'walk_in', 0, 'active', NULL, NULL, 'u0'),
    ('a4', 'c2', '2026-12-19', '17:00', 'organic', 20000, 'cancelled', '2026-12-19T08:00:00.000Z', 'u0', 'u0')
ON CONFLICT(id) DO NOTHING;

INSERT INTO bills (
    sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
    status, approved_by, approved_at, cancelled_by, cancelled_at, cancel_reason, created_by, created_at
)
VALUES
    (1, 'b1', 'a1', 'u1', '2026-12-19', 410000, 'cash', 'approved', 'u0', '2026-12-19T04:00:00.000Z',
        NULL, NULL, NULL, 'u0', '2026-12-19T03:00:00.000Z'),
    (2, 'b2', 'a2', 'u2', '2026-12-19', 280000, 'bank_transfer', 'pending', NULL, NULL,
        NULL, NULL, NULL, 'u0', '2026-12-19T05:00:00.000Z'),
    (3, 'b3', 'a3', 'u1', '2026-12-19', 190000, 'cash', 'cancelled', NULL, NULL,
        'u0', '2026-12-19T09:00:00.000Z', 'Bill mẫu đã hủy', 'u0', '2026-12-19T08:30:00.000Z')
ON CONFLICT(id) DO NOTHING;

INSERT INTO bill_images (
    id, bill_id, drive_file_id, upload_key, state, mime_type, size_bytes, sort_order, uploaded_by, uploaded_at
)
VALUES
    ('i1', 'b2', 'demo-drive-1', 'demo-upload-1', 'ready', 'image/webp', 128, 0, 'u0', '2026-12-19T05:01:00.000Z'),
    ('i2', 'b2', NULL, 'demo-upload-2', 'uploading', NULL, NULL, 1, 'u0', NULL)
ON CONFLICT(id) DO NOTHING;

INSERT INTO commission_history (id, user_id, rate_bp, effective_from, changed_by)
VALUES ('commission-1', 'u1', 1250, '2026-12-01', 'u0'), ('commission-2', 'u2', 1500, '2026-12-01', 'u0')
ON CONFLICT(id) DO NOTHING;
