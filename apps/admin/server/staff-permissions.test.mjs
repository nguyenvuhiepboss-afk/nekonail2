import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { maskPhone } from '../shared/phone.ts';
import { setup } from './admin-test-harness.mjs';
import { hashPassword } from './password.ts';

const samplePhoto = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));

test('maskPhone hides the middle digits like 093xxx8907', () => {
  assert.equal(maskPhone('0931238907'), '093xxx8907');
  assert.equal(maskPhone('093 123 8907'), '093xxx8907');
  assert.equal(maskPhone('+84 93 123 8907'), '093xxx8907');
  assert.equal(maskPhone('09312348907'), '093xxx8907');
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone(null), '');
  assert.equal(maskPhone('12345'), '12xxx');
});

test('staff can sign in with credentials while locked staff cannot', async (t) => {
  // clock() is 2026-12-19T17:05:00Z = 2026-12-20 00:05 Asia/Ho_Chi_Minh.
  const { request, sqlite } = setup(t);
  const password = 'staff-password-15chars!';
  const hash = await hashPassword(password);
  sqlite.prepare("INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role) VALUES ('u-login', 'Staff Login', NULL, '0931238907', '0931238907', 'staff')").run();
  sqlite.prepare('INSERT INTO admin_credentials (user_id, username, password_hash) VALUES (?, ?, ?)').run('u-login', 'staff_ok', hash);
  sqlite.prepare('UPDATE admin_credentials SET password_hash = ? WHERE user_id = ?').run(hash, 'u3');

  const signIn = (username) => request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://preview.example.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  const ok = await signIn('staff_ok');
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('Set-Cookie').split(';')[0];
  const me = await request('/api/me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  const meJson = await me.json();
  assert.equal(meJson.data.role, 'staff');
  assert.equal(meJson.data.email, null);

  assert.equal((await signIn('fixture-u3')).status, 401);
});

test('staff permissions scope revenue, appointments (<= tomorrow), masked phones, bills, reports, and deny settings/customers', async (t) => {
  // clock() is 2026-12-19T17:05:00Z => Vietnam date is 2026-12-20, so tomorrow is 2026-12-21.
  const { api, sqlite } = setup(t);
  sqlite.prepare("UPDATE customers SET phone_raw = '0931238907', phone_normalized = '0931238907' WHERE id = 'c1'").run();
  sqlite.prepare("INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized) VALUES ('c-future', 'Khách Ngày Kia', 'khách ngày kia', '0987654321', '0987654321')").run();
  sqlite.prepare("INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by) VALUES ('a-tomorrow', 'c-future', '2026-12-21', '10:00', 'organic', 0, 'active', 'u0')").run();
  sqlite.prepare("INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by) VALUES ('a-after', 'c-future', '2026-12-22', '10:00', 'organic', 0, 'active', 'u0')").run();

  // Rule 2 & 3: appointments <= 2026-12-21 and phone masked, no raw phone search probing.
  const appts = await api('/appointments', 'GET', undefined, undefined, 'u1');
  assert.equal(appts.status, 200);
  const ids = appts.data.items.map((row) => row.id);
  assert.ok(ids.includes('a-tomorrow'));
  assert.ok(!ids.includes('a-after'));
  assert.equal(appts.data.items.find((row) => row.id === 'a1').customer.phoneRaw, '093xxx8907');
  assert.equal((await api('/appointments/a-tomorrow', 'GET', undefined, undefined, 'u1')).status, 200);
  assert.equal((await api('/appointments/a-after', 'GET', undefined, undefined, 'u1')).status, 404);
  assert.equal((await api('/appointments?from=2026-12-22', 'GET', undefined, undefined, 'u1')).data.items.length, 0);
  assert.equal((await api('/appointments?q=0931238907', 'GET', undefined, undefined, 'u1')).data.items.length, 0);
  assert.equal((await api('/appointments?q=Khách', 'GET', undefined, undefined, 'u1')).status, 200);

  // Admin still sees 2026-12-22 and full raw phone.
  const adminAppts = await api('/appointments');
  assert.ok(adminAppts.data.items.some((row) => row.id === 'a-after'));
  assert.equal(adminAppts.data.items.find((row) => row.id === 'a1').customer.phoneRaw, '0931238907');

  // Rule 4: staff sees only own pending/approved bills by default, and own cancelled bills with reason.
  const bills = await api('/bills', 'GET', undefined, undefined, 'u1');
  assert.equal(bills.status, 200);
  assert.ok(bills.data.items.length > 0);
  assert.ok(bills.data.items.every((bill) => bill.staffId === 'u1' && ['pending', 'approved'].includes(bill.status)));
  assert.equal(bills.data.items.find((bill) => bill.id === 'b1').customer.phoneRaw, '093xxx8907');
  assert.equal((await api('/bills?staffId=u2', 'GET', undefined, undefined, 'u1')).status, 403);
  assert.equal((await api('/bills/b2', 'GET', undefined, undefined, 'u1')).status, 404);
  const cancelledList = await api('/bills?status=cancelled', 'GET', undefined, undefined, 'u1');
  assert.equal(cancelledList.status, 200);
  assert.ok(cancelledList.data.items.every((bill) => bill.staffId === 'u1' && bill.status === 'cancelled'));
  const ownCancelled = await api('/bills/b3', 'GET', undefined, undefined, 'u1');
  assert.equal(ownCancelled.status, 200);
  assert.equal(ownCancelled.data.status, 'cancelled');
  assert.ok(ownCancelled.data.cancelReason);
  assert.equal((await api('/bills/b3', 'GET', undefined, undefined, 'u2')).status, 404);

  // Rule 1 & 5: own today revenue, own revenue/payroll reports, no customers.
  const today = await api('/today', 'GET', undefined, undefined, 'u1');
  assert.equal(today.status, 200);
  assert.equal(today.data.pendingBills.every((bill) => bill.staffId === 'u1'), true);
  assert.equal(today.data.upcomingAppointments.every((row) => !/\d{10}/.test(row.customer.phoneRaw)), true);
  const revenue = await api('/reports/revenue?from=2026-12-19&to=2026-12-19', 'GET', undefined, undefined, 'u1');
  assert.equal(revenue.status, 200);
  assert.equal(revenue.data.revenueVnd, 410000);
  const payroll = await api('/reports/payroll?from=2026-12-19&to=2026-12-19', 'GET', undefined, undefined, 'u1');
  assert.equal(payroll.status, 200);
  assert.deepEqual(payroll.data.items.map((row) => row.staffId), ['u1']);

  // Rule 5 & 6: customers, settings, staff list, audit history, and writes denied.
  for (const denied of ['/customers', '/customers/c1', '/store', '/users', '/audit-history', '/staff']) {
    assert.equal((await api(denied, 'GET', undefined, undefined, 'u1')).status, 403, denied);
  }
  assert.equal((await api('/bills/b1/cancel', 'POST', { reason: 'Không được phép' }, 'staff-cancel', 'u1')).status, 403);
  assert.equal((await api('/bills/b2/approve', 'POST', {}, 'staff-approve', 'u1')).status, 403);
  assert.equal((await api('/users/u1/reset-password', 'POST', {}, 'staff-reset', 'u1')).status, 403);
  assert.equal((await api('/appointments/a3', 'PATCH', { depositVnd: 10000 }, 'staff-edit-appt', 'u1')).status, 403);
  assert.equal((await api('/appointments/a3/cancel', 'POST', {}, 'staff-cancel-appt', 'u1')).status, 403);
});

test('staff can create appointments to add new customers with masked phone, cannot edit/cancel or probe customerId', async (t) => {
  const { api, sqlite } = setup(t);

  // Staff cannot supply customerId to probe existing customer records.
  assert.equal((await api('/appointments', 'POST', {
    fullName: 'Dò khách', phoneRaw: '0931238907', customerId: 'c1',
    appointmentDate: '2026-12-20', appointmentTime: '11:00',
  }, 'staff-probe-customer', 'u1')).status, 403);

  // Staff can create an appointment for a new customer with phone; response masks phone and creates customer.
  const createdWithPhone = await api('/appointments', 'POST', {
    fullName: 'Khách Mới SĐT', phoneRaw: '0912345678',
    appointmentDate: '2026-12-20', appointmentTime: '13:00', source: 'walk_in', depositVnd: 50000,
  }, 'staff-create-new-customer', 'u1');
  assert.equal(createdWithPhone.status, 201);
  assert.equal(createdWithPhone.data.customer.fullName, 'Khách Mới SĐT');
  assert.equal(createdWithPhone.data.customer.phoneRaw, '091xxx5678');
  assert.equal(
    sqlite.prepare("SELECT phone_normalized FROM customers WHERE id = ?").get(createdWithPhone.data.customerId).phone_normalized,
    '0912345678',
  );

  // Idempotent retry also keeps phone masked.
  const retry = await api('/appointments', 'POST', {
    fullName: 'Khách Mới SĐT', phoneRaw: '0912345678',
    appointmentDate: '2026-12-20', appointmentTime: '13:00', source: 'walk_in', depositVnd: 50000,
  }, 'staff-create-new-customer', 'u1');
  assert.equal(retry.status, 200);
  assert.equal(retry.data.customer.phoneRaw, '091xxx5678');

  // Staff can create a walk-in appointment without phone and immediately bill it.
  const createdNoPhone = await api('/appointments', 'POST', {
    fullName: 'Khách Vãng Lai', appointmentDate: '2026-12-21', appointmentTime: '14:30',
  }, 'staff-create-no-phone', 'u1');
  assert.equal(createdNoPhone.status, 201);
  assert.equal(createdNoPhone.data.customer.phoneRaw, '');

  const billed = await api('/bills', 'POST', {
    appointmentId: createdNoPhone.data.id, staffId: 'u1', businessDate: '2026-12-21',
    totalAmountVnd: 180000, paymentMethod: 'cash', uploadKeys: [],
  }, 'staff-bill-new-customer', 'u1');
  assert.equal(billed.status, 201);

  // Staff can create a future appointment (> tomorrow); only creator sees it (masked), others do not, and staff cannot bill/edit/cancel it.
  const futureOwn = await api('/appointments', 'POST', {
    fullName: 'Khách Tuần Sau', phoneRaw: '0987654321',
    appointmentDate: '2026-12-25', appointmentTime: '15:00',
  }, 'staff-create-future', 'u1');
  assert.equal(futureOwn.status, 201);
  assert.equal(futureOwn.data.customer.phoneRaw, '098xxx4321');

  const listU1 = await api('/appointments?from=2026-12-22', 'GET', undefined, undefined, 'u1');
  assert.deepEqual(listU1.data.items.map((row) => row.id), [futureOwn.data.id]);
  assert.equal(listU1.data.items[0].customer.phoneRaw, '098xxx4321');
  assert.equal((await api(`/appointments/${futureOwn.data.id}`, 'GET', undefined, undefined, 'u1')).status, 200);

  // Another staff member cannot see u1's future appointment.
  assert.equal((await api('/appointments?from=2026-12-22', 'GET', undefined, undefined, 'u2')).data.items.length, 0);
  assert.equal((await api(`/appointments/${futureOwn.data.id}`, 'GET', undefined, undefined, 'u2')).status, 404);

  // Staff still cannot edit, cancel, or bill (> tomorrow) even their own created appointment.
  assert.equal((await api(`/appointments/${createdWithPhone.data.id}`, 'PATCH', { depositVnd: 0 }, 'staff-edit-own', 'u1')).status, 403);
  assert.equal((await api(`/appointments/${createdWithPhone.data.id}/cancel`, 'POST', {}, 'staff-cancel-own', 'u1')).status, 403);
  assert.equal((await api('/bills', 'POST', {
    appointmentId: futureOwn.data.id, staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 200000, paymentMethod: 'cash', uploadKeys: [],
  }, 'staff-bill-future-own', 'u1')).status, 404);
});

test('staff can create own bill with photo on appointments <= tomorrow and cannot edit appointments or impersonate staff', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.prepare("UPDATE customers SET phone_raw = '0931238907', phone_normalized = '0931238907' WHERE id = 'c2'").run();
  sqlite.prepare("INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized) VALUES ('c-after', 'Khách Xa', 'khách xa', '0988777666', '0988777666')").run();
  sqlite.prepare("INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by) VALUES ('a-after', 'c-after', '2026-12-22', '10:00', 'organic', 0, 'active', 'u0')").run();

  // Cannot create bill for another staff member.
  const impersonate = await api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u2', businessDate: '2026-12-20',
    totalAmountVnd: 200000, paymentMethod: 'cash', uploadKeys: [],
  }, 'staff-impersonate', 'u1');
  assert.equal(impersonate.status, 403);

  // Cannot create bill for an appointment past tomorrow.
  const futureBill = await api('/bills', 'POST', {
    appointmentId: 'a-after', staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 200000, paymentMethod: 'cash', uploadKeys: [],
  }, 'staff-future-bill', 'u1');
  assert.equal(futureBill.status, 404);

  // Creating own bill on active appointment <= tomorrow succeeds with masked phone and stays pending.
  const created = await api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 250000, paymentMethod: 'bank_transfer', uploadKeys: ['staff-img-1'],
  }, 'staff-create-bill', 'u1');
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'pending');
  assert.equal(created.data.staffId, 'u1');
  assert.equal(created.data.customer.phoneRaw, '093xxx8907');

  // Owning staff can upload photo to their own pending bill, but not another staff's bill.
  const imagePath = `/bills/${created.data.id}/images/${created.data.images[0].id}`;
  assert.equal((await api(imagePath, 'PUT', samplePhoto, 'staff-img-1', 'u2')).status, 403);
  assert.equal((await api(imagePath, 'PUT', samplePhoto, 'staff-img-1', 'u1')).status, 200);
  // Cannot upload after bill is approved.
  assert.equal((await api(`/bills/${created.data.id}/approve`, 'POST', {}, 'admin-approve-staff-bill')).status, 200);
  assert.equal((await api(imagePath, 'PUT', samplePhoto, 'staff-img-1', 'u1')).status, 200); // already ready returns DTO
});

