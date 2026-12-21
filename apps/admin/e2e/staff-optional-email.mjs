import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = new URL(process.env.AUTH_E2E_URL ?? 'https://127.0.0.1:8788');
assert.equal(base.protocol, 'https:', 'Use a local HTTPS Pages instance');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use an isolated local D1 fixture');

const username = process.env.AUTH_E2E_USERNAME;
const passwordFile = process.env.AUTH_E2E_PASSWORD_FILE;
assert.ok(username && passwordFile, 'Set AUTH_E2E_USERNAME and AUTH_E2E_PASSWORD_FILE for the local fixture');
if (process.platform !== 'win32' && process.env.AUTH_E2E_STRICT_FILE_MODE !== '0') {
  const info = await stat(passwordFile);
  assert.equal(info.mode & 0o077, 0, 'AUTH_E2E_PASSWORD_FILE must have 0600 permissions');
}
const password = (await readFile(passwordFile, 'utf8')).replace(/\r?\n$/, '');
assert.ok(password.length > 0, 'AUTH_E2E_PASSWORD_FILE must not be empty');

const expectedAdminEmail = process.env.AUTH_E2E_EXPECTED_EMAIL ?? 'admin@example.invalid';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const errors = [];

const navButtons = [
  ['Hôm nay', 'Hôm nay tại Neko'],
  ['Lịch hẹn', 'Lịch của khách'],
  ['Bill', 'Bill khách hàng'],
  ['Báo cáo', 'Doanh số & lương'],
  ['Cài đặt', 'Cài đặt'],
];

async function readUsersResponse(page, trigger) {
  const responsePromise = page.waitForResponse(
    (res) => new URL(res.url()).pathname === '/api/users' && res.request().method() === 'GET',
  );
  await trigger();
  const response = await responsePromise;
  assert.equal(response.status(), 200);
  const body = await response.json();
  return body.data.items;
}

async function openSettings(page, mobile = true) {
  const nav = page.locator(mobile ? '.bottom-nav' : '.side-nav');
  return readUsersResponse(page, () => nav.getByRole('button', { name: 'Cài đặt', exact: true }).tap());
}

