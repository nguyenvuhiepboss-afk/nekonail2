import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const day = '2026-12-19';
const viewers = [
  { id: 'u1', role: 'staff', fullName: 'Linh', isActive: true },
  { id: 'u2', role: 'staff', fullName: 'Mai', isActive: true },
  { id: 'u0', role: 'admin', fullName: 'Quản trị', isActive: true },
];
const bills = [
  makeBill('b1', viewers[0], day, 410000),
  makeBill('b2', viewers[1], day, 300000),
  makeBill('b3', viewers[0], '2026-12-20', 220000),
  makeBill('b4', viewers[1], '2026-12-20', 500000),
  makeBill('b5', viewers[0], day, 150000, 'pending'),
  makeBill('b6', viewers[1], day, 280000, 'pending'),
  makeBill('b7', viewers[0], '2026-11-30', 90000),
];
const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await vite.listen();
try {
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const viewer of viewers) {
      const viewport = { width: viewer.id === 'u1' ? 320 : 1280, height: 840 };
      const page = await browser.newPage({ viewport });
      try {
        await checkBills(page, base, viewer);
        console.log(`${viewer.fullName} (${viewport.width}px): tổng và chi tiết theo khoảng ngày`);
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

function makeBill(id, viewer, businessDate, totalAmountVnd, status = 'approved') {
  return {
    id, billCode: id.toUpperCase(), staffId: viewer.id, staffName: viewer.fullName,
    businessDate, createdAt: businessDate + 'T03:00:00Z',
    totalAmountVnd, status, paymentMethod: 'cash', images: [],
    customer: { id: 'c1', fullName: 'Khách mẫu', phoneRaw: '093xxx8907' },
  };
}

async function checkBills(page, base, viewer) {
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(day + 'T05:00:00Z'));
  const isStaff = viewer.role === 'staff';
  const scoped = isStaff ? bills.filter((bill) => bill.staffId === viewer.id) : bills;
  const today = {
    date: day, revenueVnd: { u1: 410000, u2: 300000, u0: 710000 }[viewer.id],
    approvedCount: isStaff ? 1 : 2, activeCount: 0, upcomingCount: 0,
    pendingCount: 0, pendingBills: [], upcomingAppointments: [],
  };
  const pageErrors = [];
  const requests = [];
  const view = page.locator('#page-bills');
  const total = (amount) => view.locator('.bill-summary').getByText(amount, { exact: true });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // The D1 repository is tested separately. Mount an authenticated workspace
  // while staff sign-in and the API entry point are being integrated.
  await page.route('**/src/main.tsx', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import App from '/src/App.tsx';
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App, {
        data: {
          appointments: [], bills: ${JSON.stringify(isStaff ? [] : bills)},
          customers: [], today: ${JSON.stringify(today)},
        },
        session: {
          user: ${JSON.stringify(viewer)},
          logout() {},
          signal: new AbortController().signal,
          revoke(error) { throw error; },
        },
      }));
    `,
  }));
  await page.route(/\/api\/bills(?:[/?]|$)/, (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname !== '/api/bills') {
      const bill = scoped.find(({ id }) => pathname === '/api/bills/' + id);
      return bill ? route.fulfill({ json: { data: bill } }) : route.fulfill({ status: 404 });
    }
    requests.push(Object.fromEntries(searchParams));
    const from = searchParams.get('from') ?? '';
    const to = searchParams.get('to') ?? '9999-12-31';
    const status = searchParams.get('status');
    const cursor = Number(searchParams.get('cursor') ?? 0);
    const rows = scoped.filter((bill) => bill.businessDate >= from && bill.businessDate <= to
      && (status === 'all' || status === bill.status));
    return route.fulfill({ json: { data: {
      items: rows.slice(cursor, cursor + 1),
      nextCursor: cursor + 1 < rows.length ? String(cursor + 1) : null,
      count: rows.length,
      totalVnd: rows.reduce((sum, bill) => sum + bill.totalAmountVnd, 0),
    } } });
  });

  await page.goto(base);
  const revenueMetric = page.locator('#page-home .metric').filter({
    hasText: isStaff ? 'Doanh thu của tôi hôm nay' : 'Doanh thu hôm nay',
  });
  await revenueMetric.getByText({ u1: '410.000đ', u2: '300.000đ', u0: '710.000đ' }[viewer.id], {
    exact: true,
  }).waitFor();
  await page.getByRole('navigation').filter({ visible: true })
    .getByRole('button', { name: 'Bill', exact: true }).click();
  const staffFilter = view.getByRole('combobox', { name: 'Nhân viên làm' });
  const byStatus = view.getByRole('group', { name: 'Lọc bill theo trạng thái' });
  const byPeriod = view.getByRole('group', { name: 'Lọc bill theo thời gian' });
  if (!isStaff) {
    await total('1.140.000đ').waitFor();
    await staffFilter.selectOption('u2');
    await total('580.000đ').waitFor();
    assert.equal(await view.locator('.bill-card').count(), 2);
    assert.deepEqual(requests, []);
  } else {
    assert.equal(await staffFilter.count(), 0, 'Không có bộ lọc sang nhân viên khác');
    const isLinh = viewer.id === 'u1';
    await total(isLinh ? '560.000đ' : '580.000đ').waitFor();
    await byStatus.getByRole('button', { name: 'Đã duyệt' }).click();
    await total(isLinh ? '410.000đ' : '300.000đ').waitFor();
    await view.getByLabel('Chọn ngày').fill('2026-12-20');
    await total(isLinh ? '220.000đ' : '500.000đ').waitFor();
    await view.getByRole('button', { name: isLinh ? /B3 ·/ : /B4 ·/ }).click();
    const detail = page.getByRole('dialog');
    await detail.getByText(isLinh ? '220.000đ' : '500.000đ', { exact: true }).waitFor();
    await detail.getByText('093xxx8907', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
    await byPeriod.getByRole('button', { name: 'Tuần', exact: true }).click();
    await total(isLinh ? '630.000đ' : '800.000đ').waitFor();
    assert.equal(await view.locator('.bill-summary .pill').textContent(), '2 bill');
    assert.equal(await view.locator('.bill-card').count(), 1);
    await view.getByRole('button', { name: 'Trang sau', exact: true }).click();
    await view.getByRole('button', { name: isLinh ? /B3 ·/ : /B4 ·/ }).waitFor();
    await total(isLinh ? '630.000đ' : '800.000đ').waitFor();
    await view.getByRole('button', { name: 'Trang trước', exact: true }).click();
    await view.getByRole('button', { name: isLinh ? /B1 ·/ : /B2 ·/ }).waitFor();
    await byPeriod.getByRole('button', { name: 'Tháng', exact: true }).click();
    await view.getByLabel('Chọn tháng').fill('2026-11');
    await total(isLinh ? '90.000đ' : '0đ').waitFor();
    if (!isLinh) await view.getByText('Không có bill trong nhóm này').waitFor();
    await byPeriod.getByRole('button', { name: 'Tất cả', exact: true }).click();
    await total(isLinh ? '720.000đ' : '800.000đ').waitFor();
    assert.ok(requests.some(({ from, to, cursor }) => from === '2026-12-14' && to === '2026-12-20' && cursor === '1'));
    assert.ok(requests.some(({ from, to }) => from === '2026-11-01' && to === '2026-11-30'));
    assert.ok(requests.every((params) => !('staffId' in params)));
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(pageErrors, []);
}
