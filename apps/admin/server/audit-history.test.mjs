import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setup } from './admin-test-harness.mjs';

test('history captures appointment and bill changes once without storing customer data in snapshots', async (t) => {
  const { api, sqlite } = setup(t);
  const original = {
    fullName: 'Khách riêng tư', phoneRaw: '0123456789', appointmentDate: '2026-12-20',
    appointmentTime: '09:00', source: 'organic', depositVnd: 50000,
  };
  const appointment = await api('/appointments', 'POST', original, 'history-book');
  assert.equal(appointment.status, 201);
  const id = appointment.data.id;
  const edit = { appointmentTime: '09:30', depositVnd: 70000, revision: 1 };
  assert.equal((await api('/appointments/' + id, 'PATCH', edit, 'history-edit', 'admin-two')).status, 200);
  assert.equal((await api('/appointments/' + id, 'PATCH', edit, 'history-edit', 'admin-two')).status, 200);
  assert.equal((await api('/appointments/' + id, 'PATCH', { ...edit, revision: 2 }, 'history-noop')).status, 200);

  const bill = await api('/bills', 'POST', {
    appointmentId: id, staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 390000, paymentMethod: 'cash', uploadKeys: ['history-photo'],
  }, 'history-bill');
  assert.equal(bill.status, 201);
  const billPath = '/bills/' + bill.data.id;
  const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
  assert.equal((await api(billPath + '/images/' + bill.data.images[0].id, 'PUT', photo, 'history-photo')).status, 200);
  assert.equal((await api(billPath + '/approve', 'POST', {}, 'history-approve', 'admin-two')).status, 200);
  assert.equal((await api(billPath + '/cancel', 'POST', { reason: original.fullName }, 'history-bill-cancel')).status, 200);
  assert.equal((await api('/appointments/' + id + '/cancel', 'POST', { revision: 2 }, 'history-cancel')).status, 200);

  const response = await api('/audit-history');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.data.items.length, 7);
  const items = Object.fromEntries(response.data.items.map((event) => [event.action, event]));
  assert.equal(items['appointment.create'].entityId, id);
  assert.deepEqual(items['appointment.create'].changes.find(({ field }) => field === 'appointmentTime'),
    { field: 'appointmentTime', before: null, after: '09:00' });
  assert.equal(items['appointment.update'].actorName, 'Admin 2');
  assert.match(items['appointment.update'].createdAt, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.deepEqual(items['appointment.update'].changes, [
    { field: 'appointmentTime', before: '09:00', after: '09:30' },
    { field: 'depositVnd', before: 50000, after: 70000 },
  ]);
  assert.deepEqual(items['appointment.cancel'].changes, [
    { field: 'status', before: 'active', after: 'cancelled' },
  ]);
  assert.equal(items['bill.create'].entityLabel, bill.data.billCode);
  assert.deepEqual(items['bill.create'].changes.find(({ field }) => field === 'totalAmountVnd'),
    { field: 'totalAmountVnd', before: null, after: 390000 });
  assert.equal(items['bill.image.ready'].entityLabel, bill.data.billCode);
  assert.deepEqual(items['bill.approve'].changes, [{ field: 'status', before: 'pending', after: 'approved' }]);
  assert.deepEqual(items['bill.cancel'].changes, [{ field: 'status', before: 'approved', after: 'cancelled' }]);
  const serialized = JSON.stringify(response.data.items.filter(({ action }) => !action.startsWith('appointment.')))
    + sqlite.prepare('SELECT group_concat(change_summary) value FROM audit_log').get().value;
  assert.equal(serialized.includes(original.fullName), false);
  assert.equal(serialized.includes(original.phoneRaw), false);
  assert.equal(serialized.includes('history-photo'), false);
});

test('appointment history identifies the booked customer when two names share a phone', async (t) => {
  const { api } = setup(t);
  const phone = '0000000029';
  const booking = {
    phoneRaw: phone, appointmentDate: '2026-12-20', appointmentTime: '09:00', source: 'organic',
  };
  const first = await api('/appointments', 'POST', { ...booking, fullName: 'Khách mẫu A' }, 'history-shared-first');
  const second = await api('/appointments', 'POST', {
    ...booking, fullName: 'Khách mẫu B', phoneRaw: '+84 ' + phone.slice(1), appointmentTime: '10:00',
  }, 'history-shared-second');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(first.data.customerId, second.data.customerId);
  assert.equal((await api('/appointments/' + first.data.id + '/cancel', 'POST', {}, 'history-shared-cancel')).status, 200);

  const { data } = await api('/audit-history?category=appointment');
  for (const [action, id, name] of [
    ['appointment.create', first.data.id, 'Khách mẫu A'],
    ['appointment.create', second.data.id, 'Khách mẫu B'],
    ['appointment.cancel', first.data.id, 'Khách mẫu A'],
  ]) {
    const item = data.items.find(({ action: eventAction, entityId }) => eventAction === action && entityId === id);
    assert.equal(item?.entityLabel, name);
    assert.equal(item?.customerPhone, phone);
  }
});

