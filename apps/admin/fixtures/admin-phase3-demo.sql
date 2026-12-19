-- Optional synthetic payroll and month boundary fixture. Apply after admin-demo.sql.
INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
VALUES ('phase3-customer', 'Khách Mẫu Đợt 3', 'khách mẫu đợt 3', '000 000 0003', '0000000003')
ON CONFLICT(id) DO NOTHING;

INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, created_by)
VALUES
  ('phase3-prior', 'phase3-customer', '2026-11-30', '08:00', 'walk_in', 'u0'),
  ('phase3-later', 'phase3-customer', '2026-12-20', '10:00', 'organic', 'u0')
ON CONFLICT(id) DO NOTHING;

INSERT INTO bills (id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
  status, approved_by, approved_at, created_by)
VALUES
  ('phase3-prior', 'phase3-prior', 'u1', '2026-11-30', 500000, 'bank_transfer',
    'approved', 'u0', '2026-12-02T00:00:00.000Z', 'u0'),
  ('phase3-later', 'phase3-later', 'u1', '2026-12-20', 10003, 'bank_transfer',
    'approved', 'u0', '2026-12-22T00:00:00.000Z', 'u0')
ON CONFLICT(id) DO NOTHING;

INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by)
VALUES ('phase3-base', 'u1', 'month', 7500000, '2026-12-01', 'u0')
ON CONFLICT(id) DO NOTHING;

INSERT INTO payroll_adjustments (id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by)
VALUES ('phase3-penalty', 'u1', '2026-12-20', 'penalty', 10000, 'Điều chỉnh mẫu', 'u0')
ON CONFLICT(id) DO NOTHING;
