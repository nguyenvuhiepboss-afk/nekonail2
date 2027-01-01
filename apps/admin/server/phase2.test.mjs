import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clock, setup } from './admin-test-harness.mjs';

const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
const secondPhoto = readFileSync(new URL('../src/demo-assets/bill-2.webp', import.meta.url));

const booking = {
  fullName: 'Mẫu', phoneRaw: '+84 000 000 001', appointmentDate: '2026-12-20',
  appointmentTime: '10:00', source: 'organic', depositVnd: 5000,
};
const bill = {
  appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20',
  totalAmountVnd: 500000, paymentMethod: 'cash', uploadKeys: [],
};

test('repeated appointment creation uses the same customer and one audit event', async (t) => {
  const { api, sqlite } = setup(t);
  const results = await Promise.all([
    api('/appointments', 'POST', booking, 'appointment-1'),
    api('/appointments', 'POST', booking, 'appointment-1'),
  ]);
  assert.equal(results[0].status, 201);
  const id = results[0].data.id;
  assert.ok([200, 201].includes(results[1].status));
  assert.equal(results[1].data.id, id);
  assert.equal(results[0].data.customerId, 'c1');
  assert.equal(results[0].data.staffId, null);
  assert.equal((await api('/appointments', 'POST', { ...booking, depositVnd: 7000 }, 'appointment-1')).error.code, 'KEY_REUSED');
  assert.equal((await api('/appointments?q=%2B84%20000%20000%20001')).data.items[0].id, id);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM audit_log WHERE entity_id = ?').get(id).n, 1);
});

test('a shared phone keeps both appointment names and uses the last saved name on one customer profile', async (t) => {
  const { api } = setup(t);
  const first = await api('/appointments', 'POST', booking, 'first-name');
  assert.equal(first.status, 201);
  const next = await api('/appointments', 'POST', {
    ...booking, fullName: 'Tên khác', phoneRaw: '0000000001', appointmentTime: '09:00',
  }, 'new-name');
  assert.equal(next.status, 201);
  assert.equal(next.data.customerId, first.data.customerId);
  assert.notEqual(next.data.id, first.data.id);
  assert.equal(next.data.customer.fullName, 'Tên khác');
  const wrongCustomer = await api('/appointments', 'POST', {
    ...booking, fullName: 'Sai hồ sơ', customerId: 'c2',
  }, 'wrong-customer');
  assert.equal(wrongCustomer.status, 422);
  assert.equal((await api('/appointments', 'POST', booking, 'first-name')).data.customer.fullName, 'Mẫu');
  assert.equal((await api('/appointments?q=' + encodeURIComponent('TÊN KHÁC'))).data.items[0].id, next.data.id);
  assert.ok((await api('/appointments?q=' + encodeURIComponent('Mẫu'))).data.items.some((row) => row.id === first.data.id));
  const profiles = await api('/customers?q=0000000001');
  assert.deepEqual(profiles.data.items.map(({ id, fullName }) => [id, fullName]), [['c1', 'Tên khác']]);
  const history = await api('/customers/c1');
  assert.equal(history.data.customer.fullName, 'Tên khác');
  assert.equal(history.data.appointments.find(({ id }) => id === first.data.id).customer.fullName, 'Mẫu');
  assert.equal(history.data.appointments.find(({ id }) => id === next.data.id).customer.fullName, 'Tên khác');
  assert.equal(history.data.bills.find(({ id }) => id === 'b1').customer.fullName, 'Mẫu');
});

