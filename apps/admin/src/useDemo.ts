import imageOne from './demo-assets/bill-1.webp';
import imageTwo from './demo-assets/bill-2.webp';

import { useState } from 'react';
import {
  appointmentOrder,
  billOrder,
  demoData,
  normalizePhone,
  type Appointment,
  type AppointmentDraft,
  type AppointmentRow,
  type BillDraft,
  type BillRow,
  type Bill,
  type BillImage,
  type Customer,
  type User,
} from './model';
import type { AccountDraft, AppointmentChange } from './adminApi';
import { MAX_BILL_IMAGES } from '../shared/bill-images';

const demoImages: Record<string, string> = { i1: imageOne, i2: imageTwo };
const imageUrl = (id: string): string | undefined => demoImages[id];

export function useDemo() {
  const [data, setData] = useState(() => demoData(new Date()));
  const [files, setFiles] = useState<Record<string, File>>({});
  const customerById = new Map(
    data.customers.map((customer) => [customer.id, customer]),
  );
  const userById = new Map(data.users.map((user) => [user.id, user]));
  const liveBillByAppointment = new Map(
    data.bills
      .filter((bill) => bill.status !== 'cancelled')
      .map((bill) => [bill.appointmentId, bill]),
  );

  const appointments: AppointmentRow[] = data.appointments
    .map((appointment) => {
      const bill = liveBillByAppointment.get(appointment.id);
      const { customerName, ...fields } = appointment;
      const { id, phoneRaw } = customerById.get(
        appointment.customerId,
      )!;
      return {
        ...fields,
        customer: { id, fullName: customerName, phoneRaw },
        billId: bill?.id ?? null,
        staffId: bill?.staffId ?? null,
        staffName: bill ? (userById.get(bill.staffId)?.fullName ?? null) : null,
      };
    })
    .sort(appointmentOrder);
  const byAppointment = new Map(
    appointments.map((appointment) => [appointment.id, appointment]),
  );
  const bills: BillRow[] = data.bills
    .map((bill) => ({
      ...bill,
      customer: byAppointment.get(bill.appointmentId)!.customer,
      staffName: userById.get(bill.staffId)?.fullName ?? null,
    }))
    .sort(billOrder);

  function addAppointment(draft: AppointmentDraft) {
    const phoneNormalized = normalizePhone(draft.phoneRaw);
    const appointmentId = crypto.randomUUID();
    const newCustomerId = crypto.randomUUID();
    setData((current) => {
      const existing = phoneNormalized
        ? current.customers.find((customer) => customer.phoneNormalized === phoneNormalized)
        : undefined;
      const customer: Customer = {
        id: existing?.id ?? newCustomerId,
        fullName: draft.fullName,
        phoneRaw: existing?.phoneRaw ?? draft.phoneRaw,
        phoneNormalized,
      };
      const appointment: Appointment & { customerName: string } = {
        id: appointmentId,
        customerId: customer.id,
        customerName: draft.fullName,
        appointmentDate: draft.appointmentDate,
        appointmentTime: draft.appointmentTime,
        source: draft.source,
        depositVnd: draft.depositVnd,
        status: 'active',
      };
      return {
        ...current,
        customers: existing
          ? current.customers.map((row) => row.id === customer.id ? customer : row)
          : [...current.customers, customer],
        appointments: [...current.appointments, appointment],
      };
    });
  }

  function changeAppointment(
    id: string,
    change: AppointmentChange | { status: 'cancelled' },
  ) {
    const newCustomerId = crypto.randomUUID();
    setData((current) => {
      if (
        current.bills.some(
          (bill) => bill.appointmentId === id && bill.status !== 'cancelled',
        )
      )
        return current;
      const appointment = current.appointments.find((row) => row.id === id && row.status === 'active');
      if (!appointment) return current;
      const { fullName, phoneRaw, ...fields } = 'status' in change
        ? { ...change, fullName: undefined, phoneRaw: undefined }
        : change;
      const customerName = fullName ?? appointment.customerName;
      let customerId = appointment.customerId;
      let customers = current.customers;
      const customer = customers.find((row) => row.id === customerId)!;
      if (phoneRaw !== undefined && normalizePhone(phoneRaw) !== customer.phoneNormalized) {
        const phoneNormalized = normalizePhone(phoneRaw);
        const match = phoneNormalized
          ? customers.find((row) => row.phoneNormalized === phoneNormalized)
          : undefined;
        const shared = current.appointments.some((row) => row.id !== id && row.customerId === customerId);
        if (match) {
          if (!shared) customers = customers.filter((row) => row.id !== customerId);
          customerId = match.id;
        } else if (shared) {
          customerId = newCustomerId;
          customers = [...customers, { id: customerId, fullName: customerName, phoneRaw, phoneNormalized }];
        } else {
          customers = customers.map((row) => row.id === customerId ? { ...row, phoneRaw, phoneNormalized } : row);
        }
      }
      if (fullName !== undefined && !current.appointments.some((row) => row.id !== id && row.customerId === customerId)) {
        customers = customers.map((row) => row.id === customerId ? { ...row, fullName } : row);
      }
      return {
        ...current,
        customers,
        appointments: current.appointments.map((row) => row.id === id ? { ...row, ...fields, customerId, customerName } : row),
      };
    });
  }

  function addBill(draft: BillDraft, images: File[]) {
    const { uploadKeys, ...values } = draft;
    const appointment = byAppointment.get(values.appointmentId);
    if (!appointment || appointment.status !== 'active' || appointment.billId)
      return;
    const id = crypto.randomUUID();
    const imageRecords: BillImage[] = images.map((_, index) => ({
      id: crypto.randomUUID(),
      billId: id,
      uploadKey: uploadKeys[index],
      sortOrder: index,
      state: 'ready',
    }));
    const createdAt = new Date().toISOString();
    setData((current) => {
      if (
        current.bills.some(
          (bill) =>
            bill.appointmentId === values.appointmentId &&
            bill.status !== 'cancelled',
        )
      )
        return current;
      const bill: Bill = {
        ...values,
        id,
        depositVnd: appointment.depositVnd,
        billCode: `#NK-${String(current.bills.length + 1).padStart(4, '0')}`,
        status: 'pending',
        createdAt,
        approvedBy: null,
        approvedAt: null,
        images: imageRecords,
      };
      return { ...current, bills: [...current.bills, bill] };
    });
    setFiles((current) => ({
      ...current,
      ...Object.fromEntries(
        imageRecords.map((image, index) => [image.id, images[index]]),
      ),
    }));
    return id;
  }

  function addBillPhoto(billId: string, file: File, uploadKey: string) {
    const bill = data.bills.find((row) => row.id === billId);
    if (!bill || bill.status !== 'pending' || bill.images.length >= MAX_BILL_IMAGES) return;
    const image: BillImage = {
      id: crypto.randomUUID(),
      billId,
      uploadKey,
      sortOrder: (bill.images.at(-1)?.sortOrder ?? -1) + 1,
      state: 'ready',
    };
    setData((current) => ({
      ...current,
      bills: current.bills.map((row) => row.id === billId
        ? { ...row, images: [...row.images, image] }
        : row),
    }));
    setFiles((current) => ({ ...current, [image.id]: file }));
  }

  function approveBill(id: string) {
    const approvedAt = new Date().toISOString();
    setData((current) => ({
      ...current,
      bills: current.bills.map((bill) =>
        bill.id === id &&
        bill.status === 'pending' &&
        bill.images.every((image) => image.state === 'ready')
          ? {
              ...bill,
              status: 'approved',
              approvedAt,
              approvedBy: 'admin-demo',
            }
          : bill,
      ),
    }));
  }

  function cancelBill(id: string, reason = '') {
    const cancelledAt = new Date().toISOString();
    const cancelReason = reason.trim() || 'Không ghi lý do';
    setData((current) => ({
      ...current,
      bills: current.bills.map((bill) =>
        bill.id === id && bill.status !== 'cancelled'
          ? {
              ...bill,
              status: 'cancelled',
              cancelledAt,
              cancelReason,
            }
          : bill,
      ),
    }));
  }

  function addUser(draft: AccountDraft): string | undefined {
    const email = draft.email?.trim().toLowerCase() || null;
    const username = draft.username?.trim().toLowerCase() || null;
    const phoneRaw = draft.phoneRaw?.trim() || undefined;
    const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
    if (email && data.users.some((user) => user.email === email))
      return 'Email này đã có tài khoản mẫu.';
    if (username && data.users.some((user) => user.username === username))
      return 'Tên đăng nhập này đã có tài khoản mẫu.';
    if (phone && data.users.some((user) => user.phoneRaw && normalizePhone(user.phoneRaw) === phone))
      return 'Số điện thoại này đã có tài khoản mẫu.';
    const user: User = {
      id: crypto.randomUUID(),
      fullName: draft.fullName.trim(),
      email,
      ...(username && { username, hasLogin: true }),
      ...(phoneRaw && { phoneRaw }),
      role: draft.role,
      isActive: true,
    };
    setData((current) => ({ ...current, users: [...current.users, user] }));
    return undefined;
  }

  function changeCommission(
    staffId: string,
    rateBp: number,
    effectiveFrom: string,
  ) {
    const id = crypto.randomUUID();
    setData((current) => ({
      ...current,
      commissions: [
        ...current.commissions.filter(
          (rate) =>
            rate.staffId !== staffId || rate.effectiveFrom !== effectiveFrom,
        ),
        { id, staffId, rateBp, effectiveFrom },
      ],
    }));
  }

  return {
    appointments,
    bills,
    users: data.users,
    customers: data.customers,
    commissions: data.commissions,
    files,
    imageUrl,
    addAppointment,
    changeAppointment,
    addBill,
    addBillPhoto,
    approveBill,
    cancelBill,
    addUser,
    changeCommission,
  };
}

export type Demo = ReturnType<typeof useDemo>;
