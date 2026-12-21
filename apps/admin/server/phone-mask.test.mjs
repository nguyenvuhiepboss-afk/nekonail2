import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, setup } from './admin-test-harness.mjs';
import { AdminRepository, normalizePhone } from './d1.ts';
import { AdminMutations } from './mutations.ts';
import { maskCustomerPhone, maskPhonesInText } from './phone-mask.ts';

function createRepositoryPair(sqlite) {
  const prepare = (sql, values = []) => {
    const rows = () => sqlite.prepare(sql).all(...values);
    return {
      bind: (...bound) => prepare(sql, bound),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  const db = {
    prepare,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return {
    db,
    staffRepo: new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' }),
    staffRepoU2: new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u2' }),
    adminRepo: new AdminRepository(db, { viewerRole: 'admin' }),
  };
}

test('maskCustomerPhone masks standard VN phones to 093xxx8907 and fails closed on abnormal inputs', () => {
  const cases = [
    ['0931238907', '093xxx8907'],
    ['093 123 8907', '093xxx8907'],
    ['093-123-8907', '093xxx8907'],
    ['093.123.8907', '093xxx8907'],
    ['(093) 123-8907', '093xxx8907'],
    ['093\u00a0123\u00a08907', '093xxx8907'],
    ['+84931238907', '093xxx8907'],
    ['+84 931 238 907', '093xxx8907'],
    ['(+84) 931 238 907', '093xxx8907'],
    ['+84 000 000 001', '000xxx0001'],
    ['02838234567', '028xxx4567'],
    ['+1 415 555 0199', '141xxx0199'],
    ['096994925', '09xxx25'],
    ['09123456', '09xxx56'],
    ['1234567', '12xxx67'],
    ['123456', 'xxx'],
    ['1234', 'xxx'],
    ['--', 'xxx'],
    ['09312389070941234567', 'xxx'],
    ['0931238907 / 0945678901', 'xxx'],
    ['0931238907\n0945678901', 'xxx'],
    ['0931238907 cũ', 'xxx'],
    ['=0931238907', 'xxx'],
    ['093+841238907', 'xxx'],
    ['093***8907', 'xxx'],
    ['０９３１２３８９０７', 'xxx'],
    ['093xxx8907', '093xxx8907'],
    ['', ''],
    ['   ', ''],
    [null, 'xxx'],
    [undefined, 'xxx'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(maskCustomerPhone(input), expected, String(input));
  }
});

test('maskPhonesInText masks embedded phones without corrupting dates, prices, or bill codes', () => {
  assert.equal(
    maskPhonesInText('Khách đổi từ 093 123 8907 sang +84945678901.'),
    'Khách đổi từ 093xxx8907 sang 094xxx8901.',
  );
  assert.equal(
    maskPhonesInText('Gọi (028) 3823-4567 hoặc (+84) 931 238 907, hẹn 096994925'),
    'Gọi 028xxx4567 hoặc 093xxx8907, hẹn 09xxx25',
  );
  assert.equal(
    maskPhonesInText('Bill #NK-0001 ngày 2026-12-19 giá 500.000đ'),
    'Bill #NK-0001 ngày 2026-12-19 giá 500.000đ',
  );
  assert.equal(
    maskPhonesInText('Dãy lỗi 09312389070941234567 cần kiểm tra'),
    'Dãy lỗi xxx cần kiểm tra',
  );
});

test('AdminRepository masks customer phones across every read/export path for staff and blocks phone-oracle search', async (t) => {
  const { sqlite } = setup(t);
  sqlite.prepare("UPDATE customers SET full_name = ?, name_search = ?, phone_raw = ?, phone_normalized = ? WHERE id = 'c1'")
    .run('Khách An 0931238907', 'khách an 0931238907', '+84 931 238 907', '0931238907');
  sqlite.prepare("UPDATE customers SET full_name = ?, name_search = ?, phone_raw = ?, phone_normalized = ? WHERE id = 'c2'")
    .run('Khách Bình', 'khách bình', '0987654321', '0987654321');
  // Seed a fresh cancelled bill with an embedded phone in cancel_reason (existing cancelled bills are immutable).
  sqlite.prepare(`
    INSERT INTO bills (id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method, status,
      cancelled_at, cancelled_by, cancel_reason, created_by)
    VALUES ('b-cancel-phone', 'a3', 'u1', '2026-12-19', 150000, 'cash', 'cancelled',
      '2026-12-19T12:00:00.000Z', 'u0', 'Khách báo đổi sang 098 765 4321 ngày 2026-12-19', 'u0')
  `).run();
  // Seed an upcoming active appointment for c1 on the test clock's VN date/time (2026-12-20 00:05).
  sqlite.prepare(`
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by)
    VALUES ('a-staff-mask', 'c1', '2026-12-20', '10:30', 'organic', 50000, 'active', 'u0')
  `).run();
  // Seed a legacy-like abnormal short phone value directly by bypassing checks isn't possible on phone_normalized,
  // but phone_raw accepts arbitrary trimmed non-empty strings.
  sqlite.prepare("UPDATE customers SET phone_raw = ? WHERE id = 'c2'").run('0987654321 / 0911112222');

  const { staffRepo, staffRepoU2, adminRepo } = createRepositoryPair(sqlite);
  const newest = ['\uffff', '\uffff', '\uffff'];

  // 1. Appointment detail
  const staffAppt = await staffRepo.getAppointment('a1');
  assert.equal(staffAppt.customer.phoneRaw, '093xxx8907');
  assert.equal(staffAppt.customer.fullName, 'Khách An 093xxx8907');
  assert.equal((await adminRepo.getAppointment('a1')).customer.phoneRaw, '+84 931 238 907');

  // 2. Today overview (upcoming appointments + pending bills)
  const staffToday = await staffRepo.getToday('2026-12-20', '00:05');
  assert.equal(staffToday.upcomingAppointments[0].customer.phoneRaw, '093xxx8907');
  assert.equal(staffToday.upcomingAppointments[0].customer.fullName, 'Khách An 093xxx8907');
  const staffTodayU2 = await staffRepoU2.getToday('2026-12-20', '00:05');
  assert.equal(staffTodayU2.pendingBills.length, 1);
  assert.equal(staffTodayU2.pendingBills[0].customer.phoneRaw, '093xxx8907');
  assert.equal((await adminRepo.getToday('2026-12-20', '00:05')).upcomingAppointments[0].customer.phoneRaw, '+84 931 238 907');

  // 3. Appointment list + anti-oracle search
  const staffAppts = await staffRepo.listAppointments({});
  const c1Appt = staffAppts.items.find((a) => a.customerId === 'c1');
  assert.equal(c1Appt.customer.phoneRaw, '093xxx8907');
  assert.equal((await staffRepo.listAppointments({ q: '1238' })).items.length, 0);
  assert.equal((await staffRepo.listAppointments({ q: '1 2 3 8' })).items.length, 0);
  assert.equal((await staffRepo.listAppointments({ q: '0931238907' })).items.length, 0);
  assert.equal((await staffRepo.listAppointments({ q: '0987654321' })).items.length, 0);
  assert.equal((await staffRepo.listAppointments({ q: 'Khách An' })).items.length >= 1, true);
  assert.equal((await adminRepo.listAppointments({ q: '1238' })).items.length >= 1, true);

  // 4. Bill detail & list
  const staffBill = await staffRepo.getBill('b1');
  assert.equal(staffBill.customer.phoneRaw, '093xxx8907');
  assert.equal(staffBill.customer.fullName, 'Khách An 093xxx8907');
  assert.equal((await adminRepo.getBill('b1')).customer.phoneRaw, '+84 931 238 907');
  const staffBills = await staffRepo.listBills({});
  assert.ok(staffBills.items.every((b) => b.customer.phoneRaw === '093xxx8907' || b.customer.phoneRaw === 'xxx'));

  // 5. Bill export rows
  const staffExport = await staffRepo.exportBills({}, 100);
  const c1Export = staffExport.find((r) => r.billCode === '#NK-0001');
  assert.equal(c1Export.customerPhone, '093xxx8907');
  assert.equal(c1Export.customerName, 'Khách An 093xxx8907');
  assert.equal((await adminRepo.exportBills({}, 100)).find((r) => r.billCode === '#NK-0001').customerPhone, '+84 931 238 907');

  // 6. Customer list + anti-oracle search (defense in depth)
  const staffCustomers = await staffRepo.listCustomers('', 50, null);
  const staffC1 = staffCustomers.items.find((c) => c.id === 'c1');
  const staffC2 = staffCustomers.items.find((c) => c.id === 'c2');
  assert.equal(staffC1.phoneRaw, '093xxx8907');
  assert.equal(staffC1.phoneNormalized, '093xxx8907');
  assert.equal(staffC1.fullName, 'Khách An 093xxx8907');
  assert.equal(staffC2.phoneRaw, 'xxx');
  assert.equal(staffC2.phoneNormalized, '098xxx4321');
  assert.equal((await staffRepo.listCustomers('1238', 50, null)).items.length, 0);
  assert.equal((await staffRepo.listCustomers('1 2 3 8', 50, null)).items.length, 0);
  assert.equal((await staffRepo.listCustomers('0987654321', 50, null)).items.length, 0);
  assert.equal((await adminRepo.listCustomers('1238', 50, null)).items.length, 1);

  // 7. Customer history including cancellations and embedded phone in cancel_reason
  const staffHistory = await staffRepo.getCustomerHistory('c2', 20, {
    appointments: newest, bills: newest, cancellations: newest,
  });
  assert.equal(staffHistory.customer.phoneRaw, 'xxx');
  assert.equal(staffHistory.customer.phoneNormalized, '098xxx4321');
  assert.ok(staffHistory.appointments.every((a) => a.customer.phoneRaw === 'xxx'));
  assert.ok(staffHistory.bills.every((b) => b.customer.phoneRaw === 'xxx'));
  const cancelledBill = staffHistory.cancellations.find((e) => e.id === 'b-cancel-phone');
  assert.equal(cancelledBill.bill.customer.phoneRaw, 'xxx');
  assert.equal(cancelledBill.reason, 'Khách báo đổi sang 098xxx4321 ngày 2026-12-19');
  assert.equal(JSON.stringify(staffHistory).includes('0987654321'), false);
  assert.equal(JSON.stringify(staffHistory).includes('0911112222'), false);
  assert.equal(JSON.stringify(staffHistory).includes('765'), false);

  const adminHistory = await adminRepo.getCustomerHistory('c2', 20, {
    appointments: newest, bills: newest, cancellations: newest,
  });
  assert.equal(adminHistory.cancellations.find((e) => e.id === 'b-cancel-phone').reason,
    'Khách báo đổi sang 098 765 4321 ngày 2026-12-19');
});

test('masked phone values are rejected on write and never overwrite stored customer phone numbers', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.prepare("UPDATE customers SET phone_raw = '093 123 8907', phone_normalized = '0931238907' WHERE id = 'c1'").run();

  for (const [idx, masked] of ['093xxx8907', '093***8907', '093•••8907', 'xxx'].entries()) {
    assert.equal(normalizePhone(masked), null, masked);

    const createRes = await api('/appointments', 'POST', {
      fullName: 'Khách thử che',
      phoneRaw: masked,
      appointmentDate: '2026-12-21',
      appointmentTime: '14:00',
    }, 'create-masked-' + idx);
    assert.equal(createRes.status, 422, masked);
    assert.equal(createRes.error.fields?.phoneRaw, 'Dữ liệu không hợp lệ.', masked);

    const withIdRes = await api('/appointments', 'POST', {
      fullName: 'Khách thử che',
      customerId: 'c1',
      phoneRaw: masked,
      appointmentDate: '2026-12-21',
      appointmentTime: '14:00',
    }, 'create-masked-id-' + idx);
    assert.equal(withIdRes.status, 422, masked);
    assert.equal(withIdRes.error.fields?.phoneRaw, 'Dữ liệu không hợp lệ.', masked);

    const patchRes = await api('/appointments/a3', 'PATCH', {
      appointmentDate: '2026-12-21',
      phoneRaw: masked,
    }, 'patch-masked-' + idx);
    assert.equal(patchRes.status, 422, masked);
    assert.equal(patchRes.error.fields?.body, 'Dữ liệu không hợp lệ.', masked);

    const userRes = await api('/users', 'POST', {
      fullName: 'NV thử che',
      phoneRaw: masked,
      role: 'staff',
    }, 'user-masked-' + idx);
    assert.equal(userRes.status, 422, masked);
    assert.ok(userRes.error.fields?.phoneRaw, masked);
  }

  // Legitimate PATCH on appointment preserves stored phone_raw and phone_normalized unchanged.
  const okPatch = await api('/appointments/a3', 'PATCH', { appointmentTime: '18:30' }, 'patch-ok-keep-phone');
  assert.equal(okPatch.status, 200);
  const c1 = sqlite.prepare("SELECT phone_raw, phone_normalized FROM customers WHERE id = 'c1'").get();
  assert.deepEqual({ ...c1 }, { phone_raw: '093 123 8907', phone_normalized: '0931238907' });

  // Confirming an existing customer with a valid phone also keeps the stored raw phone untouched,
  // and returning the created appointment through a staff-masked repository returns a masked phone.
  const { db, staffRepo } = createRepositoryPair(sqlite);
  const mutations = new AdminMutations(db, staffRepo, 'u0', 'req-mask-check', 'key-mask-check', clock());
  const createdRes = await mutations.createAppointment({
    fullName: 'Tên khác',
    customerId: 'c1',
    phoneRaw: '0931238907',
    appointmentDate: '2026-12-22',
    appointmentTime: '11:00',
    source: 'organic',
    depositVnd: 0,
  });
  assert.equal(createdRes.status, 201);
  const createdPayload = await createdRes.json();
  assert.equal(createdPayload.data.customer.phoneRaw, '093xxx8907');
  assert.deepEqual(
    { ...sqlite.prepare("SELECT phone_raw, phone_normalized FROM customers WHERE id = 'c1'").get() },
    { phone_raw: '093 123 8907', phone_normalized: '0931238907' },
  );
});
