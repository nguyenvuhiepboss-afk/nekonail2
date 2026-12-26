import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, getAdmin, getBill, getWorkspace } from './adminApi.ts';

const admin = {
  id: 'u0',
  fullName: 'Admin Mẫu',
  email: 'admin@example.invalid',
  role: 'admin',
  isActive: true,
};
const requestId = '10000000-1000-4000-8000-100000000001';
const json = (data) => Response.json({ data });

test('admin requests use same-origin session and never follow an authentication redirect', async (t) => {
  const { signal } = new AbortController();
  let response = json(admin);
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(path, '/api/me');
    assert.equal(options.signal, signal);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest');
    return response;
  });

  assert.deepEqual(await getAdmin(signal), admin);
  response = { type: 'opaqueredirect' };
  await assert.rejects(getAdmin(signal), { status: 401 });
  response = new Response(null, {
    status: 403,
    headers: { 'X-Request-ID': requestId },
  });
  await assert.rejects(getAdmin(signal), { status: 403, requestId });
  response = json({ ...admin, role: 'staff' });
  await assert.rejects(getAdmin(signal), { status: 403 });
  response = json({ ...admin, isActive: false });
  await assert.rejects(getAdmin(signal), { status: 403 });
  response = new Response('<html>Login</html>', {
    headers: { 'Content-Type': 'text/html', 'X-Request-ID': requestId },
  });
  await assert.rejects(getAdmin(signal), { status: 502, requestId });
});

test('workspace follows both list cursors and keeps customers distinct by ID', async (t) => {
  const a = { id: 'c1', fullName: 'Mẫu', phoneRaw: '000 000 0001' };
  const b = { id: 'c2', fullName: 'Mẫu', phoneRaw: '000 000 0002' };
  const latest = { id: 'latest', customer: b };
  const oldest = { id: 'oldest', customer: a };
  const currentBill = { id: 'b2', customer: b };
  const previousBill = { id: 'b1', customer: a };
  const pages = new Map([
    [
      '/api/appointments?limit=100',
      { items: [latest], nextCursor: 'schedule=2' },
    ],
    [
      '/api/appointments?limit=100&cursor=schedule%3D2',
      { items: [oldest], nextCursor: null },
    ],
    ['/api/bills?limit=100', { items: [currentBill], nextCursor: 'bill=2' }],
    [
      '/api/bills?limit=100&cursor=bill%3D2',
      { items: [previousBill], nextCursor: null },
    ],
  ]);
  t.mock.method(globalThis, 'fetch', async (path) => {
    assert.ok(pages.has(path), path);
    return json(pages.get(path));
  });

  const { appointments, bills, customers } = await getWorkspace(
    new AbortController().signal,
  );
  assert.deepEqual(appointments, [oldest, latest]);
  assert.deepEqual(bills, [currentBill, previousBill]);
  assert.deepEqual(new Set(customers), new Set([a, b]));
});

test('a repeated list cursor fails instead of accepting partial data or looping', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) =>
    json({
      items: [],
      nextCursor: path.startsWith('/api/bills') ? 'same' : null,
    }),
  );

  await assert.rejects(getWorkspace(new AbortController().signal), {
    status: 502,
  });
});

test('bill details use a distinct authenticated request and preserve its error code', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(null, {
        status: 404,
        headers: { 'X-Request-ID': requestId },
      }),
  );
  const { signal } = new AbortController();
  await assert.rejects(
    getBill('bill_1', signal),
    (error) =>
      error instanceof ApiError &&
      error.status === 404 &&
      error.requestId === requestId,
  );
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/bills/bill_1');
});

test('writes send stable request keys, JSON fields and binary image bodies', async (t) => {
  const { saveAppointment, uploadBillImage } = await import('./adminApi.ts');
  const signal = new AbortController().signal;
  const draft = { fullName: 'Khách mẫu', depositVnd: 5000 };
  const file = new Blob(['sample'], { type: 'image/webp' });
  const calls = t.mock.method(globalThis, 'fetch', async () =>
    json({ id: 'a1' }),
  );
  await saveAppointment(draft, 'test-key', signal);
  await saveAppointment(draft, 'test-key', signal);
  await uploadBillImage('b1', 'i1', file, 'upload-key', signal);
  const [[path, first], [, retry], [imagePath, upload]] = calls.mock.calls.map(
    ({ arguments: args }) => args,
  );
  assert.equal(path, '/api/appointments');
  assert.equal(first.method, 'POST');
  assert.equal(
    first.headers['Idempotency-Key'],
    retry.headers['Idempotency-Key'],
  );
  assert.equal(first.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(first.body), draft);
  assert.equal(imagePath, '/api/bills/b1/images/i1');
  assert.equal(upload.method, 'PUT');
  assert.equal(upload.headers['Idempotency-Key'], 'upload-key');
  assert.equal(upload.headers['Content-Type'], 'image/webp');
  assert.equal(upload.body, file);
});