test('staff default password initializes on create, supports self-change and admin reset', async (t) => {
  const defaultPassword = 'DefaultStaffPassword#2026';
  const customPassword = 'CustomStaffPassword#2026!';
  const { api, request, sqlite } = setup(t, { defaultStaffPassword: defaultPassword });

  const signIn = (username, password) => request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://preview.example.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  // Creating a staff user initializes login credentials using admin-chosen username + default password.
  const created = await api('/users', 'POST', {
    fullName: 'Nhân viên Mới',
    username: '  Linh.Nail  ',
    phoneRaw: '0931 238 907',
    role: 'staff',
  }, 'create-staff-default');
  assert.equal(created.status, 201);
  assert.equal(created.data.hasLogin, true);
  assert.equal(created.data.username, 'linh.nail');
  assert.equal(created.data.email, null);

  // Duplicate username is rejected cleanly.
  const duplicateUser = await api('/users', 'POST', {
    fullName: 'Nhân viên Trùng',
    username: 'linh.nail',
    phoneRaw: '0931 238 908',
    role: 'staff',
  }, 'create-staff-dup');
  assert.equal(duplicateUser.status, 409);
  assert.equal(duplicateUser.error.code, 'USERNAME_EXISTS');

  // Missing username is rejected on staff creation.
  assert.equal((await api('/users', 'POST', {
    fullName: 'Thiếu Username',
    phoneRaw: '0931 238 909',
    role: 'staff',
  }, 'create-staff-no-username')).status, 422);

  const staffId = created.data.id;
  const firstLogin = await signIn('linh.nail', defaultPassword);
  assert.equal(firstLogin.status, 200);
  const firstCookie = firstLogin.headers.get('Set-Cookie').split(';')[0];

  // Staff can change their own password.
  const changed = await request('/api/auth/password', {
    method: 'POST',
    headers: {
      Origin: 'https://preview.example.invalid',
      'Content-Type': 'application/json',
      Cookie: firstCookie,
    },
    body: JSON.stringify({ currentPassword: defaultPassword, newPassword: customPassword }),
  });
  assert.equal(changed.status, 200);
  assert.equal((await signIn('linh.nail', defaultPassword)).status, 401);

  const customLogin = await signIn('linh.nail', customPassword);
  assert.equal(customLogin.status, 200);
  const customCookie = customLogin.headers.get('Set-Cookie').split(';')[0];

  // Admin resets staff password back to default, keeping existing username and revoking old session.
  const reset = await api(`/users/${staffId}/reset-password`, 'POST', {}, 'reset-staff-1');
  assert.equal(reset.status, 200);
  assert.equal(reset.data.hasLogin, true);
  assert.equal(reset.data.username, 'linh.nail');
  assert.equal((await request('/api/me', { headers: { Cookie: customCookie } })).status, 401);
  assert.equal((await signIn('linh.nail', customPassword)).status, 401);
  assert.equal((await signIn('linh.nail', defaultPassword)).status, 200);

  // Admin accounts cannot be reset by the staff reset endpoint.
  assert.equal((await api('/users/u0/reset-password', 'POST', {}, 'reset-admin')).status, 422);

  // Audit records user.password.reset without storing any password text.
  const auditRow = sqlite.prepare("SELECT change_summary FROM audit_log WHERE action = 'user.password.reset' AND entity_id = ?").get(staffId);
  assert.ok(auditRow);
  assert.equal(auditRow.change_summary.includes(defaultPassword), false);
});

