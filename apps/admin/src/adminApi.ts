import type {
  AppointmentDraft,
  AppointmentRow,
  BillDraft,
  BillImage,
  BillRow,
  Commission,
  CustomerSummary,
  Role,
  Source,
  store,
  User,
} from './model';
import type { AuditCategory, AuditHistoryEntry } from '../shared/audit-history';

export interface WorkspaceData {
  appointments: AppointmentRow[];
  bills: BillRow[];
  customers: CustomerSummary[];
  today?: TodaySummary;
}

export type TodaySummary = {
  date: string;
  revenueVnd: number;
  approvedCount: number;
  activeCount: number;
  upcomingCount: number;
  pendingCount: number;
  pendingBills: BillRow[];
  upcomingAppointments: AppointmentRow[];
};
export type StaffMember = Pick<User, 'id' | 'fullName'>;

type ApiPage<T> = { items: T[]; nextCursor: string | null };
const workspacePageLimit = '100';
type Admin = User & { role: 'admin'; isActive: true };
type ErrorDetails = {
  code?: string;
  message?: string;
  fields?: Record<string, string>;
  customerId?: string;
  billId?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly requestId?: string;
  readonly code?: string;
  readonly fields?: ErrorDetails['fields'];
  readonly customerId?: string;
  readonly billId?: string;

  constructor(status: number, requestId?: string, details?: ErrorDetails) {
    super(details?.message || `Admin API request failed (${status})`);
    this.status = status;
    this.requestId = requestId;
    this.code = details?.code;
    this.fields = details?.fields;
    this.customerId = details?.customerId;
    this.billId = details?.billId;
  }
}

type Write = { method: 'POST' | 'PATCH' | 'PUT'; key?: string; body: object };

async function read<T>(
  path: string,
  signal: AbortSignal,
  write?: Write,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const body = write?.body;
  if (write) {
    if (write.key) headers['Idempotency-Key'] = write.key;
    headers['Content-Type'] =
      body instanceof Blob ? body.type : 'application/json';
  }
  const response = await fetch(`/api/${path}`, {
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'manual',
    headers,
    method: write?.method,
    body: body instanceof Blob ? body : JSON.stringify(body),
  });
  if (response.type === 'opaqueredirect') throw new ApiError(401);
  const requestId = response.headers.get('X-Request-ID') ?? '';
  const reference = /^[0-9a-f-]{36}$/i.test(requestId) ? requestId : undefined;
  const json = response.headers
    .get('Content-Type')
    ?.toLowerCase()
    .includes('application/json');
  const payload = json ? await response.json().catch(() => null) : null;
  if (!response.ok)
    throw new ApiError(response.status, reference, payload?.error);
  if (!payload || typeof payload !== 'object' || payload.data == null) {
    throw new ApiError(502, reference);
  }
  return payload.data as T;
}

export async function revokeAdminSession() {
  const response = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const result = await response.json();
  if (result?.data?.authenticated !== false) throw new ApiError(502);
}

export async function changeAdminPassword(currentPassword: string, newPassword: string, signal: AbortSignal) {
  const result = await read<{ authenticated: false }>(
    'auth/password', AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    { method: 'POST', body: { currentPassword, newPassword } },
  );
  if (result.authenticated !== false) throw new ApiError(502);
}

export async function getAdmin(signal: AbortSignal): Promise<Admin> {
  const admin = await read<Admin>('me', signal);
  if (admin.role !== 'admin' || admin.isActive !== true)
    throw new ApiError(403);
  if (
    !admin.id ||
    typeof admin.fullName !== 'string' ||
    typeof admin.email !== 'string'
  ) {
    throw new ApiError(502);
  }
  return admin;
}

