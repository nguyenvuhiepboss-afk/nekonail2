type SqlValue = string | number | null;

interface D1Result<T> {
  results: T[];
}

export interface D1Statement {
  bind(...values: SqlValue[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<D1Result<T>>;
}

export interface AdminDatabase {
  prepare(sql: string): D1Statement;
  batch<T>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  role: 'admin' | 'staff';
  isActive: boolean;
}

type UserRow = Omit<User, 'isActive'> & { isActive: number };
type SettingsUserRow = UserRow & { commissionRateBp: number; commissionEffectiveFrom: string | null };
const settingsUserSelect = `
  SELECT u.id, u.full_name AS fullName, u.email_normalized AS email, u.role, u.is_active AS isActive,
    coalesce(h.rate_bp, 0) AS commissionRateBp, h.effective_from AS commissionEffectiveFrom
  FROM users u LEFT JOIN commission_history h ON h.id = (
    SELECT id FROM commission_history WHERE user_id = u.id AND effective_from <= ?
    ORDER BY effective_from DESC LIMIT 1
  )
`;
const settingsUser = (row: SettingsUserRow) => ({ ...row, isActive: row.isActive === 1 });

interface CustomerSummary {
  id: string;
  fullName: string;
  phoneRaw: string;
}

export interface Customer extends CustomerSummary {
  phoneNormalized: string;
}

interface CustomerColumns {
  customerId: string;
  customerName: string;
  customerPhone: string;
}

interface AppointmentFields {
  id: string;
  appointmentDate: string;
  appointmentTime: string;
  revision: number;
  source: 'ads' | 'organic' | 'walk_in';
  depositVnd: number;
  status: 'active' | 'cancelled';
  billId: string | null;
  staffId: string | null;
  staffName: string | null;
}

type AppointmentRow = AppointmentFields & CustomerColumns;
export type Appointment = AppointmentFields & { customerId: string; customer: CustomerSummary };

export interface BillImage {
  id: string;
  billId: string;
  uploadKey: string;
  sortOrder: number;
  state: 'uploading' | 'ready' | 'failed';
}

interface BillFields {
  id: string;
  billCode: string;
  appointmentId: string;
  staffId: string;
  staffName: string;
  businessDate: string;
  totalAmountVnd: number;
  paymentMethod: 'bank_transfer' | 'cash';
  status: 'pending' | 'approved' | 'cancelled';
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
}

type BillRow = BillFields & CustomerColumns & { images: string };
export type Bill = BillFields & { customer: CustomerSummary; images: BillImage[] };

interface ImageStorageRecord extends BillImage {
  driveFileId: string | null;
  mimeType: 'image/jpeg' | 'image/webp' | null;
  sizeBytes: number | null;
  driveFolderId?: string | null;
  previewObjectId?: string | null;
  digest?: string | null;
  requestKey?: string | null;
  billStatus?: BillFields['status'];
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface PageFilter {
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string | null;
}

export interface BillFilter extends PageFilter {
  status?: 'all' | 'pending' | 'approved';
  staffId?: string;
}

interface RevenueRow {
  approvedCount: number;
  revenueVnd: string;
  cashVnd: string;
  bankTransferVnd: string;
}

const appointmentSelect = `
  SELECT a.id, a.appointment_date AS appointmentDate, a.appointment_time AS appointmentTime,
    a.revision, a.source, a.deposit_vnd AS depositVnd, a.status, b.id AS billId, b.staff_id AS staffId,
    u.full_name AS staffName, c.id AS customerId, c.full_name AS customerName, c.phone_raw AS customerPhone
  FROM appointments a
  JOIN customers c ON c.id = a.customer_id
  LEFT JOIN bills b ON b.appointment_id = a.id AND b.status IN ('pending', 'approved')
  LEFT JOIN users u ON u.id = b.staff_id
`;

const billSelect = `
  SELECT b.id, b.bill_code AS billCode, b.appointment_id AS appointmentId, b.staff_id AS staffId,
    u.full_name AS staffName, b.business_date AS businessDate, b.total_amount_vnd AS totalAmountVnd,
    b.payment_method AS paymentMethod, b.status, b.created_at AS createdAt, b.approved_at AS approvedAt,
    b.approved_by AS approvedBy, c.id AS customerId, c.full_name AS customerName,
    c.phone_raw AS customerPhone,
    (
      SELECT json_group_array(json_object(
        'id', id, 'billId', bill_id, 'uploadKey', upload_key, 'sortOrder', sort_order, 'state', state
      ))
      FROM (SELECT * FROM bill_images WHERE bill_id = b.id ORDER BY sort_order)
    ) AS images
  FROM bills b
  JOIN appointments a ON a.id = b.appointment_id
  JOIN customers c ON c.id = a.customer_id
  JOIN users u ON u.id = b.staff_id
`;

function billConditions(filter: BillFilter) {
  const conditions = ["b.status IN ('pending', 'approved')"];
  const values: SqlValue[] = [];
  dateRange('b.business_date', filter, conditions, values);
  if (filter.status !== undefined && filter.status !== 'all') {
    conditions.push('b.status = ?');
    values.push(filter.status);
  }
  if (filter.staffId !== undefined) {
    conditions.push('b.staff_id = ?');
    values.push(filter.staffId);
  }
  return { conditions, values };
}

export function normalizePhone(value: string): string | null {
  const digits = value.replace(/\s/g, '').replace(/^\+84/, '0');
  return /^0[0-9]{9,10}$/.test(digits) ? digits : null;
}

export function normalizeName(value: string): string {
  return value.trim().normalize('NFKC').toLocaleLowerCase('vi');
}

function withCustomer<T extends CustomerColumns>(row: T) {
  const { customerId, customerName, customerPhone, ...fields } = row;
  return { ...fields, customer: { id: customerId, fullName: customerName, phoneRaw: customerPhone } };
}

function appointmentFromRow(row: AppointmentRow): Appointment {
  return { ...withCustomer(row), customerId: row.customerId };
}

function billFromRow(row: BillRow): Bill {
  const { images, ...fields } = withCustomer(row);
  return { ...fields, images: JSON.parse(images) as BillImage[] };
}

function dateRange(
  column: 'a.appointment_date' | 'b.business_date',
  { from, to }: PageFilter,
  conditions: string[],
  values: SqlValue[],
) {
  if (from !== undefined) {
    conditions.push(`${column} >= ?`);
    values.push(from);
  }
  if (to !== undefined) {
    conditions.push(`${column} <= ?`);
    values.push(to);
  }
}

export function readCursor(cursor: string): [string, string, string] {
  const value: unknown = JSON.parse(cursor);
  if (!Array.isArray(value) || value.length !== 3 || !value.every((part) => typeof part === 'string' && part.length > 0)) {
    throw new RangeError('Invalid cursor');
  }
  return [value[0], value[1], value[2]];
}

function pageLimit(limit = 50): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Limit must be between 1 and 100');
  }
  return limit;
}

export function shapePage<T, R>(rows: T[], limit: number, cursorOf: (row: T) => string[], map: (row: T) => R): Page<R> {
  const pageRows = rows.slice(0, limit);
  return {
    items: pageRows.map(map),
    nextCursor: rows.length > limit ? JSON.stringify(cursorOf(pageRows[limit - 1])) : null,
  };
}

export function integerTotal(value: string): number {
  const total = Number(value);
  if (!Number.isSafeInteger(total)) throw new RangeError('Total exceeds the safe integer range');
  return total;
}

// Server-side only. The API must verify the session and authorize admin-only calls.
export class AdminRepository {
  private readonly db: AdminDatabase;

