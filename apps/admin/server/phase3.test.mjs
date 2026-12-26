import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setup } from './admin-test-harness.mjs';

const phase3Fixture = readFileSync(new URL('../fixtures/admin-phase3-demo.sql', import.meta.url), 'utf8');

test('customer list and history retain a customer whose only active appointment was cancelled', async (t) => {
  const { api } = setup(t);
  assert.equal((await api('/appointments/a3/cancel', 'POST', {}, 'last-visible')).status, 200);
  assert.equal((await api('/appointments?q=0000000002')).data.items.length, 0);
  const page = await api('/customers?q=%2B84000000002');
  assert.equal(page.status, 200);
  assert.deepEqual(page.data.items.map(({ id, latestAppointmentStatus, visitCount }) =>
    [id, latestAppointmentStatus, visitCount]), [['c2', 'cancelled', 0]]);
  const detail = await api('/customers/c2?limit=1');
  assert.deepEqual(detail.data.counts, { appointments: 0, bills: 0, cancellations: 3 });
  assert.equal(detail.data.cancellations[0].appointment.id, 'a3');
  const next = await api('/customers/c2?limit=1&cancellationsCursor=' + encodeURIComponent(detail.data.nextCursors.cancellations));
  assert.equal(next.data.cancellations[0].bill.id, 'b3');
  assert.equal(next.data.cancellations[0].reason, 'Bill mẫu đã hủy');
  assert.equal((await api('/customers/c1')).data.cancellations.length, 0);
});

test('revenue uses approved business dates across months and matches Today at midnight', async (t) => {
  const { api, sqlite } = setup(t, { now: () => new Date('2026-11-30T17:00:00.000Z') });
  sqlite.exec(phase3Fixture);
  const period = await api('/reports/revenue?from=2026-11-30&to=2026-12-06');
  assert.equal(period.status, 200);
  assert.deepEqual(period.data, { approvedCount: 1, revenueVnd: 500000, cashVnd: 0, bankTransferVnd: 500000 });
  assert.equal((await api('/reports/revenue?from=2026-11-30&to=2026-12-06&staffId=u2')).data.revenueVnd, 0);
  const december = await api('/reports/revenue?from=2026-12-01&to=2026-12-31');
  assert.deepEqual(december.data, {
    approvedCount: 2, revenueVnd: 420003, cashVnd: 410000, bankTransferVnd: 10003,
  });
  const today = (await api('/today')).data;
  assert.equal(today.date, '2026-12-01');
  assert.equal((await api('/reports/revenue?from=2026-12-01&to=2026-12-01')).data.revenueVnd, today.revenueVnd);
});

test('payroll applies the rate on each bill date and rounds each bill before summing', async (t) => {
  const { api, sqlite } = setup(t);
  sqlite.exec(phase3Fixture);
  assert.equal((await api('/users/u1/commissions', 'POST', { rateBp: 5000, effectiveFrom: '2026-12-20' }, 'rate')).status, 201);
  const payroll = await api('/reports/payroll?from=2026-12-01&to=2026-12-31&staffId=u1');
  assert.equal(payroll.status, 200);
  assert.deepEqual(payroll.data.items[0], {
    id: 'u1', staffId: 'u1', staffName: 'Linh', rateBp: 5000, billCount: 2,
    baseVnd: 7500000, commissionVnd: 56252, penaltyVnd: 10000, netVnd: 7546252,
  });
  assert.equal(payroll.data.netVnd, 7546252);
  const day = (await api('/reports/payroll?from=2026-12-20&to=2026-12-20&staffId=u1')).data.items[0];
  assert.equal(day.baseVnd, 0);
  assert.equal(day.netVnd, -4998);
  assert.equal((await api('/users/u1/commissions', 'POST', { rateBp: 2500, effectiveFrom: '2026-12-19' }, 'backdate')).status, 422);
  const another = await api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20', totalAmountVnd: 10003,
    paymentMethod: 'cash',
  }, 'fractional-commission');
  assert.equal(another.status, 201);
  assert.equal((await api('/bills/' + another.data.id + '/approve', 'POST', {}, 'rounding-approval')).status, 200);
  const adjusted = (await api('/reports/payroll?from=2026-12-20&to=2026-12-20&staffId=u1')).data.items[0];
  assert.equal(adjusted.billCount, 2);
  assert.equal(adjusted.commissionVnd, 10004);
});

test('account invitations normalize the address and record one event on retries', async (t) => {
  const { api, sqlite } = setup(t, { defaultStaffPassword: 'DefaultStaffPassword#2026' });
  const body = { fullName: 'Quản trị thử', email: '  TEST@EXAMPLE.INVALID  ', role: 'admin' };
  const created = await api('/users', 'POST', body, 'invite');
  assert.equal(created.status, 201);
  assert.equal(created.data.email, 'test@example.invalid');
  assert.equal((await api('/users', 'POST', body, 'invite')).data.id, created.data.id);
  assert.equal((await api('/users', 'POST', { ...body, role: 'staff', username: 'staff.retry' }, 'invite')).error.code, 'KEY_REUSED');
  assert.equal((await api('/users', 'POST', body, 'another-key')).error.code, 'EMAIL_EXISTS');
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'user.create'").get().n, 1);
  assert.equal(sqlite.prepare('SELECT identity_sub FROM users WHERE id = ?').get(created.data.id).identity_sub, null);
});

