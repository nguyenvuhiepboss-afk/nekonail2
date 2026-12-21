import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const viewers = [
  { id: 'u1', role: 'staff', fullName: 'Linh', revenue: 410000, netVnd: 51250 },
  { id: 'u2', role: 'staff', fullName: 'Mai', revenue: 300000, netVnd: 45000 },
  { id: 'u0', role: 'admin', fullName: 'Quản trị', revenue: 710000 },
];
const day = '2026-12-19';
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
    for (const [index, viewer] of viewers.entries()) {
      const viewport = { width: index === 0 ? 320 : 1280, height: 840 };
      const page = await browser.newPage({ viewport });
      try {
        await checkReports(page, base, viewer);
        console.log(`${viewer.fullName} (${viewport.width}px): báo cáo theo vai trò`);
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

async function checkReports(page, base, viewer) {
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(day + 'T05:00:00Z'));
  const isStaff = viewer.role === 'staff';
  let revenueAvailable = true;
  const customerRequests = [];
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  // Mount the real workspace with an authenticated identity. The server still gates staff sign-in.
  await page.route('**/src/main.tsx', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import App from '/src/App.tsx';
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App, {
        data: { appointments: [], bills: [], customers: [] },
        session: {
          user: { ...${JSON.stringify(viewer)}, isActive: true },
          logout() {},
          signal: new AbortController().signal,
          revoke(error) { throw error; },
        },
      }));
    `,
  }));
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/reports/revenue') {
      if (!revenueAvailable) return route.fulfill({ status: 404 });
      return route.fulfill({ json: { data: {
        revenueVnd: viewer.revenue,
        approvedCount: isStaff ? 1 : 2,
        cashVnd: viewer.revenue,
        bankTransferVnd: 0,
      } } });
    }
    if (pathname === '/api/reports/payroll') {
      const people = isStaff ? [viewer] : viewers.filter((user) => user.role === 'staff');
      const items = people.map(({ id, fullName, netVnd }) => ({
        id, staffId: id, staffName: fullName, rateBp: 1500, billCount: 1,
        baseVnd: 0, commissionVnd: netVnd, penaltyVnd: 0, netVnd,
      }));
      return route.fulfill({ json: { data: { items, nextCursor: null } } });
    }
    if (pathname.startsWith('/api/customers')) {
      customerRequests.push(pathname);
      return route.fulfill({
        status: isStaff ? 403 : 200,
        json: { data: { items: [], nextCursor: null } },
      });
    }
    return route.fulfill({ status: 404 });
  });

  await page.goto(base);
  await page.getByRole('navigation').filter({ visible: true })
    .getByRole('button', { name: 'Báo cáo', exact: true }).click();
  const tabs = page.getByRole('tab');
  assert.deepEqual(await tabs.allTextContents(), isStaff
    ? ['Doanh số', 'Lương nhân viên']
    : ['Doanh số', 'Lương nhân viên', 'Khách hàng']);
  const sales = page.getByRole('tab', { name: 'Doanh số' });
  const payroll = page.getByRole('tab', { name: 'Lương nhân viên' });
  const customers = page.getByRole('tab', { name: 'Khách hàng' });
  const formatted = (amount) => new Intl.NumberFormat('vi-VN').format(amount) + 'đ';
  const checkSales = () => page.locator('#sales-panel .metric').first()
    .getByText(formatted(viewer.revenue), { exact: true }).waitFor();
  await checkSales();

  await sales.press('End');
  assert.equal(await page.evaluate(() => document.activeElement.id),
    isStaff ? 'report-tab-payroll' : 'report-tab-customers');
  if (isStaff) {
    const rows = page.getByRole('rowheader');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
    assert.match(await rows.first().textContent(), new RegExp(viewer.fullName));
    await page.locator('.payroll-summary').getByText(formatted(viewer.netVnd)).waitFor();
    await payroll.press('ArrowRight');
    assert.equal(await sales.getAttribute('aria-selected'), 'true');
  } else {
    await page.getByText('Không tìm thấy khách hàng').waitFor();
    assert.equal(new URL(page.url()).pathname, '/reports/customers');
    await payroll.click();
    await page.getByRole('rowheader', { name: /Mai/ }).waitFor();
    assert.equal(await page.getByRole('rowheader').count(), 2);
  }

  await page.goto(base + '/reports/customers');
  if (isStaff) {
    await checkSales();
    assert.equal(await sales.getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#customers-panel').count(), 0);
    assert.equal(new URL(page.url()).pathname, '/reports');
    assert.deepEqual(customerRequests, []);
    revenueAvailable = false;
    await page.getByRole('button', { name: 'Theo tháng' }).click();
    await page.getByText('Báo cáo doanh số chưa khả dụng trong môi trường này.').waitFor();
  } else {
    await page.getByText('Không tìm thấy khách hàng').waitFor();
    assert.equal(await customers.getAttribute('aria-selected'), 'true');
    assert.ok(customerRequests.includes('/api/customers'));
    await page.getByRole('navigation').filter({ visible: true })
      .getByRole('button', { name: 'Hôm nay', exact: true }).click();
    await page.waitForURL(base + '/');
  }
  assert.deepEqual(pageErrors, []);
}