  constructor(db: AdminDatabase) {
    this.db = db;
  }

  async findActiveUserByIdentity(issuer: string, subject: string): Promise<User | null> {
    const row = await this.db.prepare(`
      SELECT id, full_name AS fullName, email_normalized AS email, role, is_active AS isActive
      FROM users
      WHERE identity_issuer = ? AND identity_sub = ? AND is_active = 1
    `).bind(issuer, subject).first<UserRow>();
    return row && { ...row, isActive: row.isActive === 1 };
  }

  async linkInvitedAdmin(issuer: string, subject: string, email: string): Promise<void> {
    await this.db.prepare(`
      UPDATE users
      SET identity_issuer = ?, identity_sub = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE email_normalized = ? AND role = 'admin' AND is_active = 1
        AND identity_issuer IS NULL AND identity_sub IS NULL
        AND NOT EXISTS (SELECT 1 FROM users WHERE identity_issuer = ? AND identity_sub = ?)
      RETURNING id
    `).bind(issuer, subject, email, issuer, subject).first<{ id: string }>();
  }

  async getStore() {
    return this.db.prepare(`
      SELECT id, name, address, open_time AS openTime, close_time AS closeTime, timezone
      FROM stores WHERE id = 'store'
    `).first();
  }

  async getUser(id: string, day: string) {
    const row = await this.db.prepare(settingsUserSelect + ' WHERE u.id = ?').bind(day, id).first<SettingsUserRow>();
    return row && settingsUser(row);
  }

