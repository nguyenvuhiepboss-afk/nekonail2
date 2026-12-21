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
import { ApiError, type AccountDraft } from './adminApi';

type AppointmentChange = Pick<
  Appointment,
  'appointmentDate' | 'appointmentTime' | 'depositVnd'
>;

const demoImages: Record<string, string> = { i1: imageOne, i2: imageTwo };
const imageUrl = (id: string): string | undefined => demoImages[id];
const normalizeName = (name: string) =>
  name.trim().normalize('NFKC').toLocaleLowerCase('vi');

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
      const { id, fullName, phoneRaw } = customerById.get(
        appointment.customerId,
      )!;
      const { bookingName = fullName, ...fields } = appointment;
      const customerId =
        normalizeName(bookingName) === normalizeName(fullName) ? id : null;
      return {
        ...fields,
        customerId,
        customer: { id: customerId, fullName: bookingName, phoneRaw },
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

  function addAppointment({ fullName, phoneRaw, ...fields }: AppointmentDraft) {
    const phoneNormalized = normalizePhone(phoneRaw);
    const newCustomer: Customer = {
      id: crypto.randomUUID(),
      fullName,
      phoneRaw,
      phoneNormalized,
    };
    const id = crypto.randomUUID();
    setData((current) => {
      const existing = current.customers.find(
        (customer) => customer.phoneNormalized === phoneNormalized,
      );
      return {
        ...current,
        customers: existing
          ? current.customers
          : [...current.customers, newCustomer],
        appointments: [
          ...current.appointments,
          {
            ...fields,
            id,
            customerId: (existing ?? newCustomer).id,
            bookingName: fullName,
            status: 'active',
          },
        ],
      };
    });
  }

  function changeAppointment(
    id: string,
    change: AppointmentChange | { status: 'cancelled' },
  ) {
    setData((current) => {
      if (
        current.bills.some(
          (bill) => bill.appointmentId === id && bill.status !== 'cancelled',
        )
      )
        return current;
      return {
        ...current,
        appointments: current.appointments.map((appointment) =>
          appointment.id === id && appointment.status === 'active'
            ? { ...appointment, ...change }
            : appointment,
        ),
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

  function addUser(draft: AccountDraft) {
    const email = draft.email?.trim().toLowerCase() || null;
    const phoneRaw = draft.phoneRaw?.trim() || undefined;
    const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
    if (email && data.users.some((user) => user.email === email))
      throw new ApiError(409, undefined, { code: 'EMAIL_EXISTS', message: 'Email này đã có tài khoản mẫu.' });
    if (phone && data.users.some((user) => user.phoneRaw && normalizePhone(user.phoneRaw) === phone))
      throw new ApiError(409, undefined, { code: 'PHONE_EXISTS', message: 'Số điện thoại này đã có tài khoản mẫu.' });
    const user: User = {
      id: crypto.randomUUID(),
      fullName: draft.fullName.trim(),
      email,
      ...(phoneRaw && { phoneRaw }),
      role: draft.role,
      isActive: true,
    };
    setData((current) => ({ ...current, users: [...current.users, user] }));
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
    approveBill,
    addUser,
    changeCommission,
  };
}

export type Demo = ReturnType<typeof useDemo>;
