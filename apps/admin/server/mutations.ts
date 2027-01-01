import { AdminRepository, normalizeName, normalizePhone } from './d1.ts';
import type { AdminDatabase, Appointment, D1Statement, User } from './d1.ts';
import { ApiProblem, changed, digest, invalid, missing, reused } from './http.ts';
import { MAX_BILL_IMAGES } from '../shared/bill-images.ts';

type Value = string | number | null;
type Query = [sql: string, ...values: Value[]];
type Entity = 'appointment' | 'bill' | 'user' | 'commission' | 'store';
type AppointmentChanges = Partial<Pick<Appointment, 'appointmentDate' | 'appointmentTime' | 'depositVnd' | 'source' | 'revision'>>;
type AppointmentEdit = AppointmentChanges & { fullName?: string; phoneRaw?: string };
type NewAppointment = Pick<Appointment, 'appointmentDate' | 'appointmentTime' | 'depositVnd' | 'source'> & {
  fullName: string; phoneRaw: string; customerId?: string;
};
type NewBill = {
  appointmentId: string; staffId: string; businessDate: string; totalAmountVnd: number;
  paymentMethod: 'cash' | 'bank_transfer'; uploadKeys: string[];
};

const preservesAdmin = `(role <> 'admin' OR is_active = 0 OR is_service_account = 1
  OR (coalesce(?, role) = 'admin' AND coalesce(?, is_active) = 1)
  OR EXISTS (SELECT 1 FROM users other WHERE other.id <> users.id AND other.role = 'admin' AND other.is_active = 1 AND other.is_service_account = 0))`;
const activeAdmin = "EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND is_active = 1)";
const activeWriter = "EXISTS (SELECT 1 FROM users WHERE id = ? AND role IN ('admin', 'staff') AND is_active = 1 AND is_service_account = 0)";
const ownAttempt = 'EXISTS (SELECT 1 FROM mutation_keys WHERE id = ?)';
const auditSnapshots: Record<Entity, string> = {
  appointment: `SELECT json_object('appointmentDate', appointment_date, 'appointmentTime', appointment_time,
    'source', source, 'depositVnd', deposit_vnd, 'status', status) FROM appointments WHERE id = ?`,
  bill: `SELECT json_object('businessDate', bill.business_date, 'totalAmountVnd', bill.total_amount_vnd,
    'paymentMethod', bill.payment_method, 'staffName', staff.full_name, 'status', bill.status)
    FROM bills bill JOIN users staff ON staff.id = bill.staff_id WHERE bill.id = ?`,
  user: `SELECT json_object('role', role, 'isActive', is_active) FROM users WHERE id = ?`,
  commission: `SELECT json_object('rateBp', rate_bp, 'effectiveFrom', effective_from)
    FROM commission_history WHERE id = ?`,
  store: `SELECT json_object('name', name, 'address', address, 'openTime', open_time, 'closeTime', close_time)
    FROM stores WHERE id = ?`,
};

export class AdminMutations {
  private readonly db: AdminDatabase;
  private readonly repository: AdminRepository;
  private readonly actor: string;
  private readonly requestId: string;
  private readonly key: string;
  private readonly clock: Date;

  constructor(
    db: AdminDatabase,
    repository: AdminRepository,
    actor: string,
    requestId: string,
    key: string,
    clock: Date,
  ) {
    this.db = db;
    this.repository = repository;
    this.actor = actor;
    this.requestId = requestId;
    this.key = key;
    this.clock = clock;
  }

  private query([sql, ...values]: Query): D1Statement {
    return this.db.prepare(sql).bind(...values);
  }