  async listUsers(day: string, limit: number, afterId: string | null) {
    const { results } = await this.db.prepare(settingsUserSelect + `
      WHERE (? IS NULL OR u.id < ?) ORDER BY u.id DESC LIMIT ?
    `).bind(day, afterId, afterId, limit + 1).all<SettingsUserRow>();
    return shapePage(results, limit, (row) => ['users', 'id', row.id], settingsUser);
  }

  async findCustomerByPhone(rawPhone: string): Promise<Customer | null> {
    const phone = normalizePhone(rawPhone);
    if (phone === null) return null;
    return this.db.prepare(`
      SELECT id, full_name AS fullName, phone_raw AS phoneRaw, phone_normalized AS phoneNormalized
      FROM customers WHERE phone_normalized = ?
    `).bind(phone).first<Customer>();
  }

  async getAppointment(id: string): Promise<Appointment | null> {
    const row = await this.db.prepare(appointmentSelect + ' WHERE a.id = ?').bind(id).first<AppointmentRow>();
    return row && appointmentFromRow(row);
  }

  async listActiveWorkers() {
    const { results } = await this.db.prepare(
      'SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name, id',
    ).all<{ id: string; fullName: string }>();
    return results;
  }

  async getToday(date: string, time: string) {
    type Metrics = { revenueVnd: string; approvedCount: number; activeCount: number;
      upcomingCount: number; pendingCount: number };
    const result = await this.db.batch<Metrics | AppointmentRow | BillRow>([
      this.db.prepare(`
        SELECT count(*) AS approvedCount, CAST(coalesce(sum(total_amount_vnd), 0) AS TEXT) AS revenueVnd,
          (SELECT count(*) FROM appointments WHERE status = 'active' AND appointment_date = ?) AS activeCount,
          (SELECT count(*) FROM appointments
            WHERE status = 'active' AND appointment_date = ? AND appointment_time >= ?) AS upcomingCount,
          (SELECT count(*) FROM bills WHERE status = 'pending') AS pendingCount
        FROM bills WHERE status = 'approved' AND business_date = ?
      `).bind(date, date, time, date),
      this.db.prepare(`
        ${appointmentSelect}
        WHERE a.status = 'active' AND a.appointment_date = ? AND a.appointment_time >= ?
        ORDER BY a.appointment_time, a.id LIMIT 10
      `).bind(date, time),
      this.db.prepare(`
        ${billSelect}
        WHERE b.status = 'pending' ORDER BY b.business_date DESC, b.created_at DESC, b.id DESC LIMIT 50
      `),
    ]) as [D1Result<Metrics>, D1Result<AppointmentRow>, D1Result<BillRow>];
    const [{ results: [metrics] }, { results: upcoming }, { results: pending }] = result;
    return {
      ...metrics, date, revenueVnd: integerTotal(metrics.revenueVnd),
      upcomingAppointments: upcoming.map(appointmentFromRow), pendingBills: pending.map(billFromRow),
    };
  }