test('an appointment name can be corrected without renaming other bookings with the same phone', async (t) => {
  const { api } = setup(t);
  const first = await api('/appointments', 'POST', { ...booking, phoneRaw: '0100000084' }, 'rename-first');
  const path = '/appointments/' + first.data.id;
  const edit = { fullName: '  Ánh Mai  ', revision: first.data.revision };
  assert.equal((await api(path, 'PATCH', edit, 'rename-staff', 'u1')).status, 403);
  const updated = await api(path, 'PATCH', edit, 'rename-first-edit');
  assert.equal(updated.status, 200);
  assert.equal(updated.data.customer.fullName, 'Ánh Mai');
  assert.equal(updated.data.customer.phoneRaw, '0100000084');
  assert.equal(updated.data.revision, first.data.revision + 1);
  assert.equal((await api('/customers/' + first.data.customerId)).data.customer.fullName, 'Ánh Mai');
  assert.equal((await api(path, 'PATCH', edit, 'rename-first-edit')).data.revision, updated.data.revision);
  assert.equal((await api(path, 'PATCH', edit, 'rename-stale')).status, 409);
  assert.equal((await api(path, 'PATCH', { fullName: '   ' }, 'rename-empty')).status, 422);

  const second = await api('/appointments', 'POST', {
    ...booking, fullName: 'Khách dùng cùng số', phoneRaw: '0100000084', appointmentTime: '11:00',
  }, 'rename-second');
  assert.equal(second.data.customerId, first.data.customerId);
  const renamed = await api(path, 'PATCH', { fullName: 'Ánh My', revision: updated.data.revision }, 'rename-shared');
  assert.equal(renamed.status, 200);
  assert.deepEqual((await api('/appointments?q=' + encodeURIComponent('ÁNH MY'))).data.items.map(({ id }) => id), [first.data.id]);
  assert.equal((await api('/appointments?q=' + encodeURIComponent('Ánh Mai'))).data.items.length, 0);
  const history = (await api('/customers/' + first.data.customerId)).data;
  assert.equal(history.customer.fullName, 'Khách dùng cùng số');
  assert.equal(history.appointments.find(({ id }) => id === second.data.id).customer.fullName, 'Khách dùng cùng số');
  assert.equal(history.appointments.find(({ id }) => id === first.data.id).customer.fullName, 'Ánh My');
});

test('appointments without a phone have distinct customer histories and can be billed', async (t) => {
  const { api, sqlite } = setup(t);
  const { phoneRaw, ...withoutPhone } = booking;
  const first = await api('/appointments', 'POST', withoutPhone, 'no-phone-first');
  assert.equal(first.status, 201);
  const next = await api('/appointments', 'POST', { ...withoutPhone, phoneRaw: '' }, 'no-phone-next');
  assert.equal(next.status, 201);
  assert.notEqual(first.data.customerId, next.data.customerId);
  assert.equal(first.data.customer.phoneRaw, '');
  assert.equal(next.data.customer.phoneRaw, '');
  const retry = await api('/appointments', 'POST', { ...withoutPhone, phoneRaw: '  ' }, 'no-phone-first');
  assert.equal(retry.status, 200);
  assert.equal(retry.data.id, first.data.id);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM customers WHERE phone_normalized IS NULL').get().n, 2);

  const found = await api('/appointments?q=' + encodeURIComponent(booking.fullName));
  assert.ok(found.data.items.some(({ id }) => id === first.data.id));
  const createdBill = await api('/bills', 'POST', { ...bill, appointmentId: first.data.id }, 'no-phone-bill');
  assert.equal(createdBill.status, 201);
  assert.equal(createdBill.data.customer.phoneRaw, '');
  const history = await api('/customers/' + first.data.customerId);
  assert.equal(history.data.customer.phoneNormalized, '');
  assert.deepEqual(history.data.appointments.map(({ id }) => id), [first.data.id]);
  assert.deepEqual(history.data.bills.map(({ id }) => id), [createdBill.data.id]);

  const invalidPhone = await api('/appointments', 'POST', { ...withoutPhone, phoneRaw: 'abc' }, 'no-phone-invalid');
  assert.equal(invalidPhone.status, 422);
  const wrongCustomer = await api('/appointments', 'POST', { ...withoutPhone, customerId: 'c1' }, 'no-phone-customer');
  assert.equal(wrongCustomer.status, 422);
});