  private async execute(
    operation: string, entity: Entity, target: string, resultId: string, payload: unknown,
    eligibility: Query, write: (attemptId: string) => Query[], after?: (attemptId: string) => Query[],
    allowStaff = false,
  ) {
    const attempt = crypto.randomUUID();
    const hash = await digest(new TextEncoder().encode(JSON.stringify(payload)));
    const [condition, ...conditionParams] = eligibility;
    const snapshot = auditSnapshots[entity];
    const actorGuard = allowStaff ? activeWriter : activeAdmin;
    const statements: Query[] = [
      [`INSERT INTO mutation_keys (id, actor_id, operation, target_key, request_key, payload_hash, result_id, audit_before)
        SELECT ?, ?, ?, ?, ?, ?, ?, (${snapshot})
        WHERE ` + actorGuard + ' AND (' + condition + `)
        ON CONFLICT(actor_id, operation, target_key, request_key) DO NOTHING`,
      attempt, this.actor, operation, target, this.key, hash, resultId, resultId, this.actor, ...conditionParams],
      ...write(attempt),
      [`INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
        SELECT ?, ?, ?, ?, ?, ?, json_object('before', json(audit_before), 'after', json((${snapshot})))
        FROM mutation_keys WHERE id = ? AND changes() > 0`,
      attempt, this.actor, operation, entity, resultId, this.requestId, resultId, attempt],
      ...(after?.(attempt) ?? []),
      ['UPDATE mutation_keys SET audit_before = NULL WHERE id = ? AND audit_before IS NOT NULL', attempt],
      [`SELECT id, payload_hash AS hash, result_id AS resultId FROM mutation_keys
        WHERE actor_id = ? AND operation = ? AND target_key = ? AND request_key = ?`,
      this.actor, operation, target, this.key],
    ];
    const results = await this.db.batch<{ id: string; hash: string; resultId: string }>(
      statements.map((statement) => this.query(statement)),
    );
    const record = results.at(-1)?.results[0];
    if (record && record.hash !== hash) reused();
    return record ? { id: record.resultId, replayed: record.id !== attempt } : null;
  }

  async createAppointment(input: NewAppointment, actorRole: 'admin' | 'staff' = 'admin') {
    const id = crypto.randomUUID();
    const newCustomerId = crypto.randomUUID();
    const isStaff = actorRole === 'staff';
    const phone = normalizePhone(input.phoneRaw);
    if (input.phoneRaw && !phone) invalid('phoneRaw');
    const name = normalizeName(input.fullName);
    const result = await this.execute('appointment.create', 'appointment', '', id, input, [
      `? IS NULL OR EXISTS (SELECT 1 FROM customers WHERE id = ? AND phone_normalized = ?)`,
      input.customerId ?? null, input.customerId ?? null, phone,
    ], (attempt) => [
      [`INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
        SELECT ?, ?, ?, ?, ? WHERE ` + ownAttempt + `
        ON CONFLICT(phone_normalized) DO UPDATE SET
          full_name = excluded.full_name, name_search = excluded.name_search, updated_at = ?
        WHERE customers.full_name <> excluded.full_name OR customers.name_search <> excluded.name_search`,
      newCustomerId, input.fullName, name, input.phoneRaw, phone, attempt, this.clock.toISOString()],
      // The insert trigger captures the profile name inside this same transaction.
      [`INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, created_by)
        SELECT ?, coalesce((SELECT id FROM customers WHERE phone_normalized = ?), ?), ?, ?, ?, ?, ?
        WHERE ` + ownAttempt,
      id, phone, newCustomerId, input.appointmentDate, input.appointmentTime, input.source, input.depositVnd,
      this.actor, attempt],
    ], undefined, isStaff);
    if (result) return this.appointmentResult(result, 201, isStaff);
    if (input.customerId !== undefined) invalid('customerId');
    changed();
  }