export async function getSessionUser(signal: AbortSignal): Promise<User> {
  const user = await read<User>('me', signal);
  if (user.isActive !== true || (user.role !== 'admin' && user.role !== 'staff'))
    throw new ApiError(403);
  if (
    !user.id ||
    typeof user.fullName !== 'string' ||
    (user.role === 'admin' && typeof user.email !== 'string') ||
    (user.email !== null && typeof user.email !== 'string')
  ) {
    throw new ApiError(502);
  }
  return user;
}

async function readPages<T extends { id: string }>(
  path: string,
  signal: AbortSignal,
  filters?: URLSearchParams,
  firstPage?: ApiPage<T>,
): Promise<T[]> {
  const records = new Map<string, T>();
  const cursors = new Set<string>();
  const params = new URLSearchParams(filters);
  params.set('limit', workspacePageLimit);
  for (;;) {
    const { items, nextCursor } = firstPage ?? await read<ApiPage<T>>(
      `${path}?${params}`,
      signal,
    );
    firstPage = undefined;
    if (!Array.isArray(items)) throw new ApiError(502);
    for (const item of items) records.set(item.id, item);
    if (nextCursor === null) return [...records.values()];
    if (
      typeof nextCursor !== 'string' ||
      !nextCursor ||
      cursors.has(nextCursor)
    ) {
      throw new ApiError(502);
    }
    cursors.add(nextCursor);
    params.set('cursor', nextCursor);
  }
}

export async function getFirstAppointmentPage(signal: AbortSignal) {
  const page = await read<ApiPage<AppointmentRow>>(
    `appointments?limit=${workspacePageLimit}`,
    signal,
  );
  if (!Array.isArray(page.items)) throw new ApiError(502);
  return page;
}

export async function getWorkspace(
  signal: AbortSignal,
  phase2 = false,
  firstAppointments?: ApiPage<AppointmentRow>,
): Promise<WorkspaceData> {
  const [appointments, bills, today] = await Promise.all([
    readPages<AppointmentRow>(
      'appointments',
      signal,
      undefined,
      firstAppointments,
    ),
    readPages<BillRow>('bills', signal),
    phase2 ? read<TodaySummary>('today', signal) : undefined,
  ]);
  appointments.reverse();
  const customers = new Map<string, CustomerSummary>();
  for (const { customer } of bills) customers.set(customer.id, customer);
  for (const { customer } of appointments) customers.set(customer.id, customer);

  return { appointments, bills, today, customers: [...customers.values()] };
}

export function getBill(id: string, signal: AbortSignal) {
  return read<BillRow>(billPath(id), signal);
}

export function getBills(
  filters: {
    from?: string;
    to?: string;
    status?: 'all' | 'pending' | 'approved' | 'cancelled';
    staffId?: string;
  },
  signal: AbortSignal,
) {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters.staffId) params.set('staffId', filters.staffId);
  return readPages<BillRow>('bills', signal, params);
}

const appointmentPath = (id: string) =>
  `appointments/${encodeURIComponent(id)}`;
const billPath = (id: string) => `bills/${encodeURIComponent(id)}`;
const imagePath = (billId: string, imageId: string) =>
  `${billPath(billId)}/images/${encodeURIComponent(imageId)}`;
export const billImageUrl = (billId: string, imageId: string, variant?: 'thumbnail') =>
  `/api/${imagePath(billId, imageId)}${variant ? '?variant=thumbnail' : ''}`;

export async function getStaff(signal: AbortSignal) {
  const { items } = await read<{ items: StaffMember[] }>('staff', signal);
  if (!Array.isArray(items)) throw new ApiError(502);
  return items;
}

export type AppointmentChange = Partial<
  Pick<
    AppointmentDraft,
    'appointmentDate' | 'appointmentTime' | 'depositVnd' | 'source' | 'fullName' | 'phoneRaw'
  >
>;

export const saveAppointment = (
  body: AppointmentDraft & { customerId?: string },
  key: string,
  signal: AbortSignal,
) =>
  read<AppointmentRow>('appointments', signal, { method: 'POST', key, body });

