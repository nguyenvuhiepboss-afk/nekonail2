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

test('account creation omits blank email and phoneRaw and preserves server validation errors', async (t) => {
  const { normalizeAccountDraft, saveAccount } = await import('./adminApi.ts');
  const signal = new AbortController().signal;

  assert.deepEqual(
    normalizeAccountDraft({
      fullName: '  Nhân viên A  ',
      role: 'staff',
      phoneRaw: '  0901 234 567  ',
      email: '   ',
    }),
    { fullName: 'Nhân viên A', role: 'staff', phoneRaw: '0901 234 567' },
  );
  assert.equal(
    Object.hasOwn(
      normalizeAccountDraft({
        fullName: 'Nhân viên A',
        role: 'staff',
        phoneRaw: '0901234567',
        email: '',
      }),
      'email',
    ),
    false,
  );
  assert.deepEqual(
    normalizeAccountDraft({
      fullName: '  Quản trị B  ',
      role: 'admin',
      phoneRaw: '  ',
      email: '  admin2@example.invalid  ',
    }),
    { fullName: 'Quản trị B', role: 'admin', email: 'admin2@example.invalid' },
  );

  const calls = [];
  let nextResponse = json({
    id: 'u-staff',
    fullName: 'Nhân viên A',
    email: null,
    phoneRaw: '0901 234 567',
    role: 'staff',
    isActive: true,
  });
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push({ path, options });
    return nextResponse;
  });

  await saveAccount(
    { fullName: 'Nhân viên A', role: 'staff', phoneRaw: '0901 234 567', email: '   ' },
    'acct-key-1',
    signal,
  );
  const staffBody = JSON.parse(calls[0].options.body);
  assert.equal(calls[0].path, '/api/users');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['Idempotency-Key'], 'acct-key-1');
  assert.deepEqual(staffBody, {
    fullName: 'Nhân viên A',
    role: 'staff',
    phoneRaw: '0901 234 567',
  });
  assert.equal(Object.hasOwn(staffBody, 'email'), false);

  nextResponse = Response.json(
    {
      error: {
        code: 'VALIDATION',
        message: 'Cần email hợp lệ cho tài khoản quản trị.',
        fields: { email: 'Cần email hợp lệ cho tài khoản quản trị.' },
      },
    },
    { status: 422 },
  );
  await assert.rejects(
    saveAccount({ fullName: 'Quản trị lỗi', role: 'admin', email: '' }, 'acct-key-2', signal),
    (error) =>
      error instanceof ApiError &&
      error.status === 422 &&
      error.code === 'VALIDATION' &&
      error.fields?.email === 'Cần email hợp lệ cho tài khoản quản trị.',
  );
  const adminBody = JSON.parse(calls[1].options.body);
  assert.equal(Object.hasOwn(adminBody, 'email'), false);
  assert.equal(Object.hasOwn(adminBody, 'phoneRaw'), false);
});