  async changeAppointment(id: string, input: AppointmentEdit, cancel: boolean) {
    const operation = cancel ? 'appointment.cancel' : 'appointment.update';
    const fullName = input.fullName ?? null;
    const nameSearch = fullName === null ? null : normalizeName(fullName);
    const phoneRaw = input.phoneRaw;
    const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
    if (phoneRaw && !phone) invalid('phoneRaw');
    // Older clients may omit revision. Use the version observed when handling their request.
    const current = input.revision === undefined || phoneRaw !== undefined
      ? await this.repository.getAppointment(id) : null;
    const revision = input.revision ?? current?.revision ?? 0;
    const oldCustomerId = phoneRaw === undefined ? null : current?.customerId ?? null;
    const newCustomerId = phoneRaw === undefined ? null : crypto.randomUUID();
    const now = this.clock.toISOString();
    const result = await this.execute(operation, 'appointment', id, id, input, [
      `EXISTS (SELECT 1 FROM appointments WHERE id = ? AND status = 'active' AND revision = ?)
       AND NOT EXISTS (SELECT 1 FROM bills WHERE appointment_id = ? AND status IN ('pending', 'approved'))`,
      id, revision, id,
    ], (attempt) => {
      if (cancel) return [
        [`UPDATE appointments SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?,
          updated_at = ?, revision = revision + 1 WHERE id = ? AND ` + ownAttempt, now, this.actor, now, id, attempt],
      ];
      const writes: Query[] = [];
      if (phoneRaw !== undefined) writes.push(
        // Split a shared profile only for the appointment being edited.
        [`INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
          SELECT ?, a.customer_name, a.customer_name_search, ?, ?
          FROM appointments a JOIN customers c ON c.id = a.customer_id
          WHERE a.id = ? AND c.phone_normalized IS NOT ?
            AND EXISTS (SELECT 1 FROM appointments other WHERE other.customer_id = c.id AND other.id <> a.id)
            AND ` + ownAttempt + ` ON CONFLICT(phone_normalized) DO NOTHING`,
        newCustomerId, phoneRaw, phone, id, phone, attempt],
        [`UPDATE customers SET phone_raw = ?, phone_normalized = ?, updated_at = ?
          WHERE id = ? AND phone_normalized IS NOT ?
            AND NOT EXISTS (SELECT 1 FROM appointments WHERE customer_id = ? AND id <> ?)
            AND NOT EXISTS (SELECT 1 FROM customers WHERE phone_normalized = ?)
            AND ` + ownAttempt,
        phoneRaw, phone, now, oldCustomerId, phone, oldCustomerId, id, phone, attempt],
      );
      // changes() accounts for an in-place profile update in the preceding statement.
      writes.push([`UPDATE appointments SET appointment_date = coalesce(?, appointment_date),
          appointment_time = coalesce(?, appointment_time), source = coalesce(?, source),
          deposit_vnd = coalesce(?, deposit_vnd), customer_name = coalesce(?, customer_name),
          customer_name_search = coalesce(?, customer_name_search), updated_at = ?, revision = revision + 1,
          customer_id = coalesce((SELECT id FROM customers WHERE phone_normalized = ?),
            (SELECT id FROM customers WHERE id = ?), customer_id)
        WHERE id = ? AND ` + ownAttempt + ` AND (
          appointment_date IS NOT coalesce(?, appointment_date) OR appointment_time IS NOT coalesce(?, appointment_time)
          OR source IS NOT coalesce(?, source) OR deposit_vnd IS NOT coalesce(?, deposit_vnd)
          OR customer_name IS NOT coalesce(?, customer_name)
          OR (? AND (changes() > 0 OR (SELECT phone_normalized FROM customers WHERE id = customer_id) IS NOT ?))
        )`, ...appointmentValues(input), fullName, nameSearch, now, phone, newCustomerId, id, attempt,
      ...appointmentValues(input), fullName, Number(phoneRaw !== undefined), phone]);
      return writes;
    }, (attempt) => {
      const writes: Query[] = [];
      if (fullName !== null) writes.push(
        // A shared phone can represent multiple people, each with their own booking name.
        [`UPDATE customers SET full_name = ?, name_search = ?, updated_at = ?
          WHERE id = (SELECT customer_id FROM appointments WHERE id = ?)
            AND NOT EXISTS (SELECT 1 FROM appointments WHERE customer_id = customers.id AND id <> ?)
            AND (full_name IS NOT ? OR name_search IS NOT ?)
            AND ` + ownAttempt,
        fullName, nameSearch, now, id, id, fullName, nameSearch, attempt],
      );
      if (oldCustomerId !== null) writes.push(
        [`DELETE FROM customers WHERE id = ? AND NOT EXISTS (SELECT 1 FROM appointments WHERE customer_id = ?)
        AND ` + ownAttempt, oldCustomerId, oldCustomerId, attempt],
      );
      return writes;
    });
    if (result) return this.appointmentResult(result);
    const row = await this.repository.getAppointment(id);
    if (!row) missing();
    changed(row.billId ?? undefined);
  }