  async listAppointments(filter: PageFilter & { q?: string } = {}): Promise<Page<Appointment>> {
    const limit = pageLimit(filter.limit);
    const conditions = ["a.status = 'active'"];
    const values: SqlValue[] = [];
    dateRange('a.appointment_date', filter, conditions, values);
    const name = normalizeName(filter.q ?? '');
    if (name) {
      const phone = name.replace(/\s/g, '').replace(/^\+84/, '0');
      conditions.push('(instr(c.name_search, ?) > 0 OR instr(c.phone_normalized, ?) > 0)');
      values.push(name, phone);
    }
    if (filter.cursor != null) {
      conditions.push('(a.appointment_date, a.appointment_time, a.id) < (?, ?, ?)');
      values.push(...readCursor(filter.cursor));
    }
    const { results } = await this.db.prepare(`
      ${appointmentSelect}
      WHERE ${conditions.join(' AND ')}
      ORDER BY a.appointment_date DESC, a.appointment_time DESC, a.id DESC LIMIT ?
    `).bind(...values, limit + 1).all<AppointmentRow>();
    return shapePage(results, limit, (row) => [row.appointmentDate, row.appointmentTime, row.id], appointmentFromRow);
  }

  async getBill(id: string): Promise<Bill | null> {
    const row = await this.db.prepare(`${billSelect} WHERE b.id = ?`).bind(id).first<BillRow>();
    return row && billFromRow(row);
  }

  async listBills(filter: BillFilter = {}): Promise<Page<Bill> & { count: number; totalVnd: number }> {
    const limit = pageLimit(filter.limit);
    const { conditions, values } = billConditions(filter);
    const where = conditions.join(' AND ');
    const totals = this.db.prepare(`
      SELECT count(*) AS count, CAST(coalesce(sum(b.total_amount_vnd), 0) AS TEXT) AS totalVnd
      FROM bills b WHERE ${where}
    `).bind(...values);

    if (filter.cursor != null) {
      conditions.push('(b.business_date, b.created_at, b.id) < (?, ?, ?)');
      values.push(...readCursor(filter.cursor));
    }
    const items = this.db.prepare(`
      ${billSelect}
      WHERE ${conditions.join(' AND ')}
      ORDER BY b.business_date DESC, b.created_at DESC, b.id DESC LIMIT ?
    `).bind(...values, limit + 1);

    // Read totals and page from the same D1 batch so concurrent writes cannot split their snapshots.
    type TotalRow = { count: number; totalVnd: string };
    const result = await this.db.batch<BillRow | TotalRow>([items, totals]);
    const [{ results: rows }, { results: [total] }] = result as [D1Result<BillRow>, D1Result<TotalRow>];
    return {
      ...shapePage(rows, limit, (row) => [row.businessDate, row.createdAt, row.id], billFromRow),
      count: total.count,
      totalVnd: integerTotal(total.totalVnd),
    };
  }

  async exportBills(filter: BillFilter, maxRows: number) {
    const { conditions, values } = billConditions(filter);
    return (await this.db.prepare(`
      SELECT b.bill_code AS billCode, b.business_date AS businessDate, c.full_name AS customerName,
        c.phone_raw AS customerPhone, u.full_name AS staffName, b.status, b.payment_method AS paymentMethod,
        b.total_amount_vnd AS totalAmountVnd
      FROM bills b JOIN appointments a ON a.id = b.appointment_id
      JOIN customers c ON c.id = a.customer_id JOIN users u ON u.id = b.staff_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY b.business_date DESC, b.created_at DESC, b.id DESC LIMIT ?
    `).bind(...values, maxRows + 1).all<Pick<BillRow,
      'billCode' | 'businessDate' | 'customerName' | 'customerPhone' |
      'staffName' | 'status' | 'paymentMethod' | 'totalAmountVnd'>>()).results;
  }

  async getRevenue(from: string, to: string, staffId?: string) {
    const row = await this.db.prepare(`
      SELECT count(*) AS approvedCount,
        CAST(coalesce(sum(total_amount_vnd), 0) AS TEXT) AS revenueVnd,
        CAST(coalesce(sum(total_amount_vnd) FILTER (WHERE payment_method = 'cash'), 0) AS TEXT) AS cashVnd,
        CAST(coalesce(sum(total_amount_vnd) FILTER (WHERE payment_method = 'bank_transfer'), 0) AS TEXT) AS bankTransferVnd
      FROM bills WHERE status = 'approved' AND business_date BETWEEN ? AND ?
        AND (? IS NULL OR staff_id = ?)
    `).bind(from, to, staffId ?? null, staffId ?? null).first<RevenueRow>();
    if (row === null) throw new Error('D1 revenue query returned no aggregate');
    return {
      approvedCount: row.approvedCount,
      revenueVnd: integerTotal(row.revenueVnd),
      cashVnd: integerTotal(row.cashVnd),
      bankTransferVnd: integerTotal(row.bankTransferVnd),
    };
  }

