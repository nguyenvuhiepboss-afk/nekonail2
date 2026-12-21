export type Source = 'ads' | 'organic' | 'walk_in';
export type Payment = 'bank_transfer' | 'cash';
export type Role = 'admin' | 'staff';
export type BillStatus = 'pending' | 'approved' | 'cancelled';

export interface Customer {
  id: string;
  fullName: string;
  phoneRaw: string;
  phoneNormalized: string;
}

export interface AppointmentDraft {
  fullName: string;
  phoneRaw: string;
  appointmentDate: string;
  appointmentTime: string;
  source: Source;
  depositVnd: number;
}

export interface Appointment {
  id: string;
  customerId: string | null;
  appointmentDate: string;
  appointmentTime: string;
  source: Source;
  depositVnd: number;
  status: 'active' | 'cancelled';
}

interface DemoAppointment extends Appointment {
  customerId: string;
  bookingName?: string;
}

export interface BillDraft {
  appointmentId: string;
  staffId: string;
  businessDate: string;
  totalAmountVnd: number;
  paymentMethod: Payment;
  uploadKeys: string[];
}

export interface BillImage {
  id: string;
  billId: string;
  uploadKey: string;
  sortOrder: number;
  state: 'ready' | 'uploading' | 'failed';
}

export interface Bill extends Omit<BillDraft, 'uploadKeys'> {
  id: string;
  billCode: string;
  status: BillStatus;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  images: BillImage[];
}

export interface User {
  id: string;
  fullName: string;
  email: string | null;
  phoneRaw?: string | null;
  role: Role;
  isActive: boolean;
}

export interface Commission {
  id: string;
  staffId: string;
  rateBp: number;
  effectiveFrom: string;
}

export type CustomerSummary = Pick<Customer, 'id' | 'fullName' | 'phoneRaw'>;

type BookingCustomer = Omit<CustomerSummary, 'id'> & { id: string | null };

export interface AppointmentRow extends Appointment {
  revision?: number;
  customer: BookingCustomer;
  billId: string | null;
  staffId: string | null;
  staffName: string | null;
}

export interface BillRow extends Bill {
  customer: BookingCustomer;
  staffName: string | null;
}

export const sources: Record<Source, string> = {
  ads: 'Quảng cáo',
  organic: 'Tự nhiên',
  walk_in: 'Vãng lai',
};
export const payments: Record<Payment, string> = {
  bank_transfer: 'Chuyển khoản',
  cash: 'Tiền mặt',
};
export const roles: Record<Role, string> = {
  admin: 'Quản trị',
  staff: 'Nhân viên',
};
export const billStatuses: Record<BillStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  cancelled: 'Bill đã hủy',
};
export const timeZone = 'Asia/Ho_Chi_Minh';
export const store = {
  id: 'store-demo',
  name: 'Neko Nail',
  openTime: '09:00',
  closeTime: '20:30',
  address: '11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội',
  timezone: timeZone,
};

export const money = (value: number) =>
  new Intl.NumberFormat('vi-VN').format(value) + 'đ';
export const compactMoney = (value: number) =>
  value >= 1_000_000
    ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(
        value / 1_000_000,
      ) + ' tr'
    : money(value);
export const displayDate = (day: string) => day.split('-').reverse().join('/');
export const localDay = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now);
export const localTime = (now = new Date()) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
export const billDate = (bill: Bill) =>
  `${displayDate(bill.businessDate)}, ${localTime(new Date(bill.createdAt))}`;