test('API errors retain conflict targets and validation fields', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json(
      {
        error: {
          code: 'CUSTOMER_CONFIRM',
          customerId: 'c1',
          fields: { phoneRaw: 'Chọn hồ sơ hiện có.' },
        },
      },
      { status: 409 },
    ),
  );
  await assert.rejects(getBill('b1', new AbortController().signal), {
    status: 409,
    code: 'CUSTOMER_CONFIRM',
    customerId: 'c1',
    fields: { phoneRaw: 'Chọn hồ sơ hiện có.' },
  });
});

test('session user accepts active staff with null email and rejects locked accounts', async (t) => {
  const { getSessionUser } = await import('./adminApi.ts');
  const signal = new AbortController().signal;
  const staff = { id: 'u1', fullName: 'Linh', email: null, role: 'staff', isActive: true };
  let response = json(staff);
  t.mock.method(globalThis, 'fetch', async () => response);
  assert.deepEqual(await getSessionUser(signal), staff);
  response = json({ ...staff, isActive: false });
  await assert.rejects(getSessionUser(signal), { status: 403 });
});

test('cancelBill sends optional reason with Idempotency-Key and getBills/getCustomersPage send filters', async (t) => {
  const { cancelBill, getBills, getCustomersPage } = await import('./adminApi.ts');
  const signal = new AbortController().signal;
  const calls = t.mock.method(globalThis, 'fetch', async (path) => {
    if (path.startsWith('/api/bills/')) return json({ id: 'b1', status: 'cancelled' });
    if (path.startsWith('/api/bills?')) return json({ items: [{ id: 'b3', status: 'cancelled' }], nextCursor: null });
    return json({ items: [{ id: 'c1' }], nextCursor: 'next-c1' });
  });

  await cancelBill('b1', 'Nhập nhầm tiền', 'cancel-key', signal);
  await cancelBill('b2', '   ', 'cancel-empty', signal);
  const cancelled = await getBills({ status: 'cancelled', from: '2026-12-01' }, signal);
  const page = await getCustomersPage('linh', 'prev-cursor', signal);
  assert.equal(cancelled.length, 1);
  assert.equal(page.nextCursor, 'next-c1');

  const [[cancelPath, cancelInit], [emptyPath, emptyInit], [billsPath], [customersPath]] = calls.mock.calls.map(({ arguments: args }) => args);
  assert.equal(cancelPath, '/api/bills/b1/cancel');
  assert.equal(cancelInit.method, 'POST');
  assert.equal(cancelInit.headers['Idempotency-Key'], 'cancel-key');
  assert.deepEqual(JSON.parse(cancelInit.body), { reason: 'Nhập nhầm tiền' });
  assert.equal(emptyPath, '/api/bills/b2/cancel');
  assert.deepEqual(JSON.parse(emptyInit.body), {});
  const billParams = new URLSearchParams(billsPath.split('?')[1]);
  assert.equal(billParams.get('status'), 'cancelled');
  assert.equal(billParams.get('from'), '2026-12-01');
  const params = new URLSearchParams(customersPath.split('?')[1]);
  assert.equal(params.get('limit'), '10');
  assert.equal(params.get('q'), 'linh');
  assert.equal(params.get('cursor'), 'prev-cursor');
});

test('resetStaffPassword sends POST with Idempotency-Key and optional username', async (t) => {
  const { resetStaffPassword } = await import('./adminApi.ts');
  const signal = new AbortController().signal;
  const calls = t.mock.method(globalThis, 'fetch', async () =>
    json({ id: 'u1', role: 'staff', username: 'linh.nail', hasLogin: true }),
  );
  const result = await resetStaffPassword('u1', 'reset-key-1', signal, 'linh.nail');
  await resetStaffPassword('u1', 'reset-key-2', signal);
  assert.equal(result.hasLogin, true);
  const [[path, init], [, secondInit]] = calls.mock.calls.map(({ arguments: args }) => args);
  assert.equal(path, '/api/users/u1/reset-password');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Idempotency-Key'], 'reset-key-1');
  assert.deepEqual(JSON.parse(init.body), { username: 'linh.nail' });
  assert.deepEqual(JSON.parse(secondInit.body), {});
});
