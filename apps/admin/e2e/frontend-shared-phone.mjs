import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { clock, setup } from '../server/admin-test-harness.mjs';

const bookings = [
  { fullName: 'Khách Kiểm Thử Một', phoneRaw: '0100000083', time: '14:00' },
  { fullName: 'Khách Kiểm Thử Hai', phoneRaw: '+84 100 000 083', time: '15:20' },
];

for (const mode of ['demo', 'development']) {
  test(`Tên riêng của từng lịch dùng chung số điện thoại (${mode})`, async (t) => {
    const server = await createServer({
      root: fileURLToPath(new URL('../', import.meta.url)),
      mode,
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
    t.after(() => server.close());
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());

    for (const width of [390, 1280]) {
      await t.test(`${width} px`, async (viewportTest) => {
        const mobile = width < 800;
        const page = await browser.newPage({
          viewport: { width, height: 844 },
          isMobile: mobile,
          hasTouch: mobile,
        });
        viewportTest.after(() => page.close());
        page.setDefaultTimeout(5_000);
        await page.clock.setFixedTime(clock());
        const requests = [];
        const live = mode !== 'demo' ? setup(viewportTest) : undefined;
        if (live) {
          await page.route('**/api/**', async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            const path = url.pathname.slice('/api'.length);
            const body = request.postDataJSON() ?? undefined;
            if (path === '/appointments' && request.method() === 'POST') requests.push(body);
            const { status, data, error } = await live.api(
              path + url.search, request.method(), body, request.headers()['idempotency-key'],
            );
            await route.fulfill({ status, json: error ? { error } : { data } });
          });
        }

        await page.goto(base);
        await page.getByRole('button', { name: 'Thêm lịch hẹn' }).click();
        const form = page.locator('.inline-appointment');
        const name = form.getByRole('textbox', { name: 'Tên khách', exact: true });
        const save = form.getByRole('button', { name: /^Ghi vào ngày/ });
        const summary = (fullName) => page.locator('.day-entry summary').filter({ hasText: fullName });
        for (const { fullName, phoneRaw, time } of bookings) {
          await form.getByRole('textbox', { name: 'Số điện thoại' }).fill(phoneRaw);
          await name.focus();
          assert.equal(await name.inputValue(), '', 'Nhập số điện thoại phải giữ ô tên trống');
          assert.equal(await form.getByText(bookings[0].fullName, { exact: false }).count(), 0);
          await name.fill(fullName);
          await form.getByRole('textbox', { name: 'Giờ hẹn' }).fill(time.replace(':', ''));
          await save.click();
          const confirm = form.getByRole('button', { name: 'Dùng hồ sơ hiện có' });
          await summary(fullName).or(confirm).waitFor();
          assert.equal(await confirm.count(), 0, 'Lưu lịch không được yêu cầu xác nhận hồ sơ cũ');
          await summary(fullName).getByText(time, { exact: true }).waitFor();
        }

        if (live) {
          assert.deepEqual(requests.map(({ fullName, phoneRaw, appointmentTime }) => ({
            fullName, phoneRaw, time: appointmentTime,
          })), bookings);
          assert.ok(requests.every((body) => !Object.hasOwn(body, 'customerId')));
          const { data } = await live.api('/customers?q=' + bookings[0].phoneRaw);
          assert.deepEqual(data.items.map(({ fullName }) => fullName), [bookings[0].fullName]);
          await page.reload();
          const nav = page.locator(mobile ? '.bottom-nav' : '.side-nav');
          await nav.getByRole('button', { name: 'Lịch hẹn', exact: true }).click();
          for (const { fullName, time } of bookings) {
            await summary(fullName).getByText(time, { exact: true }).waitFor();
          }
        }
      });
    }
  });
}