test('phone edits add a number, reuse a matching profile and keep other appointments intact', async (t) => {
  const { api, sqlite } = setup(t);
  const created = await api('/appointments', 'POST', { ...booking, phoneRaw: '' }, 'phone-edit-create');
  const path = '/appointments/' + created.data.id;
  const start = { phoneRaw: '0100 000 080', revision: 1 };
  const added = await api(path, 'PATCH', start, 'phone-edit-add');
  assert.equal(added.status, 200);
  assert.equal(added.data.customerId, created.data.customerId);
  assert.equal(added.data.customer.phoneRaw, '0100 000 080');
  assert.equal(added.data.revision, 2);
  const noChange = await api(path, 'PATCH', { phoneRaw: '+84 100 000 080', revision: 2 }, 'phone-edit-format');
  assert.equal(noChange.data.revision, 2);
  const stale = await api(path, 'PATCH', { phoneRaw: '', revision: 1 }, 'phone-edit-stale');
  assert.equal(stale.status, 409);
  assert.equal((await api(path, 'PATCH', { phoneRaw: 'abc' }, 'phone-edit-invalid')).status, 422);
  const linked = await api(path, 'PATCH', { phoneRaw: booking.phoneRaw, revision: 2 }, 'phone-edit-link');
  assert.equal(linked.status, 200);
  assert.equal(linked.data.customerId, 'c1');
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM customers WHERE id = ?').get(created.data.customerId).n, 0);
  assert.equal((await api('/customers/c1')).data.appointments.some(({ id }) => id === created.data.id), true);
  const replay = await api(path, 'PATCH', start, 'phone-edit-add');
  assert.equal(replay.status, 200);
  assert.equal(replay.data.revision, 3);
  const cleared = await api(path, 'PATCH', { phoneRaw: '', revision: 3 }, 'phone-edit-clear');
  assert.equal(cleared.status, 200);
  assert.notEqual(cleared.data.customerId, 'c1');
  assert.equal(cleared.data.customer.phoneRaw, '');
  assert.ok((await api('/appointments/a1')).data.customer.phoneRaw);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE entity_id = ? AND action = 'appointment.update'")
    .get(created.data.id).n, 3);
});

test('invalid dates, values and oversized requests are rejected before insert', async (t) => {
  const { api, sqlite } = setup(t);
  assert.equal((await api('/appointments', 'POST', booking)).status, 422);
  assert.equal((await api('/appointments', 'POST', { ...booking, appointmentDate: '2026-02-30' }, 'bad-day')).status, 422);
  assert.equal((await api('/appointments', 'POST', { ...booking, depositVnd: -1 }, 'negative')).status, 422);
  assert.equal((await api('/appointments', 'POST', { ...booking, fullName: 'a'.repeat(20000) }, 'large')).status, 413);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM appointments').get().n, 4);
});

test('edits use a revision and cancellation keeps the appointment in storage', async (t) => {
  const { api, sqlite } = setup(t);
  const { data: edited } = await api('/appointments/a3', 'PATCH', { appointmentTime: '10:30', revision: 1 }, 'edit');
  assert.equal(edited.appointmentTime, '10:30');
  assert.equal(edited.revision, 2);
  const stale = await api('/appointments/a3', 'PATCH', { depositVnd: 5000, revision: 1 }, 'stale');
  assert.equal(stale.error.code, 'STATE_CHANGED');
  assert.equal((await api('/appointments/a3/cancel', 'POST', { revision: 2 }, 'cancel')).data.status, 'cancelled');
  assert.equal((await api('/appointments')).data.items.some(({ id }) => id === 'a3'), false);
  assert.equal(sqlite.prepare("SELECT cancelled_by FROM appointments WHERE id = 'a3'").get().cancelled_by, 'u0');
});