  async listCustomers(q: string, limit: number, afterId: string | null) {
    type SummaryRow = Customer & {
      latestSource: Appointment['source'] | null;
      latestAppointmentStatus: Appointment['status'] | null;
      visitCount: number;
      totalVnd: string;
      lastVisitDate: string | null;
      latestStaffName: string | null;
    };
    const name = normalizeName(q);
    const phone = name.replace(/\s/g, '').replace(/^\+84/, '0');
    const { results } = await this.db.prepare(`
      WITH page AS (
        SELECT * FROM customers WHERE (? IS NULL OR id < ?)
          AND (instr(name_search, ?) > 0 OR (? <> '' AND instr(phone_normalized, ?) > 0))
        ORDER BY id DESC LIMIT ?
      )
      SELECT c.id, c.full_name AS fullName, c.phone_raw AS phoneRaw, c.phone_normalized AS phoneNormalized,
        latest.source AS latestSource, latest.status AS latestAppointmentStatus,
        (SELECT count(*) FROM bills b JOIN appointments a ON a.id = b.appointment_id
          WHERE a.customer_id = c.id AND b.status = 'approved') AS visitCount,
        (SELECT CAST(coalesce(sum(b.total_amount_vnd), 0) AS TEXT)
          FROM bills b JOIN appointments a ON a.id = b.appointment_id
          WHERE a.customer_id = c.id AND b.status = 'approved') AS totalVnd,
        (SELECT max(b.business_date) FROM bills b JOIN appointments a ON a.id = b.appointment_id
          WHERE a.customer_id = c.id AND b.status = 'approved') AS lastVisitDate,
        (SELECT u.full_name FROM bills b JOIN appointments a ON a.id = b.appointment_id
          JOIN users u ON u.id = b.staff_id
          WHERE a.customer_id = c.id AND b.status IN ('pending','approved')
          ORDER BY b.business_date DESC, b.created_at DESC, b.id DESC LIMIT 1) AS latestStaffName
      FROM page c
      LEFT JOIN appointments latest ON latest.id = (
        SELECT id FROM appointments WHERE customer_id = c.id
        ORDER BY appointment_date DESC, appointment_time DESC, id DESC LIMIT 1
      )
      ORDER BY c.id DESC
    `).bind(afterId, afterId, name, phone, phone, limit + 1).all<SummaryRow>();
    return shapePage(results, limit, (row) => ['customers', 'id', row.id],
      (row) => ({ ...row, totalVnd: integerTotal(row.totalVnd) }));
  }

