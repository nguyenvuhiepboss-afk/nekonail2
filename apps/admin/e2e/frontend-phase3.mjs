import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { handleAdminRequest } from '../server/api.ts';
import { seedAdminTestSession } from '../server/admin-test-harness.mjs';

const base = process.env.API_URL ?? 'http://127.0.0.1:4178';
const now = new Date('2026-12-19T05:00:00Z');

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  const folder = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(folder).sort()) {
    sqlite.exec(readFileSync(new URL(file, folder), 'utf8'));
  }
  sqlite.exec(readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  sqlite.exec(`
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, created_by)
    VALUES ('a5', 'c1', '2026-12-20', '10:00', 'ads', 0, 'u0');
    INSERT INTO bills (id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method, status, created_by)
    VALUES ('later', 'a5', 'u1', '2026-12-20', 10003, 'bank_transfer', 'pending', 'u0');
    INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by)
    VALUES ('base', 'u1', 'month', 7500000, '2026-12-01', 'u0');
    INSERT INTO payroll_adjustments (id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by)
    VALUES ('penalty', 'u1', '2026-12-20', 'penalty', 10000, 'Mẫu', 'u0');
  `);
  const prepare = (sql, params = []) => {
    const rows = () => sqlite.prepare(sql).all(...params);
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  return {
    sqlite,
    cookie: seedAdminTestSession(sqlite, 'u0', now),
    db: {
      prepare,
      async batch(statements) {
        sqlite.exec('BEGIN');
        try {
          const results = statements.map((statement) => statement.execute());
          sqlite.exec('COMMIT');
          return results;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [320, 360, 390, 430, 1280]) {
    const mobile = width < 800;
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: mobile,
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    const { db, sqlite, cookie } = fixture();
    try {
      const page = await context.newPage();
      await page.clock.setFixedTime(now);
      page.setDefaultTimeout(4_000);
      let failRevenue = true;
      let loseAccountResponse = true;
      const accountKeys = [];
      const paths = [];
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/**', async (route) => {
        const input = route.request();
        const url = new URL(input.url());
        paths.push(url.pathname);
        if (url.pathname === '/api/reports/revenue' && failRevenue) {
          failRevenue = false;
          return route.fulfill({ status: 503 });
        }
        if (url.searchParams.has('limit') && /^\/api\/(customers|users|reports\/payroll)\b/.test(url.pathname))
          url.searchParams.set('limit', '1');
        const creatingAccount = url.pathname === '/api/users' && input.method() === 'POST';
        const headers = new Headers(await input.allHeaders());
        headers.set('Cookie', cookie);
        if (creatingAccount) accountKeys.push(headers.get('Idempotency-Key'));
        const request = new Request(url, {
          method: input.method(),
          headers,
          body: input.postDataBuffer() ?? undefined,
        });
        const response = await handleAdminRequest(
          request,
          db,
          async () => new Response(null, { status: 404 }),
          { phase2: true, now: () => now },
        );
        if (creatingAccount && response.ok && loseAccountResponse) {
          loseAccountResponse = false;
          return route.abort('internetdisconnected');
        }
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      });
      const nav = (name) => page.locator(mobile ? '.bottom-nav' : '.side-nav')
        .getByRole('button', { name, exact: true });
      const tab = (name) => page.getByRole('tab', { name, exact: true });
      const checkWidth = () => page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
      await page.goto(base);
      await nav('Lịch hẹn').tap();
      const row = page.locator('.day-entry').filter({ hasText: '000 000 0002' });
      await row.locator('summary').tap();
      await row.getByRole('button', { name: 'Hủy lịch', exact: true }).tap();
      await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận hủy lịch', exact: true }).tap();
      await row.waitFor({ state: 'hidden' });
      await page.reload();
      await nav('Báo cáo').tap();
      await page.getByRole('button', { name: 'Thử lại' }).tap();
      await page.locator('#sales-panel .metric').first().getByText('410.000đ').waitFor();
      assert.ok(await checkWidth());
      await tab('Khách hàng').tap();
      await page.getByRole('searchbox').fill('+84000000002');
      const customer = page.getByRole('button', { name: /000 000 0002/ });
      await customer.getByText('Đã hủy lịch').waitFor();
      await customer.tap();
      const history = page.getByRole('dialog');
      await history.getByRole('heading', { name: /Lịch sử hủy/ }).waitFor();
      assert.equal(await history.getByText('Đã hủy lịch', { exact: true }).count(), 2);
      assert.equal(await history.getByText('Bill đã hủy', { exact: true }).count(), 1);
      await history.getByRole('button', { name: 'Đóng' }).tap();
      await page.getByRole('searchbox').fill('0000000001');
      await page.getByRole('button', { name: /000 000 0001/ }).tap();
      await history.getByText(/Linh làm/).first().waitFor();
      assert.equal(await history.getByText('Bill đã hủy', { exact: true }).count(), 0);
      await history.getByRole('button', { name: 'Đóng' }).tap();

      await nav('Cài đặt').tap();
      const linhsCommission = page.locator('form').filter({ hasText: 'Điều chỉnh hoa hồng (%) · Linh' });
      await linhsCommission.getByText('12.5%', { exact: true }).waitFor();
      await linhsCommission.getByRole('spinbutton').fill('50');
      await linhsCommission.getByLabel('Áp dụng từ ngày').fill('2026-12-20');
      await linhsCommission.getByRole('button', { name: 'Lưu tỷ lệ hoa hồng' }).tap();
      await page.getByText('Đã lưu hoa hồng từ ngày 20/12/2026.').waitFor();
      await linhsCommission.getByText('12.5%', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Tạo tài khoản' }).tap();
      const invitation = page.getByRole('dialog', { name: 'Tạo tài khoản' });
      await invitation.getByLabel('Tên người dùng').fill('Nhân viên thử');
      await invitation.getByLabel('Số điện thoại').fill('0901 234 567');
      assert.equal(await invitation.getByLabel('Email đăng nhập').inputValue(), '');
      await invitation.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
      await invitation.getByRole('alert').getByText(/Kiểm tra kết nối/).waitFor();
      await invitation.getByRole('button', { name: 'Tạo tài khoản', exact: true }).tap();
      await invitation.waitFor({ state: 'hidden' });
      assert.equal(accountKeys.length, 2);
      assert.ok(accountKeys[0]);
      assert.equal(accountKeys[0], accountKeys[1]);
      const account = page.locator('.account-row').filter({ hasText: 'Nhân viên thử' });
      await account.locator('summary').getByText('0901 234 567 · Hoạt động').waitFor();
      assert.equal((await account.locator('summary').textContent())?.includes('@'), false);
      await account.locator('summary').tap();
      await account.getByLabel('Trạng thái tài khoản').selectOption('locked');
      await account.getByRole('button', { name: 'Lưu quyền tài khoản' }).tap();
      await account.locator('summary').getByText(/Đã khóa/).waitFor();
      await page.reload();
      await nav('Cài đặt').tap();
      await page.locator('.account-row').filter({ hasText: 'Nhân viên thử' })
        .locator('summary').getByText('0901 234 567 · Đã khóa').waitFor();
      assert.ok(await checkWidth());

      await nav('Hôm nay').tap();
      await page.locator('.home-pending-metric').tap();
      await page.locator('.bill-card').filter({ hasText: '10.003đ' })
        .tap();
      await page.getByRole('dialog').getByRole('button', { name: 'Duyệt bill', exact: true }).tap();
      await page.getByText('Đã duyệt bill.', { exact: true }).waitFor();
      const dialogClose = page.getByRole('dialog').getByRole('button', { name: 'Đóng' });
      await dialogClose.tap();
      await nav('Báo cáo').tap();
      await page.getByRole('button', { name: 'Theo tháng' }).tap();
      await page.locator('#sales-panel .metric').first().getByText('420.003đ').waitFor();
      await page.locator('#sales-panel').getByText('10.003đ', { exact: true }).waitFor();
      await tab('Lương nhân viên').tap();
      const payroll = page.locator('#payroll-panel');
      await payroll.locator('.payroll-summary').getByText('7.546.252đ').waitFor();
      await payroll.getByRole('rowheader', { name: /Mai/ }).waitFor();
      await page.getByRole('button', { name: 'Theo ngày' }).tap();
      await page.getByLabel('Chọn ngày').fill('2026-12-20');
      await payroll.locator('.payroll-summary').getByText('-4.998đ').waitFor();
      await page.getByLabel('Chọn ngày').fill('2026-12-19');
      await payroll.locator('.payroll-summary').getByText('51.250đ').waitFor();
      assert.ok(await checkWidth());
      assert.deepEqual(errors, []);
      assert.ok(paths.includes('/api/reports/payroll'));
      const createdUser = sqlite.prepare(
        "SELECT full_name, email_normalized, phone_raw, phone_normalized, role, is_active FROM users WHERE full_name = 'Nhân viên thử'",
      ).get();
      assert.deepEqual({ ...createdUser }, {
        full_name: 'Nhân viên thử',
        email_normalized: null,
        phone_raw: '0901 234 567',
        phone_normalized: '0901234567',
        role: 'staff',
        is_active: 0,
      });
      console.log(`Phase 3 at ${width}px: customer history, revenue, payroll, commission and accounts`);
    } finally {
      await context.close();
      sqlite.close();
    }
  }
} finally {
  await browser.close();
}