test('competing cancellation and bill creation cannot both succeed', async (t) => {
  const { api, sqlite } = setup(t);
  const responses = await Promise.all([
    api('/appointments/a3/cancel', 'POST', {}, 'cancel'),
    api('/bills', 'POST', bill, 'bill', 'admin-two'),
  ]);
  assert.equal(responses.filter(({ status }) => status < 300).length, 1);
  assert.equal(responses.filter(({ status }) => status === 409).length, 1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bills b JOIN appointments a ON a.id = b.appointment_id WHERE a.status = 'cancelled' AND b.status <> 'cancelled'").get().n, 0);
});

test('two Admins approving produce one audit and one revenue contribution', async (t) => {
  const { api, sqlite } = setup(t);
  const { data: created } = await api('/bills', 'POST', bill, 'bill');
  assert.match(created.billCode, /^#NK-\d{4,}$/);
  assert.equal((await api('/bills', 'POST', bill, 'duplicate')).error.billId, created.id);
  assert.equal((await api('/appointments')).data.items.find(({ id }) => id === 'a3').staffName, 'Linh');
  const path = '/bills/' + created.id + '/approve';
  const results = await Promise.all([
    api(path, 'POST', {}, 'approve'),
    api(path, 'POST', {}, 'approve', 'admin-two'),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
  const approved = results.find(({ status }) => status === 200).data;
  assert.equal((await api('/bills/' + created.id)).data.approvedBy, approved.approvedBy);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action = 'bill.approve' AND entity_id = ?").get(created.id).n, 1);
  const { data: today } = await api('/today');
  assert.deepEqual([today.date, today.revenueVnd, today.approvedCount, today.pendingCount], ['2026-12-20', 500000, 1, 1]);
  assert.deepEqual(today.pendingBills.map(({ id }) => id), ['b2']);
});

test('cancellation retains approval history and frees the appointment for replacement in Preview', async (t) => {
  const { api } = setup(t);
  const { data: cancelled } = await api('/bills/b1/cancel', 'POST', { reason: 'Thay bill mẫu' }, 'cancel');
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.approvedBy, 'u0');
  const { data: replacement } = await api('/bills', 'POST', { ...bill, appointmentId: 'a1' }, 'replacement');
  assert.notEqual(replacement.billCode, cancelled.billCode);
});

test('bill keeps the deposit recorded at creation when its appointment deposit changes', async (t) => {
  const { api } = setup(t);
  const { data: appointment } = await api('/appointments', 'POST', {
    ...booking, depositVnd: 50000,
  }, 'bill-deposit-appointment');
  const created = await api('/bills', 'POST', {
    ...bill, appointmentId: appointment.id, totalAmountVnd: 200000,
  }, 'bill-deposit-create', 'u1');
  assert.equal(created.status, 201);
  assert.equal(created.data.totalAmountVnd, 200000);
  assert.equal(created.data.depositVnd, 50000);

  const path = '/bills/' + created.data.id;
  assert.equal((await api(path, 'GET', undefined, undefined, 'u1')).data.depositVnd, 50000);
  assert.equal((await api(path + '/cancel', 'POST', {}, 'bill-deposit-cancel')).status, 200);
  const updated = await api('/appointments/' + appointment.id, 'PATCH', {
    depositVnd: 75000,
  }, 'bill-deposit-edit');
  assert.equal(updated.status, 200);
  assert.equal(updated.data.depositVnd, 75000);
  assert.equal((await api(path)).data.depositVnd, 50000);
  assert.equal((await api('/bills/b1')).data.depositVnd, 70000);
  assert.equal((await api('/bills/b3')).data.depositVnd, null);
});

test('a lost response after storing the second image can be reconciled on retry', async (t) => {
  const { api, sqlite, images } = setup(t);
  const { data: created } = await api('/bills', 'POST', { ...bill, uploadKeys: ['take1', 'take2'] }, 'new-photos');
  const [first, second] = created.images.map(({ id }) => '/bills/' + created.id + '/images/' + id);
  const head = images.head;
  let lookups = 0;
  images.head = async (id) => {
    lookups += 1;
    return head(id);
  };
  assert.equal((await api(first, 'PUT', photo, 'take1')).status, 200);
  assert.equal(lookups, 0, 'a fresh reservation uploads without a storage lookup');
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'approve')).error.code, 'BILL_IMAGES_NOT_READY');
  const put = images.put;
  images.put = async (...args) => {
    await put(...args);
    throw new Error('Connection lost after store commit');
  };
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).status, 503);
  assert.equal((await api('/bills/' + created.id)).data.images[0].state, 'ready');
  images.put = put;
  assert.equal((await api(second, 'PUT', photo, 'take2')).error.code, 'KEY_REUSED');
  assert.equal((await api(second, 'PUT', secondPhoto, 'take2')).status, 200);
  assert.equal(lookups, 1, 'a retry checks whether the original upload already reached storage');
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'approve')).status, 200);
  const viewed = await api(second);
  assert.equal(viewed.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(Buffer.from(viewed.bytes), secondPhoto);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM bill_images WHERE bill_id = ? AND state = 'ready'").get(created.id).n, 2);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action = 'bill.image.ready'").get().n, 2);
});

test('pending bills accept new images within the limit and keep the existing approval checks', async (t) => {
  const { api, sqlite } = setup(t);
  const { data: created } = await api('/bills', 'POST', bill, 'bill-without-photos');
  const path = '/bills/' + created.id;
  const add = (key, actor = 'demo-admin') => api(path + '/images', 'POST', { uploadKey: key }, key, actor);
  assert.equal((await add('other-staff', 'u2')).status, 403);
  assert.equal((await add('no-session', null)).status, 401);
  const results = await Promise.all([add('first-new-image', 'u1'), add('first-new-image', 'u1')]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 201]);
  const [first] = results[0].data.images;
  assert.equal(first.sortOrder, 0);
  assert.equal(results[1].data.images[0].id, first.id);
  assert.equal((await api(path + '/approve', 'POST', {}, 'approve-with-extra')).error.code, 'BILL_IMAGES_NOT_READY');

  const more = await Promise.all(Array.from({ length: 5 }, (_, index) => add(`additional-${index}`)));
  assert.equal(more.filter(({ status }) => status === 201).length, 4);
  assert.equal(more.find(({ status }) => status === 409).error.code, 'BILL_IMAGE_LIMIT');
  const { data: pending } = await api(path);
  assert.deepEqual(pending.images.map(({ sortOrder }) => sortOrder), [0, 1, 2, 3, 4]);
  for (const image of pending.images) {
    assert.equal((await api(`${path}/images/${image.id}`, 'PUT', photo, image.uploadKey, 'u1')).status, 200);
  }
  assert.equal((await api(path + '/approve', 'POST', {}, 'approve-with-extra')).status, 200);
  assert.equal((await add('after-approval')).error.code, 'STATE_CHANGED');
  assert.equal((await api('/bills/b3/images', 'POST', { uploadKey: 'cancelled-image' }, 'cancelled-image')).error.code, 'STATE_CHANGED');
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'bill.image.add' AND entity_id = ?").get(created.id).n, 5);
});