test('history is admin-only and filters and pages legacy events with timestamp ties', async (t) => {
  const { api, sqlite } = setup(t);
  const seed = sqlite.prepare(`INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, created_at, change_summary)
    VALUES (?, 'u4', ?, ?, ?, 'the-request', '2026-12-20T00:00:00.000Z', ?)`);
  seed.run('event-1', 'appointment.update', 'appointment', 'a3', '{}');
  seed.run('event-2', 'bill.approve', 'bill', 'b1', '{}');
  seed.run('event-3', 'bill.create', 'bill', 'b2', '{"after":{"name":"Khách","status":"pending","phoneRaw":"0000000001"}}');
  seed.run('event-4', 'mcp.read', 'customer', 'c1', '{}');
  const page = await api('/audit-history?category=bill&limit=1');
  assert.equal(page.status, 200);
  assert.deepEqual(page.data.items.map(({ id }) => id), ['event-3']);
  assert.deepEqual(page.data.items[0].changes, [{ field: 'status', before: null, after: 'pending' }]);
  assert.equal(page.data.items[0].actorName, 'Admin 2');
  const next = await api('/audit-history?category=bill&limit=1&cursor=' + encodeURIComponent(page.data.nextCursor));
  assert.deepEqual(next.data.items.map(({ id, changes }) => [id, changes]), [['event-2', []]]);
  assert.equal(next.data.nextCursor, null);
  assert.equal((await api('/audit-history?category=appointment&cursor=' + encodeURIComponent(page.data.nextCursor))).status, 422);
  assert.equal((await api('/audit-history?limit=101')).status, 422);
  const all = (await api('/audit-history')).data.items;
  assert.deepEqual(all.map(({ id }) => id), ['event-3', 'event-2', 'event-1']);
  assert.equal(all[2].entityLabel, 'Mẫu');
  assert.equal(all[2].customerPhone, '0000000002');
  assert.equal((await api('/audit-history', 'GET', undefined, undefined, null)).status, 401);
  assert.equal((await api('/audit-history', 'GET', undefined, undefined, 'u1')).status, 403);
  assert.equal((await api('/audit-history', 'POST', {}, 'not-a-write')).status, 405);
});

test('history records settings changes and rolls back snapshots when audit fails', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.exec("CREATE TRIGGER fail_history BEFORE INSERT ON audit_log WHEN NEW.action = 'store.update' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;");
  const rejected = await api('/store', 'PATCH', { closeTime: '21:30' }, 'history-store');
  assert.equal(rejected.status, 503);
  assert.equal((await api('/store')).data.closeTime, '20:30');
  sqlite.exec('DROP TRIGGER fail_history');
  assert.equal((await api('/store', 'PATCH', { closeTime: '21:30' }, 'history-store')).status, 200);
  assert.equal((await api('/users/u1', 'PATCH', { isActive: false }, 'history-lock')).status, 200);
  assert.equal((await api('/users/u2/commissions', 'POST', { rateBp: 2000, effectiveFrom: '2026-12-20' }, 'history-rate')).status, 201);
  const { data } = await api('/audit-history?category=settings');
  const items = Object.fromEntries(data.items.map((event) => [event.action, event]));
  assert.deepEqual(items['store.update'].changes, [{ field: 'closeTime', before: '20:30', after: '21:30' }]);
  assert.deepEqual(items['user.update'].changes, [{ field: 'isActive', before: 1, after: 0 }]);
  assert.deepEqual(items['user.commission.create'].changes.find(({ field }) => field === 'rateBp'),
    { field: 'rateBp', before: null, after: 2000 });
  assert.equal(sqlite.prepare('SELECT count(*) count FROM mutation_keys WHERE audit_before IS NOT NULL').get().count, 0);
});