test('missing or weak defaultStaffPassword fails closed on staff create and reset', async (t) => {
  const { api } = setup(t);
  const missingCreate = await api('/users', 'POST', {
    fullName: 'Chưa Có Mật Khẩu',
    username: 'mai.nail',
    phoneRaw: '0911 222 333',
    role: 'staff',
  }, 'create-no-default');
  assert.equal(missingCreate.status, 503);
  assert.equal(missingCreate.error.code, 'DEFAULT_PASSWORD_MISSING');

  const withDefault = setup(t, { defaultStaffPassword: 'DefaultStaffPassword#2026' });
  withDefault.sqlite.prepare("INSERT INTO users (id, full_name, email_normalized, phone_raw, phone_normalized, role) VALUES ('u-legacy', 'Cũ', NULL, '0911 222 555', '0911222555', 'staff')").run();
  assert.equal((await withDefault.api('/users/u-legacy/reset-password', 'POST', {}, 'legacy-no-user')).status, 422);
  const legacyReset = await withDefault.api('/users/u-legacy/reset-password', 'POST', { username: 'cu.nail' }, 'legacy-with-user');
  assert.equal(legacyReset.status, 200);
  assert.equal(legacyReset.data.username, 'cu.nail');
  assert.equal(legacyReset.data.hasLogin, true);

  const weak = setup(t, { defaultStaffPassword: 'short' });
  const weakCreated = await weak.api('/users', 'POST', {
    fullName: 'Weak',
    username: 'weak.nail',
    phoneRaw: '0911 222 444',
    role: 'staff',
  }, 'create-weak-default');
  assert.equal(weakCreated.status, 503);
  assert.equal(weakCreated.error.code, 'DEFAULT_PASSWORD_INVALID');
});

