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

test('appointments sharing a phone retain their names and bills follow the appointment, not the contact profile', async (t) => {
  const { api } = setup(t);
  const first = await api('/appointments', 'POST', { ...booking, fullName: 'MẪU' }, 'shared-first');
  const second = await api('/appointments', 'POST', {
    ...booking, fullName: 'Tên khác', phoneRaw: '0000000001', appointmentTime: '11:00',
  }, 'shared-second');
  assert.deepEqual([first.status, second.status], [201, 201]);
  const list = await api('/appointments?q=0000000001&from=2026-12-20');
  assert.deepEqual(list.data.items.map((row) => [row.id, row.customerId, row.customer.fullName]), [
    [second.data.id, null, 'Tên khác'], [first.data.id, 'c1', 'MẪU'],
  ]);
  assert.deepEqual((await api('/appointments?q=T%C3%AAn%20kh%C3%A1c')).data.items.map((row) => row.id), [second.data.id]);
  assert.equal((await api('/appointments/' + second.data.id)).data.customer.fullName, 'Tên khác');
  assert.equal((await api('/appointments/a1')).data.customer.fullName, 'Mẫu');

  const created = await api('/bills', 'POST', { ...bill, appointmentId: second.data.id }, 'shared-bill');
  assert.equal(created.status, 201);
  assert.equal(created.data.appointmentId, second.data.id);
  assert.deepEqual((await api('/bills/' + created.data.id)).data.customer, {
    id: null, fullName: 'Tên khác', phoneRaw: '000 000 0001',
  });
  assert.equal((await api('/bills/' + created.data.id + '/approve', 'POST', {}, 'shared-approve')).status, 200);
  const history = (await api('/customers/c1')).data;
  assert.equal(history.customer.fullName, 'Mẫu');
  assert.ok(history.appointments.some((row) => row.id === first.data.id));
  assert.ok(history.appointments.every((row) => row.id !== second.data.id));
  assert.ok(history.bills.every((row) => row.id !== created.data.id));
  const { items } = (await api('/customers?q=0000000001')).data;
  assert.deepEqual(items.map(({ id, fullName, visitCount, totalVnd }) => [id, fullName, visitCount, totalVnd]), [
    ['c1', 'Mẫu', 1, 410000],
  ]);
});

test('older booking clients may send a matching contact ID without overriding the name', async (t) => {
  const { api } = setup(t);
  const payload = { ...booking, fullName: 'Tên mới' };
  const rejected = await api('/appointments', 'POST', { ...payload, customerId: 'c2' }, 'wrong-contact');
  assert.equal(rejected.status, 422);
  const accepted = await api('/appointments', 'POST', { ...payload, customerId: 'c1' }, 'correct-contact');
  assert.equal(accepted.status, 201);
  assert.equal(accepted.data.customerId, null);
  assert.equal(accepted.data.customer.fullName, 'Tên mới');
});

test('concurrent bookings can share a new phone and preserve both names', async (t) => {
  const { api, sqlite } = setup(t);
  const phoneRaw = '0000000003';
  const names = ['Khách A', 'Khách B'];
  const [first, second] = await Promise.all(names.map((fullName, index) =>
    api('/appointments', 'POST', { ...booking, fullName, phoneRaw }, `new-contact-${index}`),
  ));
  assert.deepEqual([first.status, second.status], [201, 201]);
  assert.notEqual(first.data.id, second.data.id);
  const profiles = sqlite.prepare('SELECT id, full_name AS fullName FROM customers WHERE phone_normalized = ?').all(phoneRaw);
  assert.equal(profiles.length, 1);
  const [profile] = profiles;
  const list = (await api('/appointments?q=' + phoneRaw)).data.items;
  assert.deepEqual(list.map((row) => row.customer.fullName).sort(), names);
  for (const row of list) {
    assert.equal(row.customerId, row.customer.fullName === profile.fullName ? profile.id : null);
  }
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

test('image paths enforce session, record links, file signatures and size', async (t) => {
  const { api } = setup(t);
  assert.equal((await api('/bills/b2/images/i1', 'GET', undefined, undefined, null)).status, 401);
  for (const actor of ['u1', 'u2', 'demo-locked']) assert.equal((await api('/bills/b2/images/i1', 'GET', undefined, undefined, actor)).status, 403);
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