test('image paths enforce session, record links, file signatures and size', async (t) => {
  const { api } = setup(t);
  assert.equal((await api('/bills/b2/images/i1', 'GET', undefined, undefined, null)).status, 401);
  for (const actor of ['u1', 'demo-locked']) assert.equal((await api('/bills/b2/images/i1', 'GET', undefined, undefined, actor)).status, 403);
  assert.equal((await api('/bills/b2/images/i1', 'GET', undefined, undefined, 'u2')).error.code, 'IMAGE_MISSING');
  assert.equal((await api('/bills/b2/images/i2', 'PUT', Buffer.from('invalid'), 'staff-other-put', 'u1')).status, 403);
  assert.equal((await api('/bills/b2/images/i2', 'PUT', Buffer.from('invalid'), 'staff-own-bad', 'u2')).status, 415);
  assert.equal((await api('/bills/b1/images/i1')).status, 404);
  assert.equal((await api('/bills/b2/images/i1')).error.code, 'IMAGE_MISSING');
  assert.equal((await api('/bills/b2/images/i2', 'PUT', Buffer.from('invalid'), 'bad')).status, 415);
  assert.equal((await api('/bills/b2/images/i2', 'PUT', Buffer.alloc(5 * 1024 * 1024 + 1), 'too-big')).status, 413);
});

test('failed audit rolls back the appointment, customer and idempotency key together', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.exec("CREATE TRIGGER fail_test_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
  const payload = { ...booking, phoneRaw: '0000000003' };
  assert.equal((await api('/appointments', 'POST', payload, 'atomic')).status, 503);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM customers WHERE phone_normalized = '0000000003'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM mutation_keys WHERE request_key = 'atomic'").get().n, 0);
  assert.equal((await api('/appointments', 'POST', { ...booking, fullName: 'Tên chưa lưu' }, 'rename')).status, 503);
  assert.equal(sqlite.prepare("SELECT full_name FROM customers WHERE id = 'c1'").get().full_name, 'Mẫu');
  sqlite.exec('DROP TRIGGER fail_test_audit');
  assert.equal((await api('/appointments', 'POST', payload, 'atomic')).status, 201);
});

test('a filled write window returns 429 with Retry-After and leaves reads available', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.prepare("INSERT INTO admin_write_windows (actor_id, minute, requests) VALUES ('u0', ?, 120)")
    .run(Math.floor(clock().getTime() / 60_000));
  const response = await api('/appointments', 'POST', booking, 'rate-limited');
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.equal((await api('/appointments')).status, 200);
});

test('server returns today schedule in local time and honors bill filters after approval', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.exec("UPDATE appointments SET appointment_date = '2026-12-20', appointment_time = '02:30' WHERE id = 'a3'");
  const { data: today } = await api('/today');
  assert.deepEqual([today.activeCount, today.upcomingCount], [1, 1]);
  assert.deepEqual(today.upcomingAppointments.map(({ id }) => id), ['a3']);
  const { data: created } = await api('/bills', 'POST', bill, 'today-filter');
  assert.equal((await api('/bills/' + created.id + '/approve', 'POST', {}, 'approve')).status, 200);
  const { data } = await api('/bills?status=approved&from=2026-12-20&to=2026-12-20&staffId=u1&limit=1');
  assert.deepEqual([data.count, data.totalVnd, data.items[0].id], [1, 500000, created.id]);
  assert.deepEqual((await api('/staff')).data.items.map(({ id }) => id).sort(), ['u0', 'u1', 'u2', 'u4']);
});