async function postUserRaw(page, payload) {
  const key = randomUUID();
  return page.evaluate(async ({ body, idempotencyKey }) => {
    const response = await fetch('/api/users', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      json: await response.json().catch(() => null),
    };
  }, { body: payload, idempotencyKey: key });
}

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: true,
    reducedMotion: 'reduce',
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on('pageerror', (err) => errors.push(err.message));

    const postAttempts = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname === '/api/users' && req.method() === 'POST') {
        postAttempts.push(req.postDataJSON());
      }
    });

    // 1. Existing admin signs in with username + password and retains full permissions.
    await page.goto(base.href);
    await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
    await page.getByLabel('Tên đăng nhập').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByLabel('Mật khẩu', { exact: true }).press('Enter');
    await page.getByRole('heading', { name: 'Hôm nay tại Neko', exact: true }).waitFor();

    const sessionCookie = (await context.cookies(base.origin)).find((c) => c.name === '__Host-neko_admin');
    assert.ok(sessionCookie?.httpOnly && sessionCookie.secure && sessionCookie.sameSite === 'Lax');

    const me = await page.evaluate(async () => {
      const response = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      return { status: response.status, json: await response.json() };
    });
    assert.equal(me.status, 200);
    assert.equal(me.json.data.role, 'admin');
    assert.equal(me.json.data.isActive, true);
    assert.equal(me.json.data.email, expectedAdminEmail);

    const mobileNav = page.locator('.bottom-nav');
    for (const [label, heading] of navButtons) {
      await mobileNav.getByRole('button', { name: label, exact: true }).tap();
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    }

    // Existing fixture accounts remain intact in Settings.
    const existingAdminRow = page.locator('.account-row').filter({ hasText: 'Admin Mẫu' });
    await existingAdminRow.getByText(`${expectedAdminEmail} · Hoạt động`).waitFor();
    const existingStaffRow = page.locator('.account-row').filter({ hasText: 'Linh' });
    await existingStaffRow.getByText('linh@example.invalid · Hoạt động').waitFor();
    assert.equal(await existingStaffRow.locator('.pill').textContent(), 'Nhân viên');

    // 2. Create staff with ONLY name + phone (no email), verify response & UI, then reload.
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    const dialog = page.getByRole('dialog', { name: 'Tạo tài khoản' });
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel('Vai trò').inputValue(), 'staff');
    assert.equal(await dialog.getByLabel('Email đăng nhập').inputValue(), '');

    await dialog.getByLabel('Tên người dùng').fill('Nhân viên E2E Một');
    await dialog.getByLabel('Số điện thoại').fill('0901 234 567');

    const staffCreateResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/users' && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    const staffCreateRes = await staffCreateResPromise;
    assert.equal(staffCreateRes.status(), 201);
    const staffCreated = (await staffCreateRes.json()).data;
    assert.equal(staffCreated.fullName, 'Nhân viên E2E Một');
    assert.equal(staffCreated.role, 'staff');
    assert.equal(staffCreated.email, null);
    assert.equal(staffCreated.phoneRaw, '0901 234 567');
    assert.equal(Object.hasOwn(postAttempts[0], 'email'), false);

    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Đã cấp quyền nội bộ cho tài khoản.', { exact: true }).waitFor();
    const staffRow1 = page.locator('.account-row').filter({ hasText: 'Nhân viên E2E Một' });
    await staffRow1.getByText('0901 234 567 · Hoạt động').waitFor();
    const staffRow1Text = (await staffRow1.textContent()) ?? '';
    assert.equal(staffRow1Text.includes('@'), false);
    assert.equal(staffRow1Text.includes('null'), false);

    // Reload and confirm staff profile persisted with empty email.
    await page.reload();
    const usersAfterStaff = await openSettings(page, true);
    const persistedStaff1 = usersAfterStaff.find((u) => u.id === staffCreated.id);
    assert.ok(persistedStaff1);
    assert.equal(persistedStaff1.email, null);
    assert.equal(persistedStaff1.phoneRaw, '0901 234 567');
    assert.equal(persistedStaff1.role, 'staff');
    await page.locator('.account-row').filter({ hasText: 'Nhân viên E2E Một' })
      .getByText('0901 234 567 · Hoạt động').waitFor();

    // Create a second staff account without email to confirm multiple NULL emails succeed on D1.
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    await dialog.waitFor();
    await dialog.getByLabel('Tên người dùng').fill('Nhân viên E2E Hai');
    await dialog.getByLabel('Số điện thoại').fill('0902 345 678');
    const staff2ResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/users' && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    const staff2Res = await staff2ResPromise;
    assert.equal(staff2Res.status(), 201);
    assert.equal((await staff2Res.json()).data.email, null);
    await dialog.waitFor({ state: 'hidden' });

    // Duplicate normalized phone (+84 vs 0) fails cleanly with server 409 error alert.
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    await dialog.waitFor();
    await dialog.getByLabel('Tên người dùng').fill('Nhân viên Trùng SĐT');
    await dialog.getByLabel('Số điện thoại').fill('+84901234567');
    const dupResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/users' && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    assert.equal((await dupResPromise).status(), 409);
    await dialog.getByRole('alert').waitFor();

    // 3. Admin creation rejects missing or invalid email (UI + API), accepts valid email.
    await dialog.getByLabel('Vai trò').selectOption('admin');
    await dialog.getByLabel('Tên người dùng').fill('Quản trị E2E Mới');
    await dialog.getByLabel('Số điện thoại').fill('');
    await dialog.getByLabel('Email đăng nhập').fill('');
    const postsBeforeInvalidAdmin = postAttempts.length;

    // Missing email on admin
    await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    await dialog.getByRole('alert').filter({ hasText: 'Nhập email hợp lệ cho tài khoản quản trị.' }).waitFor();
    assert.equal(postAttempts.length, postsBeforeInvalidAdmin);

    // Invalid email formats on admin
    for (const badEmail of ['khong-hop-le', 'admin@', '@example.invalid']) {
      await dialog.getByLabel('Email đăng nhập').fill(badEmail);
      await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
      await dialog.getByRole('alert').filter({ hasText: 'Nhập email hợp lệ cho tài khoản quản trị.' }).waitFor();
      assert.equal(postAttempts.length, postsBeforeInvalidAdmin);
    }

    // Direct API check ensures backend also rejects missing, blank, and malformed admin emails.
    for (const badPayload of [
      { fullName: 'API Admin thiếu email', role: 'admin' },
      { fullName: 'API Admin email rỗng', email: '   ', role: 'admin' },
      { fullName: 'API Admin email sai', email: 'sai-dinh-dang', role: 'admin' },
    ]) {
      const apiReject = await postUserRaw(page, badPayload);
      assert.equal(apiReject.status, 422);
      assert.equal(apiReject.json?.error?.code, 'VALIDATION');
      assert.ok(apiReject.json?.error?.fields?.email);
    }

    // Valid admin email is accepted and persisted across reload.
    await dialog.getByLabel('Email đăng nhập').fill('quantri-e2e@example.invalid');
    const adminCreateResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/users' && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
    const adminCreateRes = await adminCreateResPromise;
    assert.equal(adminCreateRes.status(), 201);
    const adminCreated = (await adminCreateRes.json()).data;
    assert.equal(adminCreated.role, 'admin');
    assert.equal(adminCreated.email, 'quantri-e2e@example.invalid');
    assert.equal(adminCreated.phoneRaw, null);
    await dialog.waitFor({ state: 'hidden' });

    await page.reload();
    const usersAfterAdmin = await openSettings(page, true);
    const persistedAdmin = usersAfterAdmin.find((u) => u.id === adminCreated.id);
    assert.ok(persistedAdmin);
    assert.equal(persistedAdmin.email, 'quantri-e2e@example.invalid');
    assert.equal(persistedAdmin.role, 'admin');
    assert.equal(usersAfterAdmin.some((u) => u.fullName.startsWith('API Admin')), false);
    await page.locator('.account-row').filter({ hasText: 'Quản trị E2E Mới' })
      .getByText('quantri-e2e@example.invalid · Hoạt động').waitFor();

    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      true,
    );
    assert.deepEqual(errors, []);
    console.log('PASS staff-optional-email E2E: existing login/permissions, staff without email + reload, admin validation + reload');
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