export function addDays(day: string, count: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export type Period = 'day' | 'week' | 'month' | 'all';
export function dateRange(period: Period, value: string) {
  if (period === 'all' || !value) return null;
  if (period === 'month') {
    if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)) return null;
    const start = `${value}-01`;
    const end = new Date(`${start}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return [start, end.toISOString().slice(0, 10)] as const;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== value
  )
    return null;
  if (period === 'day') return [value, value] as const;
  const start = addDays(value, -((day.getUTCDay() + 6) % 7));
  return [start, addDays(start, 6)] as const;
}

export function inRange(date: string, range: ReturnType<typeof dateRange>) {
  return !range || (date >= range[0] && date <= range[1]);
}

export const normalizePhone = (phone: string) =>
  phone.replace(/\s/g, '').replace(/^\+84/, '0');
export const isMaskedPhone = (phone: string) => /[xX*•…]/.test(phone);
export const matchesCustomer = (
  customer: Pick<Customer, 'fullName' | 'phoneRaw'>,
  term: string,
  options?: { allowPhone?: boolean },
) => {
  const trimmed = term.trim();
  if (!trimmed) return true;
  const allowPhone = options?.allowPhone ?? true;
  if (!allowPhone) {
    const stripped = trimmed.replace(/[ \t\u00a0().-]+/g, '');
    if ((stripped.match(/\d/g)?.length ?? 0) >= 2) return false;
    return customer.fullName
      .toLocaleLowerCase('vi')
      .includes(trimmed.toLocaleLowerCase('vi'));
  }
  return (
    customer.fullName
      .toLocaleLowerCase('vi')
      .includes(trimmed.toLocaleLowerCase('vi')) ||
    normalizePhone(customer.phoneRaw).includes(normalizePhone(trimmed))
  );
};

export const appointmentOrder = (a: Appointment, b: Appointment) =>
  a.appointmentDate.localeCompare(b.appointmentDate) ||
  a.appointmentTime.localeCompare(b.appointmentTime) ||
  a.id.localeCompare(b.id);
export const billOrder = (a: Bill, b: Bill) =>
  b.businessDate.localeCompare(a.businessDate) ||
  b.createdAt.localeCompare(a.createdAt) ||
  b.id.localeCompare(a.id);

export function demoData(now: Date) {
  const today = localDay(now);
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const customers: Customer[] = [
    {
      id: 'c1',
      fullName: 'Mẫu',
      phoneRaw: '0100 000 001',
      phoneNormalized: '0100000001',
    },
    {
      id: 'c2',
      fullName: 'Mẫu',
      phoneRaw: '0100 000 002',
      phoneNormalized: '0100000002',
    },
    {
      id: 'c3',
      fullName: 'Khách Mẫu An',
      phoneRaw: '0100 000 003',
      phoneNormalized: '0100000003',
    },
    {
      id: 'c4',
      fullName: 'Khách Mẫu Vy',
      phoneRaw: '0100 000 004',
      phoneNormalized: '0100000004',
    },
  ];
  const users: User[] = [
    {
      id: 'admin-demo',
      fullName: 'Quản lý cửa hàng',
      email: 'admin@example.test',
      role: 'admin',
      isActive: true,
    },
    {
      id: 'u1',
      fullName: 'Linh',
      email: 'linh@example.test',
      role: 'staff',
      isActive: true,
    },
    {
      id: 'u2',
      fullName: 'Mai',
      email: 'mai@example.test',
      role: 'staff',
      isActive: true,
    },
  ];
  const appointments: DemoAppointment[] = [
    {
      id: 'a1',
      customerId: 'c1',
      appointmentDate: today,
      appointmentTime: '09:00',
      source: 'organic',
      depositVnd: 100_000,
      status: 'active',
    },
    {
      id: 'a2',
      customerId: 'c1',
      appointmentDate: today,
      appointmentTime: '10:30',
      source: 'ads',
      depositVnd: 0,
      status: 'active',
    },
    {
      id: 'a3',
      customerId: 'c2',
      appointmentDate: today,
      appointmentTime: '13:00',
      source: 'walk_in',
      depositVnd: 0,
      status: 'active',
    },
    {
      id: 'a4',
      customerId: 'c2',
      appointmentDate: today,
      appointmentTime: '15:00',
      source: 'organic',
      depositVnd: 0,
      status: 'cancelled',
    },
    {
      id: 'a5',
      customerId: 'c3',
      appointmentDate: yesterday,
      appointmentTime: '14:00',
      source: 'ads',
      depositVnd: 0,
      status: 'active',
    },
    {
      id: 'a6',
      customerId: 'c4',
      appointmentDate: tomorrow,
      appointmentTime: '11:15',
      source: 'organic',
      depositVnd: 0,
      status: 'active',
    },
  ];
  const images: BillImage[] = [
    {
      id: 'i1',
      billId: 'b2',
      uploadKey: 'demo-1',
      sortOrder: 0,
      state: 'ready',
    },
    {
      id: 'i2',
      billId: 'b2',
      uploadKey: 'demo-2',
      sortOrder: 1,
      state: 'ready',
    },
  ];
  const bills: Bill[] = [
    {
      id: 'b1',
      billCode: '#NK-0001',
      appointmentId: 'a1',
      staffId: 'u1',
      businessDate: today,
      totalAmountVnd: 500_000,
      paymentMethod: 'bank_transfer',
      status: 'approved',
      createdAt: `${today}T02:15:00Z`,
      approvedAt: `${today}T02:20:00Z`,
      approvedBy: 'admin-demo',
      images: [],
    },
    {
      id: 'b2',
      billCode: '#NK-0002',
      appointmentId: 'a2',
      staffId: 'u2',
      businessDate: today,
      totalAmountVnd: 300_000,
      paymentMethod: 'cash',
      status: 'pending',
      createdAt: `${today}T03:45:00Z`,
      approvedAt: null,
      approvedBy: null,
      images,
    },
    {
      id: 'b3',
      billCode: '#NK-0003',
      appointmentId: 'a3',
      staffId: 'u1',
      businessDate: today,
      totalAmountVnd: 200_000,
      paymentMethod: 'cash',
      status: 'cancelled',
      createdAt: `${today}T06:15:00Z`,
      approvedAt: null,
      approvedBy: null,
      images: [],
    },
    {
      id: 'b4',
      billCode: '#NK-0004',
      appointmentId: 'a5',
      staffId: 'u1',
      businessDate: yesterday,
      totalAmountVnd: 450_000,
      paymentMethod: 'bank_transfer',
      status: 'pending',
      createdAt: `${yesterday}T07:15:00Z`,
      approvedAt: null,
      approvedBy: null,
      images: [],
    },
  ];
  const commissions: Commission[] = [
    {
      id: 'rate-demo-1',
      staffId: 'u1',
      rateBp: 1500,
      effectiveFrom: yesterday,
    },
    {
      id: 'rate-demo-2',
      staffId: 'u2',
      rateBp: 1250,
      effectiveFrom: yesterday,
    },
  ];
  return { customers, users, appointments, bills, commissions };
}

export function commissionAt(
  commissions: Commission[],
  staffId: string,
  day: string,
) {
  return (
    commissions
      .filter((rate) => rate.staffId === staffId && rate.effectiveFrom <= day)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]
      ?.rateBp ?? 0
  );
}