export const updateAppointment = (
  id: string,
  body: AppointmentChange & { revision: number | undefined },
  key: string,
  signal: AbortSignal,
) =>
  read<AppointmentRow>(appointmentPath(id), signal, {
    method: 'PATCH',
    key,
    body,
  });

export const cancelAppointment = (
  id: string,
  body: { revision: number | undefined },
  key: string,
  signal: AbortSignal,
) =>
  read<AppointmentRow>(`${appointmentPath(id)}/cancel`, signal, {
    method: 'POST',
    key,
    body,
  });

export const saveBill = (body: BillDraft, key: string, signal: AbortSignal) =>
  read<BillRow>('bills', signal, { method: 'POST', key, body });

export const reserveBillImage = (
  id: string, body: { uploadKey: string }, key: string, signal: AbortSignal,
) => read<BillRow>(`${billPath(id)}/images`, signal, { method: 'POST', key, body });

export const approveBill = (id: string, key: string, signal: AbortSignal) =>
  read<BillRow>(`${billPath(id)}/approve`, signal, {
    method: 'POST',
    key,
    body: {},
  });

export const cancelBill = (
  id: string,
  reason: string,
  key: string,
  signal: AbortSignal,
) =>
  read<BillRow>(`${billPath(id)}/cancel`, signal, {
    method: 'POST',
    key,
    body: reason.trim() ? { reason: reason.trim() } : {},
  });

export const uploadBillImage = (
  billId: string,
  imageId: string,
  body: Blob,
  key: string,
  signal: AbortSignal,
) =>
  read<BillImage>(imagePath(billId, imageId), signal, {
    method: 'PUT',
    key,
    body,
  });

export const uploadBillThumbnail = (billId: string, imageId: string, body: Blob, key: string, signal: AbortSignal) =>
  read<{ saved: boolean }>(imagePath(billId, imageId) + '?variant=thumbnail', signal, {
    method: 'PUT',
    key,
    body,
  });

export type CustomerRecord = CustomerSummary & {
  latestSource: Source | null;
  latestAppointmentStatus: AppointmentRow['status'] | null;
  visitCount: number;
  totalVnd: number;
  lastVisitDate: string | null;
  latestStaffName: string | null;
};

export type CustomerHistoryData = {
  customer: CustomerSummary;
  appointments: AppointmentRow[];
  bills: BillRow[];
  cancellations: Cancellation[];
};
type Cancellation =
  | { kind: 'appointment'; appointment: AppointmentRow }
  | { kind: 'bill'; bill: BillRow };
type HistorySection = 'appointments' | 'bills' | 'cancellations';
type HistoryPage = CustomerHistoryData & {
  nextCursors: Record<HistorySection, string | null>;
};

export type Revenue = {
  approvedCount: number;
  revenueVnd: number;
  cashVnd: number;
  bankTransferVnd: number;
};

export type PayrollRow = {
  id: string;
  staffId: string;
  staffName: string;
  rateBp: number;
  billCount: number;
  baseVnd: number;
  commissionVnd: number;
  penaltyVnd: number;
  netVnd: number;
};

export type PeriodRange = readonly [from: string, to: string];
export type StoreDetails = typeof store;
export type AccountDraft = {
  fullName: string;
  role: Role;
  username?: string;
  phoneRaw?: string;
  email?: string;
};
export type AccountChange = Partial<{ role: Role; isActive: boolean }>;
export type CommissionDraft = Pick<Commission, 'rateBp' | 'effectiveFrom'>;

export function normalizeAccountDraft(input: AccountDraft): AccountDraft {
  const fullName = input.fullName.trim();
  const username = input.username?.trim().toLowerCase() ?? '';
  const phoneRaw = input.phoneRaw?.trim() ?? '';
  const email = input.email?.trim() ?? '';
  return {
    fullName,
    role: input.role,
    ...(username && { username }),
    ...(phoneRaw && { phoneRaw }),
    ...(email && { email }),
  };
}

