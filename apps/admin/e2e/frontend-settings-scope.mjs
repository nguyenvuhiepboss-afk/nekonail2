import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const staff = [
  { id: 'u1', role: 'staff', fullName: 'Nhân viên Linh', isActive: true },
  { id: 'u2', role: 'staff', fullName: 'Nhân viên Mai', isActive: true },
];
const admin = { id: 'u0', role: 'admin', fullName: 'Quản trị', isActive: true };
const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await vite.listen();
try {
  const { port } = vite.httpServer.address();
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const [index, viewer] of [...staff, admin].entries()) {
      const width = index === 0 ? 320 : 1280;
      const page = await browser.newPage({ viewport: { width, height: 768 } });
      try {
        await checkSettings(page, base, viewer);
        console.log(`Đạt: ${viewer.fullName} (${width}px)`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  await vite.close();
}

async function checkSettings(page, base, viewer) {
  page.setDefaultTimeout(5000);
  const isStaff = viewer.role === 'staff';
  const adminRequests = [];
  const passwordRequests = [];
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  // Đi vào App bằng phiên giả lập trong khi bước tích hợp đăng nhập nhân viên chưa hoàn tất.
  await page.route('**/src/main.tsx', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import App from '/src/App.tsx';
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App, {
        data: { appointments: [], bills: [], customers: [] },
        live: { actions: {}, staff: [] },
        session: {
          user: ${JSON.stringify(viewer)},
          signal: new AbortController().signal,
          logout() { location.replace('/login'); },
          revoke(error) { throw error; },
        },
      }));
    `,
  }));
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    if (pathname === '/api/auth/password') {
      passwordRequests.push({ method: request.method(), search, body: request.postDataJSON() });
      return passwordRequests.length === 1
        ? route.fulfill({ status: 422, json: { error: { code: 'INVALID_CURRENT_PASSWORD' } } })
        : route.fulfill({ json: { data: { authenticated: false } } });
    }
    if (pathname === '/api/store' || pathname.startsWith('/api/users')) {
      adminRequests.push(pathname);
      if (isStaff) return route.fulfill({ status: 403 });
      const data = pathname === '/api/store'
        ? { name: 'Neko thử nghiệm', address: 'Địa chỉ thử nghiệm', openTime: '09:00', closeTime: '20:00' }
        : { items: [admin, ...staff], nextCursor: null };
      return route.fulfill({ json: { data } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.route('**/login*', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<h1>Đăng nhập</h1>',
  }));

  const nav = page.getByRole('navigation').filter({ visible: true });
  const panel = page.getByRole('region', { name: 'Cài đặt', exact: true });
  const passwordLabel = isStaff ? 'Đặt lại mật khẩu' : 'Đổi mật khẩu';
  const password = panel.getByRole('button', { name: passwordLabel, exact: true });
  await page.goto(base);
  await nav.getByRole('button', { name: 'Cài đặt', exact: true }).click();

  if (isStaff) {
    await password.waitFor();
    assert.equal(await panel.getByRole('button').count(), 1);
    assert.deepEqual(adminRequests, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    const other = staff.find(({ id }) => id !== viewer.id);
    await page.goto(`${base}/settings/users/${other.id}/commissions?userId=${other.id}`);
    await page.waitForURL(base + '/settings');
    await password.waitFor();
    assert.equal(await panel.getByRole('heading', { level: 2 }).count(), 0);
    assert.deepEqual(adminRequests, []);

    const logout = page.getByRole('button', { name: 'Đăng xuất', exact: true });
    await logout.waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Đăng xuất' }).count(), 0);

    await password.press('Enter');
    const dialog = page.getByRole('dialog', { name: passwordLabel });
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await password.evaluate((button) => button === document.activeElement), true);
    await password.click();

    const current = dialog.getByLabel('Mật khẩu hiện tại', { exact: true });
    const next = dialog.getByLabel('Mật khẩu mới', { exact: true });
    const confirmation = dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true });
    const save = dialog.getByRole('button', { name: 'Lưu mật khẩu mới' });
    const correct = 'mat-khau-hien-tai-thu-nghiem';
    const wrong = 'mat-khau-khong-dung-thu-nghiem';
    const replacement = 'mat-khau-moi-thu-nghiem';
    await current.fill(wrong);
    await next.fill(replacement);
    await confirmation.fill(wrong);
    await save.click();
    await dialog.getByRole('alert').getByText('Hai ô mật khẩu mới chưa khớp.').waitFor();
    assert.equal(passwordRequests.length, 0);

    await confirmation.fill(replacement);
    await save.click();
    await dialog.getByRole('alert').getByText('Mật khẩu hiện tại không đúng.').waitFor();
    await current.fill(correct);
    await save.click();
    await page.waitForURL(base + '/login?reason=password-changed');
    assert.deepEqual(passwordRequests, [wrong, correct].map((currentPassword) => ({
      method: 'POST',
      search: '',
      body: { currentPassword, newPassword: replacement },
    })));
    assert.deepEqual(adminRequests, []);
  } else {
    await password.waitFor();
    await panel.getByText('Neko thử nghiệm', { exact: true }).waitFor();
    await panel.getByRole('heading', { name: 'Hoa hồng nhân viên' }).waitFor();
    await panel.getByRole('heading', { name: 'Tài khoản & phân quyền' }).waitFor();
    await panel.getByRole('heading', { name: 'Quyền theo vai trò' }).waitFor();
    await panel.getByRole('button', { name: 'Đăng xuất', exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await page.getByRole('dialog', { name: 'Tạo tài khoản' }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(adminRequests.sort(), ['/api/store', '/api/users']);
    await page.goto(base + '/settings');
    await panel.getByRole('heading', { name: 'Tài khoản & phân quyền' }).waitFor();
    await nav.getByRole('button', { name: 'Hôm nay', exact: true }).click();
    await page.waitForURL(base + '/');
  }
  assert.deepEqual(errors, []);
}