  async createBill(input: NewBill, actorRole: 'admin' | 'staff' = 'admin') {
    const id = crypto.randomUUID();
    const uploadKeys = JSON.stringify(input.uploadKeys);
    const isStaff = actorRole === 'staff';
    const result = await this.execute('bill.create', 'bill', input.appointmentId, id, input, [
      `EXISTS (SELECT 1 FROM appointments WHERE id = ? AND status = 'active' AND deposit_vnd <= ?)
       AND EXISTS (SELECT 1 FROM users WHERE id = ? AND is_active = 1 AND is_service_account = 0)
       AND (? = 0 OR ? = ?)
       AND NOT EXISTS (SELECT 1 FROM bills WHERE appointment_id = ? AND status IN ('pending', 'approved'))
       AND NOT EXISTS (SELECT 1 FROM bill_images WHERE upload_key IN (SELECT value FROM json_each(?)))`,
      input.appointmentId, input.totalAmountVnd, input.staffId, Number(isStaff), input.staffId, this.actor, input.appointmentId, uploadKeys,
    ], (attempt) => [
      [`INSERT INTO bills (id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method, created_by, deposit_vnd)
        SELECT ?, id, ?, ?, ?, ?, ?, deposit_vnd FROM appointments WHERE id = ? AND ` + ownAttempt,
      id, input.staffId, input.businessDate, input.totalAmountVnd, input.paymentMethod, this.actor, input.appointmentId, attempt],
    ], (attempt) => [
      [`INSERT INTO bill_images (id, bill_id, upload_key, sort_order, uploaded_by)
        SELECT lower(hex(randomblob(16))), ?, value, key, ? FROM json_each(?) WHERE ` + ownAttempt,
      id, this.actor, uploadKeys, attempt],
    ], isStaff);
    if (result) return this.billResult(result, 201, isStaff);

    const appointment = await this.repository.getAppointment(input.appointmentId);
    if (!appointment) missing();
    if (appointment.billId) {
      throw new ApiProblem(409, 'BILL_EXISTS', 'Lịch đã có bill.', { billId: appointment.billId });
    }
    if (appointment.status !== 'active') changed();
    if (appointment.depositVnd > input.totalAmountVnd) {
      throw new ApiProblem(422, 'VALIDATION', 'Tiền cọc vượt tổng bill mẫu. Cần đối soát.', {
        fields: { totalAmountVnd: 'Tiền cọc vượt tổng bill mẫu.' },
      });
    }
    if (!(await this.query(['SELECT id FROM users WHERE id = ? AND is_active = 1 AND is_service_account = 0', input.staffId]).first())) invalid('staffId');
    if (isStaff && input.staffId !== this.actor) {
      throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    }
    if (await this.query([`SELECT id FROM bill_images WHERE upload_key IN (SELECT value FROM json_each(?)) LIMIT 1`,
      uploadKeys]).first()) reused();
    changed();
  }