const userPath = (id: string) => `users/${encodeURIComponent(id)}`;
const periodParams = ([from, to]: PeriodRange) =>
  new URLSearchParams({ from, to });

export const getCustomers = (query: string, signal: AbortSignal) =>
  readPages<CustomerRecord>(
    'customers',
    signal,
    new URLSearchParams(query ? { q: query } : undefined),
  );

export function getCustomersPage(
  query: string,
  cursor: string | null,
  signal: AbortSignal,
  limit = 10,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (query) params.set('q', query);
  if (cursor) params.set('cursor', cursor);
  return read<ApiPage<CustomerRecord>>(`customers?${params}`, signal);
}

export async function getCustomerHistory(id: string, signal: AbortSignal) {
  const sections = ['appointments', 'bills', 'cancellations'] as const;
  const path = `customers/${encodeURIComponent(id)}`;
  const params = new URLSearchParams({ limit: '100' });
  const first = await read<HistoryPage>(`${path}?${params}`, signal);
  const history: CustomerHistoryData = {
    customer: first.customer,
    appointments: [...first.appointments],
    bills: [...first.bills],
    cancellations: [...first.cancellations],
  };
  const cursors = new Map<HistorySection, Set<string>>(
    sections.map((section) => [section, new Set()]),
  );
  let next = first.nextCursors;
  while (sections.some((section) => next[section] !== null)) {
    const pending = sections.filter((section) => next[section] !== null);
    for (const section of sections) {
      const cursor = next[section];
      const key = `${section}Cursor`;
      if (cursor === null) {
        params.delete(key);
        continue;
      }
      const seen = cursors.get(section)!;
      if (typeof cursor !== 'string' || !cursor || seen.has(cursor))
        throw new ApiError(502);
      seen.add(cursor);
      params.set(key, cursor);
    }
    const page = await read<HistoryPage>(`${path}?${params}`, signal);
    for (const section of pending) {
      if (section === 'appointments') history.appointments.push(...page.appointments);
      if (section === 'bills') history.bills.push(...page.bills);
      if (section === 'cancellations') history.cancellations.push(...page.cancellations);
      next[section] = page.nextCursors[section];
    }
  }
  return history;
}

export const getRevenue = (range: PeriodRange, signal: AbortSignal) =>
  read<Revenue>(`reports/revenue?${periodParams(range)}`, signal);

export const getPayroll = (range: PeriodRange, signal: AbortSignal) =>
  readPages<PayrollRow>('reports/payroll', signal, periodParams(range));

export const getStore = (signal: AbortSignal) =>
  read<StoreDetails>('store', signal);
export function getAuditHistory(category: AuditCategory, cursor: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ category, limit: '20' });
  if (cursor) params.set('cursor', cursor);
  return read<ApiPage<AuditHistoryEntry>>(`audit-history?${params}`, signal);
}

export const getUsers = (signal: AbortSignal) =>
  readPages<User & { commissionRateBp: number; commissionEffectiveFrom: string | null }>(
    'users',
    signal,
  );

export const saveAccount = (body: AccountDraft, key: string, signal: AbortSignal) => {
  const payload = normalizeAccountDraft(body);
  return read<User>('users', signal, { method: 'POST', key, body: payload });
};

export const updateAccount = (
  id: string, body: AccountChange, key: string, signal: AbortSignal,
) => read<User>(userPath(id), signal, { method: 'PATCH', key, body });

export const saveCommission = (
  id: string, body: CommissionDraft, key: string, signal: AbortSignal,
) => read<Commission>(`${userPath(id)}/commissions`, signal, {
  method: 'POST', key, body,
});

export const resetStaffPassword = (
  id: string, key: string, signal: AbortSignal, username?: string,
) => read<User>(`${userPath(id)}/reset-password`, signal, {
  method: 'POST', key, body: username ? { username } : {},
});