  async getCustomerHistory(
    id: string, limit: number, cursor: { appointments: string[]; bills: string[]; cancellations: string[] },
  ) {
    type Counts = { appointments: number; bills: number; cancellations: number };
    type CancelledAppointment = AppointmentRow & { cancelledAt: string };
    type CancelledBill = BillRow & { cancelledAt: string; reason: string };
    const statements = [
      this.db.prepare(`
        SELECT id, full_name AS fullName, phone_raw AS phoneRaw, phone_normalized AS phoneNormalized
        FROM customers WHERE id = ?
      `).bind(id),
      this.db.prepare(`
        SELECT
          (SELECT count(*) FROM appointments WHERE customer_id = ? AND status = 'active') AS appointments,
          count(*) FILTER (WHERE b.status IN ('pending','approved')) AS bills,
          count(*) FILTER (WHERE b.status = 'cancelled')
            + (SELECT count(*) FROM appointments WHERE customer_id = ? AND status = 'cancelled') AS cancellations
        FROM bills b JOIN appointments a ON a.id = b.appointment_id WHERE a.customer_id = ?
      `).bind(id, id, id),
      this.db.prepare(`
        ${appointmentSelect} WHERE a.customer_id = ? AND a.status = 'active'
          AND (a.appointment_date, a.appointment_time, a.id) < (?, ?, ?)
        ORDER BY a.appointment_date DESC, a.appointment_time DESC, a.id DESC LIMIT ?
      `).bind(id, ...cursor.appointments, limit + 1),
      this.db.prepare(`
        ${billSelect} WHERE a.customer_id = ? AND b.status IN ('pending','approved')
          AND (b.business_date, b.created_at, b.id) < (?, ?, ?)
        ORDER BY b.business_date DESC, b.created_at DESC, b.id DESC LIMIT ?
      `).bind(id, ...cursor.bills, limit + 1),
      this.db.prepare(`
        SELECT records.*, a.cancelled_at AS cancelledAt
        FROM (${appointmentSelect} WHERE a.customer_id = ? AND a.status = 'cancelled'
          AND (a.cancelled_at, 'appointment', a.id) < (?, ?, ?)
          ORDER BY a.cancelled_at DESC, a.id DESC LIMIT ?) records
        JOIN appointments a ON a.id = records.id
        ORDER BY a.cancelled_at DESC, a.id DESC
      `).bind(id, ...cursor.cancellations, limit + 1),
      this.db.prepare(`
        SELECT records.*, b.cancelled_at AS cancelledAt, b.cancel_reason AS reason
        FROM (${billSelect} WHERE a.customer_id = ? AND b.status = 'cancelled'
          AND (b.cancelled_at, 'bill', b.id) < (?, ?, ?)
          ORDER BY b.cancelled_at DESC, b.id DESC LIMIT ?) records
        JOIN bills b ON b.id = records.id
        ORDER BY b.cancelled_at DESC, b.id DESC
      `).bind(id, ...cursor.cancellations, limit + 1),
    ];
    const [customers, totals, active, effective, cancelledAppointments, cancelledBills] =
      await this.db.batch(statements) as [
        D1Result<Customer>, D1Result<Counts>, D1Result<AppointmentRow>, D1Result<BillRow>,
        D1Result<CancelledAppointment>, D1Result<CancelledBill>,
      ];
    const [customer] = customers.results;
    if (!customer) return null;
    const appointments = shapePage(active.results, limit, (a) => [a.appointmentDate, a.appointmentTime, a.id], appointmentFromRow);
    const bills = shapePage(effective.results, limit, (b) => [b.businessDate, b.createdAt, b.id], billFromRow);
    const cancelled = [
      ...cancelledAppointments.results.map(({ cancelledAt, ...row }) =>
        ({ id: row.id, kind: 'appointment' as const, appointment: appointmentFromRow(row), cancelledAt })),
      ...cancelledBills.results.map(({ cancelledAt, reason, ...row }) =>
        ({ id: row.id, kind: 'bill' as const, bill: billFromRow(row), cancelledAt, reason })),
    ];
    const key = (row: typeof cancelled[number]) => [row.cancelledAt, row.kind, row.id];
    cancelled.sort((a, b) => {
      const left = key(a).join(' ');
      const right = key(b).join(' ');
      return left === right ? 0 : left > right ? -1 : 1;
    });
    const cancellations = shapePage(cancelled, limit, key, (row) => row);
    return {
      customer, appointments: appointments.items, bills: bills.items, cancellations: cancellations.items,
      counts: totals.results[0],
      nextCursors: { appointments: appointments.nextCursor, bills: bills.nextCursor, cancellations: cancellations.nextCursor },
    };
  }

  async findBillImage(billId: string, imageId: string, verifiedViewerId: string, includeStorage = false): Promise<ImageStorageRecord | null> {
    return this.db.prepare(`
      SELECT i.id, i.bill_id AS billId, i.upload_key AS uploadKey, i.sort_order AS sortOrder,
        i.state, i.drive_file_id AS driveFileId, i.mime_type AS mimeType, i.size_bytes AS sizeBytes
        ${includeStorage ? ', i.preview_object_id AS previewObjectId, i.drive_folder_id AS driveFolderId, i.upload_digest AS digest, i.upload_request_key AS requestKey, b.status AS billStatus' : ''}
      FROM bill_images i
      JOIN bills b ON b.id = i.bill_id
      JOIN users viewer ON viewer.id = ? AND viewer.is_active = 1 AND viewer.role = 'admin'
      WHERE i.bill_id = ? AND i.id = ?
    `).bind(verifiedViewerId, billId, imageId).first<ImageStorageRecord>();
  }
}