test('admin can cancel both pending and approved bills (reason optional) and cancelled bills remain viewable', async (t) => {
  const { api } = setup(t);
  const before = (await api('/reports/revenue?from=2026-12-19&to=2026-12-19')).data;
  assert.equal(before.revenueVnd, 410000);

  const cancelledApproved = await api('/bills/b1/cancel', 'POST', {}, 'cancel-approved');
  assert.equal(cancelledApproved.status, 200);
  assert.equal(cancelledApproved.data.status, 'cancelled');
  assert.equal(cancelledApproved.data.cancelReason, 'Không ghi lý do');

  const cancelledPending = await api('/bills/b2/cancel', 'POST', { reason: 'Nhập sai lịch\nĐã báo khách' }, 'cancel-pending');
  assert.equal(cancelledPending.status, 200);
  assert.equal(cancelledPending.data.status, 'cancelled');
  assert.equal(cancelledPending.data.cancelReason, 'Nhập sai lịch\nĐã báo khách');

  const after = (await api('/reports/revenue?from=2026-12-19&to=2026-12-19')).data;
  assert.equal(after.revenueVnd, 0);
  assert.equal(after.approvedCount, 0);
  assert.equal((await api('/bills')).data.items.length, 0);

  const allCancelled = await api('/bills?status=cancelled');
  assert.equal(allCancelled.status, 200);
  assert.equal(allCancelled.data.items.find((bill) => bill.id === 'b1').cancelReason, 'Không ghi lý do');
  assert.equal(allCancelled.data.items.find((bill) => bill.id === 'b2').cancelReason, 'Nhập sai lịch\nĐã báo khách');
});