test('concurrent Admin deactivations cannot remove the last active Admin', async (t) => {
  const { api, sqlite } = setup(t);
  const results = await Promise.all([
    api('/users/u0', 'PATCH', { isActive: false }, 'lock-one'),
    api('/users/u4', 'PATCH', { role: 'staff' }, 'lock-two', 'admin-two'),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(results.find(({ status }) => status === 409).error.code, 'LAST_ADMIN');
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM users WHERE role = 'admin' AND is_active = 1").get().n, 1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'user.update'").get().n, 1);
  const lockedSubject = results[0].status === 200 ? 'demo-admin' : 'admin-two';
  assert.equal((await api('/reports/payroll?from=2026-12-20&to=2026-12-20', 'GET', undefined, undefined, lockedSubject)).status, 401);
});

test('settings and phase 3 data are limited to authenticated active Admins', async (t) => {
  const { api } = setup(t);
  assert.equal((await api('/store')).data.name, 'Neko Nail');
  const list = await api('/users?limit=1');
  assert.equal(list.data.items.length, 1);
  assert.ok(list.data.nextCursor);
  const users = await api('/users');
  assert.equal(users.data.items.find(({ id }) => id === 'u1').commissionRateBp, 1250);
  for (const route of ['/users', '/store', '/customers', '/customers/c1']) {
    assert.equal((await api(route, 'GET', undefined, undefined, null)).status, 401);
    for (const subject of ['u1', 'u2', 'demo-locked']) {
      assert.equal((await api(route, 'GET', undefined, undefined, subject)).status, 403);
    }
  }
  for (const route of ['/reports/revenue?from=2026-12-19&to=2026-12-19', '/reports/payroll?from=2026-12-19&to=2026-12-19']) {
    assert.equal((await api(route, 'GET', undefined, undefined, null)).status, 401);
    assert.equal((await api(route, 'GET', undefined, undefined, 'demo-locked')).status, 403);
    assert.equal((await api(route, 'GET', undefined, undefined, 'u1')).status, 200);
    assert.equal((await api(route + '&staffId=u2', 'GET', undefined, undefined, 'u1')).status, 403);
  }
});

test('store settings reject invalid hours and persist an audited update', async (t) => {
  const { api, sqlite } = setup(t);
  assert.equal((await api('/store', 'PATCH', { openTime: '21:00' }, 'invalid-hours')).status, 422);
  const update = await api('/store', 'PATCH', { address: 'Địa chỉ thử mới', closeTime: '21:30' }, 'store-hours');
  assert.equal(update.status, 200);
  assert.equal((await api('/store')).data.closeTime, '21:30');
  assert.equal((await api('/store', 'PATCH', { closeTime: '20:00' }, 'store-hours')).error.code, 'KEY_REUSED');
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'store.update'").get().n, 1);
});

test('a storage metadata mismatch marks the reserved image failed and keeps the bill', async (t) => {
  const { api, sqlite, images } = setup(t);
  const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
  const bill = await api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20', totalAmountVnd: 500000,
    paymentMethod: 'cash', uploadKeys: ['mismatch-image'],
  }, 'mismatch-bill');
  assert.equal(bill.status, 201);
  const image = bill.data.images[0];
  const path = '/bills/' + bill.data.id;
  const photoPath = path + '/images/' + image.id;
  images.put = async () => null;
  images.head = async () => ({
    billId: 'b1', imageId: image.id, mime: 'image/webp', size: photo.length, digest: 'unrelated',
  });
  assert.equal((await api(photoPath, 'PUT', photo, 'try-image')).error.code, 'DRIVE_DENIED');
  assert.equal((await api(path)).data.images[0].state, 'failed');
  assert.equal((await api(path + '/approve', 'POST', {}, 'cannot-approve')).error.code, 'BILL_IMAGES_NOT_READY');
  assert.equal(sqlite.prepare('SELECT count(*) n FROM bill_images WHERE bill_id = ?').get(bill.data.id).n, 1);
});

test('bill totals exclude cancellations and revenue changes only on approval', async (t) => {
  const fixture = readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8')
    .replace('410000', '500000').replace('280000', '300000').replace('190000', '200000');
  const { api, sqlite } = setup(t, { fixture });
  sqlite.exec(`UPDATE bill_images SET state = 'ready', drive_file_id = 'fake-2',
    mime_type = 'image/webp', size_bytes = 128, uploaded_at = '2026-12-19T09:00:00.000Z'
    WHERE id = 'i2'`);
  const range = '?from=2026-12-19&to=2026-12-19';
  async function check(count, amount) {
    const bills = (await api('/bills' + range)).data;
    assert.deepEqual([bills.count, bills.totalVnd], [2, 800000]);
    const report = (await api('/reports/revenue' + range)).data;
    assert.deepEqual([report.approvedCount, report.revenueVnd], [count, amount]);
  }
  await check(1, 500000);
  assert.equal((await api('/bills/b2/approve', 'POST', {}, 'approve-b2')).status, 200);
  await check(2, 800000);
});