  async addBillImage(id: string, uploadKey: string, actorRole: 'admin' | 'staff') {
    const isStaff = actorRole === 'staff';
    const result = await this.execute('bill.image.add', 'bill', id, id, { uploadKey }, [
      `EXISTS (SELECT 1 FROM bills b JOIN users u ON u.id = ?
        WHERE b.id = ? AND b.status = 'pending' AND (u.role = 'admin' OR b.staff_id = u.id))
       AND (SELECT count(*) FROM bill_images WHERE bill_id = ?) < ?
       AND NOT EXISTS (SELECT 1 FROM bill_images WHERE upload_key = ?)`,
      this.actor, id, id, MAX_BILL_IMAGES, uploadKey,
    ], (attempt) => [
      [`INSERT INTO bill_images (id, bill_id, upload_key, sort_order, uploaded_by)
        SELECT ?, ?, ?, coalesce((SELECT max(sort_order) + 1 FROM bill_images WHERE bill_id = ?), 0), ?
        WHERE ` + ownAttempt, crypto.randomUUID(), id, uploadKey, id, this.actor, attempt],
    ], undefined, true);
    if (result) return this.billResult(result, 201, isStaff);

    const bill = await this.repository.getBill(id, isStaff ? { staffId: this.actor, maskPhones: true } : undefined);
    if (!bill && isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    if (!bill) missing();
    if (bill.status !== 'pending') changed();
    if (bill.images.length >= MAX_BILL_IMAGES) {
      throw new ApiProblem(409, 'BILL_IMAGE_LIMIT', `Mỗi bill có tối đa ${MAX_BILL_IMAGES} ảnh.`);
    }
    if (await this.query(['SELECT id FROM bill_images WHERE upload_key = ?', uploadKey]).first()) reused();
    changed();
  }

  async changeBill(id: string, reason?: string) {
    const cancelling = reason !== undefined;
    const now = this.clock.toISOString();
    const result = await this.execute(cancelling ? 'bill.cancel' : 'bill.approve', 'bill', id, id,
      cancelling ? { reason } : {}, cancelling ? [
        "EXISTS (SELECT 1 FROM bills WHERE id = ? AND status IN ('pending', 'approved'))", id,
      ] : [
        `EXISTS (SELECT 1 FROM bills WHERE id = ? AND status = 'pending')
         AND NOT EXISTS (SELECT 1 FROM bill_images WHERE bill_id = ? AND state <> 'ready')`, id, id,
      ], (attempt) => [
        cancelling
          ? [`UPDATE bills SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?,
               cancel_reason = ?, updated_at = ? WHERE id = ? AND ` + ownAttempt, now, this.actor, reason, now, id, attempt]
          : [`UPDATE bills SET status = 'approved', approved_at = ?, approved_by = ?,
               updated_at = ? WHERE id = ? AND ` + ownAttempt, now, this.actor, now, id, attempt],
      ]);
    if (result) return this.billResult(result);
    const bill = await this.repository.getBill(id);
    if (!bill) missing();
    if (!cancelling && bill.status === 'pending' && bill.images.some((image) => image.state !== 'ready')) {
      throw new ApiProblem(409, 'BILL_IMAGES_NOT_READY', 'Bill còn ảnh chưa tải xong.');
    }
    changed();
  }

  async createUser(
    input: {
      fullName: string;
      email: string | null;
      phoneRaw: string | null;
      phoneNormalized: string | null;
      role: User['role'];
    },
    day: string,
    initialCredential?: { username: string; passwordHash: string },
  ) {
    const id = crypto.randomUUID();
    const { fullName, email, phoneRaw, phoneNormalized, role } = input;
    const username = initialCredential?.username ?? null;
    const payload = { fullName, email, phoneRaw, role, ...(username !== null && { username }) };
    const result = await this.execute('user.create', 'user', '', id, payload,
      [
        `(? IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE email_normalized = ?))
         AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE phone_normalized = ?))
         AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM admin_credentials WHERE username = ?))`,
        email, email, phoneNormalized, phoneNormalized, username, username,
      ],
      (attempt) => [[
        `INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role)
         SELECT ?, ?, ?, ?, ?, ? WHERE ` + ownAttempt,
        id, fullName, email, phoneRaw, phoneNormalized, role, attempt,
      ]],
      initialCredential ? (attempt) => [[
        `INSERT INTO admin_credentials (user_id, username, password_hash)
         SELECT ?, ?, ? WHERE ` + ownAttempt + ` AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
        id, initialCredential.username, initialCredential.passwordHash, attempt, id,
      ]] : undefined,
    );
    if (!result) {
      if (email !== null && await this.query(['SELECT id FROM users WHERE email_normalized = ?', email]).first()) {
        throw new ApiProblem(409, 'EMAIL_EXISTS', 'Email đã được cấp tài khoản.');
      }
      if (phoneNormalized !== null && await this.query(['SELECT id FROM users WHERE phone_normalized = ?', phoneNormalized]).first()) {
        throw new ApiProblem(409, 'PHONE_EXISTS', 'Số điện thoại đã được cấp tài khoản.');
      }
      if (username !== null && await this.query(['SELECT user_id FROM admin_credentials WHERE username = ?', username]).first()) {
        throw new ApiProblem(409, 'USERNAME_EXISTS', 'Tên đăng nhập đã được dùng cho tài khoản khác.', {
          fields: { username: 'Tên đăng nhập đã được dùng cho tài khoản khác.' },
        });
      }
      changed();
    }
    return Response.json({ data: await this.repository.getUser(result.id, day) },
      { status: result.replayed ? 200 : 201 });
  }

  async resetStaffPassword(id: string, passwordHash: string, day: string, requestedUsername?: string) {
    const now = this.clock.toISOString();
    const desired = requestedUsername ?? null;
    const payload = desired !== null ? { reset: true, username: desired } : { reset: true };
    const result = await this.execute(
      'user.password.reset',
      'user',
      id,
      id,
      payload,
      [
        `EXISTS (
          SELECT 1 FROM users u
          LEFT JOIN admin_credentials c ON c.user_id = u.id
          WHERE u.id = ? AND u.role = 'staff' AND u.is_service_account = 0
            AND coalesce(c.username, ?) IS NOT NULL
            AND (
              c.user_id IS NOT NULL
              OR NOT EXISTS (
                SELECT 1 FROM admin_credentials other
                WHERE other.username = ? AND other.user_id <> u.id
              )
            )
        )`,
        id, desired, desired,
      ],
      (attempt) => [[
        `INSERT INTO admin_credentials (user_id, username, password_hash, password_changed_at)
         SELECT u.id, coalesce(existing.username, ?), ?, ?
         FROM users u
         LEFT JOIN admin_credentials existing ON existing.user_id = u.id
         WHERE u.id = ? AND u.role = 'staff' AND u.is_service_account = 0 AND ${ownAttempt}
         ON CONFLICT(user_id) DO UPDATE SET
           password_hash = excluded.password_hash,
           password_changed_at = excluded.password_changed_at`,
        desired, passwordHash, now, id, attempt,
      ]],
    );
    if (!result) {
      const user = await this.query([
        `SELECT u.role, u.is_service_account AS isService, c.username AS username
         FROM users u LEFT JOIN admin_credentials c ON c.user_id = u.id WHERE u.id = ?`,
        id,
      ]).first<{ role: User['role']; isService: number; username: string | null }>();
      if (!user) missing();
      if (user.role !== 'staff' || user.isService === 1) {
        throw new ApiProblem(422, 'VALIDATION', 'Chỉ đặt lại mật khẩu cho tài khoản nhân viên.');
      }
      if (!user.username && !desired) {
        throw new ApiProblem(422, 'VALIDATION', 'Nhập tên đăng nhập cho nhân viên chưa có tài khoản đăng nhập.', {
          fields: { username: 'Nhập tên đăng nhập cho nhân viên chưa có tài khoản đăng nhập.' },
        });
      }
      if (!user.username && desired && await this.query([
        'SELECT user_id FROM admin_credentials WHERE username = ? AND user_id <> ?',
        desired, id,
      ]).first()) {
        throw new ApiProblem(409, 'USERNAME_EXISTS', 'Tên đăng nhập đã được dùng cho tài khoản khác.', {
          fields: { username: 'Tên đăng nhập đã được dùng cho tài khoản khác.' },
        });
      }
      changed();
    }
    return Response.json({ data: await this.repository.getUser(result.id, day) });
  }

  async changeUser(id: string, input: Partial<Pick<User, 'role' | 'isActive'>>, day: string) {
    const role = input.role ?? null;
    const active = input.isActive === undefined ? null : Number(input.isActive);
    const result = await this.execute('user.update', 'user', id, id, input,
      [
        `EXISTS (SELECT 1 FROM users WHERE id = ? AND ${preservesAdmin}
          AND (? IS NOT 'admin' OR is_service_account = 1 OR email_normalized IS NOT NULL))`,
        id, role, active, role,
      ],
      (attempt) => [[`UPDATE users SET role = coalesce(?, role), is_active = coalesce(?, is_active), updated_at = ?
        WHERE id = ? AND ${ownAttempt} AND (role IS NOT coalesce(?, role) OR is_active IS NOT coalesce(?, is_active))`,
      role, active, this.clock.toISOString(), id, attempt, role, active]],
    );
    const user = await this.repository.getUser(id, day);
    if (!user) missing();
    if (!result) {
      if (role === 'admin' && user.email === null) {
        throw new ApiProblem(422, 'VALIDATION', 'Cần email hợp lệ cho tài khoản quản trị.', {
          fields: { email: 'Cần email hợp lệ cho tài khoản quản trị.' },
        });
      }
      if (user.role === 'admin' && user.isActive && (role === 'staff' || active === 0)) {
        throw new ApiProblem(409, 'LAST_ADMIN', 'Cần giữ ít nhất một Quản trị đang hoạt động.');
      }
      changed();
    }
    return Response.json({ data: user });
  }

  async createCommission(staffId: string, rateBp: number, effectiveFrom: string, day: string) {
    const id = crypto.randomUUID();
    const result = await this.execute('user.commission.create', 'commission', staffId, id, { rateBp, effectiveFrom }, [
      `? >= ? AND EXISTS (SELECT 1 FROM users WHERE id = ? AND is_active = 1)
        AND NOT EXISTS (SELECT 1 FROM commission_history WHERE user_id = ? AND effective_from = ?)`,
      effectiveFrom, day, staffId, staffId, effectiveFrom,
    ], (attempt) => [[`INSERT INTO commission_history (id, user_id, rate_bp, effective_from, changed_by)
      SELECT ?, ?, ?, ?, ? WHERE ` + ownAttempt, id, staffId, rateBp, effectiveFrom, this.actor, attempt]]);
    if (!result) {
      if (effectiveFrom < day) invalid('effectiveFrom');
      if (!(await this.repository.getUser(staffId, day))) missing();
      throw new ApiProblem(409, 'COMMISSION_CONFLICT', 'Không thể thêm mốc cho ngày này hoặc tài khoản đang khóa.');
    }
    return Response.json({ data: { id: result.id, staffId, rateBp, effectiveFrom } },
      { status: result.replayed ? 200 : 201 });
  }

  async changeStore(input: { name?: string; address?: string; openTime?: string; closeTime?: string }) {
    const values = [input.name ?? null, input.address ?? null, input.openTime ?? null, input.closeTime ?? null] as const;
    const result = await this.execute('store.update', 'store', 'store', 'store', input,
      [`EXISTS (SELECT 1 FROM stores WHERE id = 'store' AND coalesce(?, open_time) < coalesce(?, close_time))`,
      values[2], values[3]],
      (attempt) => [[`UPDATE stores SET name = coalesce(?, name), address = coalesce(?, address),
        open_time = coalesce(?, open_time), close_time = coalesce(?, close_time), updated_at = ?
        WHERE id = 'store' AND ${ownAttempt} AND (name IS NOT coalesce(?, name) OR address IS NOT coalesce(?, address)
          OR open_time IS NOT coalesce(?, open_time) OR close_time IS NOT coalesce(?, close_time))`,
      ...values, this.clock.toISOString(), attempt, ...values]],
    );
    const store = await this.repository.getStore();
    if (!store) missing();
    if (!result) invalid('closeTime');
    return Response.json({ data: store });
  }

  private async appointmentResult(result: { id: string; replayed: boolean }, status = 200, isStaff = false) {
    return Response.json(
      { data: await this.repository.getAppointment(result.id, isStaff ? { maskPhones: true } : undefined) },
      { status: result.replayed ? 200 : status },
    );
  }

  private async billResult(result: { id: string; replayed: boolean }, status = 200, isStaff = false) {
    return Response.json(
      { data: await this.repository.getBill(result.id, isStaff ? { staffId: this.actor, maskPhones: true } : undefined) },
      { status: result.replayed ? 200 : status },
    );
  }
}

function appointmentValues(input: AppointmentChanges): Value[] {
  return [input.appointmentDate ?? null, input.appointmentTime ?? null, input.source ?? null, input.depositVnd ?? null];
}

export async function rateLimitWrite(db: AdminDatabase, actor: string, now: Date) {
  const minute = Math.floor(now.getTime() / 60_000);
  const allowed = await db.prepare(`
    INSERT INTO admin_write_windows (actor_id, minute, requests) VALUES (?, ?, 1)
    ON CONFLICT(actor_id) DO UPDATE SET minute = max(excluded.minute, minute),
      requests = CASE WHEN excluded.minute > minute THEN 1 ELSE requests + 1 END
    WHERE excluded.minute > minute OR requests < 120
    RETURNING requests
  `).bind(actor, minute).first();
  if (!allowed) {
    const delay = 60 - Math.floor(now.getTime() / 1000) % 60;
    throw new ApiProblem(429, 'RATE_LIMITED', 'Có quá nhiều yêu cầu ghi.', undefined, { 'Retry-After': String(delay) });
  }
}
