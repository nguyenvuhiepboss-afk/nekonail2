import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { clock, setup } from '../server/admin-test-harness.mjs';

const phone = '0100000083';
const profile = { id: 'c-e2e', fullName: 'Khách Hồ Sơ Gốc' };
const bookings = [
  { fullName: 'Khách Đặt Lịch Một', time: '14:00' },
  { fullName: 'Khách Đặt Lịch Hai', time: '15:20' },
];
const artifacts = process.env.E2E_ARTIFACTS;

test('Lịch dùng chung số hồ sơ cũ và thao tác trực tiếp từ lịch', async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    mode: 'development',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  if (artifacts) await mkdir(artifacts, { recursive: true });

  for (const width of [320, 390, 1280]) {
    await t.test(`${width} px`, async (viewportTest) => {
      const { api, sqlite } = setup(viewportTest);
      sqlite.prepare('INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized) VALUES (?, ?, ?, ?, ?)')
        .run(profile.id, profile.fullName, profile.fullName.toLocaleLowerCase('vi'), phone, phone);
      const mobile = width < 800;
      const page = await browser.newPage({
        viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile,
        timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce',
      });
      viewportTest.after(() => page.close());
      page.setDefaultTimeout(8_000);
      await page.clock.setFixedTime(clock());
      const customerLookups = [];
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.route('**/api/**', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.slice('/api'.length);
        if (path.startsWith('/customers')) customerLookups.push(path);
        const { status, data, error } = await api(path + url.search, request.method(),
          request.postDataJSON() ?? undefined, request.headers()['idempotency-key']);
        await route.fulfill({ status, json: error ? { error } : { data } });
      });

      const activate = (control) => mobile ? control.tap() : control.click();
      const nav = page.locator(mobile ? '.bottom-nav' : '.side-nav');
      const openCalendar = () => activate(nav.getByRole('button', { name: 'Lịch hẹn', exact: true }));
      const entry = (name) => page.locator('.day-entry').filter({
        has: page.locator('summary').getByText(name, { exact: true }),
      });
      const button = (row, name) => row.getByRole('button', { name, exact: true });
      const title = (text) => page.getByRole('dialog', { name: text, exact: true });
      const capture = (locator, label) => artifacts && locator.screenshot({
        path: join(artifacts, `${width}-${label}.png`), animations: 'disabled',
      });

      await page.goto(base);
      await activate(page.getByRole('button', { name: 'Thêm lịch hẹn' }));
      const form = page.locator('.inline-appointment');
      const name = form.getByRole('textbox', { name: 'Tên khách', exact: true });
      const phoneInput = form.getByRole('textbox', { name: 'Số điện thoại' });
      for (const { fullName, time } of bookings) {
        await phoneInput.fill(phone);
        await name.focus();
        assert.equal(await name.inputValue(), '');
        assert.equal(await form.getByRole('listbox').count(), 0);
        for (const oldName of [profile.fullName, bookings[0].fullName]) {
          assert.equal(await form.getByText(oldName, { exact: false }).count(), 0);
        }
        await name.fill(fullName);
        await phoneInput.fill('010 000 0083');
        assert.equal(await name.inputValue(), fullName);
        await form.getByRole('textbox', { name: 'Giờ hẹn' }).fill(time.replace(':', ''));
        await activate(form.getByRole('button', { name: /^Ghi vào ngày/ }));
        await entry(fullName).locator('summary').getByText(time, { exact: true }).waitFor();
      }
      assert.deepEqual(customerLookups, []);

      await page.reload();
      await openCalendar();
      for (const { fullName, time } of bookings) {
        await entry(fullName).locator('summary').getByText(time, { exact: true }).waitFor();
      }
      const storedProfile = await api(`/customers?q=${phone}`);
      assert.equal(storedProfile.status, 200);
      assert.deepEqual(storedProfile.data.items.map(({ id, fullName }) => ({ id, fullName })), [profile]);
      const storedBooking = sqlite.prepare('SELECT id, appointment_time, status FROM appointments WHERE booking_name = ?');
      for (const { fullName, time } of bookings) {
        assert.equal(storedBooking.get(fullName).appointment_time, time);
      }

      const [first, second] = bookings.map(({ fullName }) => entry(fullName));
      await activate(first.locator('summary'));
      for (const label of ['Sửa lịch', 'Hủy lịch', 'Ghi bill']) {
        const style = await button(first, label).evaluate((element) => {
          const css = getComputedStyle(element);
          const buttonBox = element.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(element);
          const textBox = text.getBoundingClientRect();
          return {
            font: parseFloat(css.fontSize), border: parseFloat(css.borderTopWidth),
            borderStyle: css.borderTopStyle, height: buttonBox.height,
            fits: textBox.left >= buttonBox.left && textBox.right <= buttonBox.right &&
              textBox.top >= buttonBox.top && textBox.bottom <= buttonBox.bottom &&
              buttonBox.left >= 0 && buttonBox.right <= innerWidth,
          };
        });
        assert.ok(style.font >= 16 && style.border >= 2 && style.borderStyle === 'solid' &&
          style.height >= 44 && style.fits, `${label}: ${JSON.stringify(style)}`);
        console.log(`${width} px, ${label}: chữ ${style.font} px, viền ${style.border} px, cao ${style.height} px.`);
      }
      await capture(first, 'ba-nut');

      await activate(button(first, 'Sửa lịch'));
      const edit = title('Đổi lịch');
      await edit.getByText(bookings[0].fullName, { exact: true }).waitFor();
      await edit.getByRole('textbox', { name: 'Giờ hẹn' }).fill('1430');
      await activate(button(edit, 'Lưu lịch'));
      await first.locator('summary').getByText('14:30', { exact: true }).waitFor();
      assert.equal(storedBooking.get(bookings[0].fullName).appointment_time, '14:30');

      await activate(second.locator('summary'));
      await activate(button(second, 'Hủy lịch'));
      const cancel = title('Hủy lịch');
      await cancel.getByText(bookings[1].fullName, { exact: true }).waitFor();
      await activate(button(cancel, 'Xác nhận hủy lịch'));
      await second.waitFor({ state: 'detached' });
      assert.equal(storedBooking.get(bookings[1].fullName).status, 'cancelled');

      await first.locator('summary').waitFor();
      if (!await first.evaluate((element) => element.open)) await activate(first.locator('summary'));
      await activate(button(first, 'Ghi bill'));
      const bill = title('Ghi bill');
      await bill.getByText(bookings[0].fullName, { exact: false }).waitFor();
      await bill.getByRole('textbox', { name: 'Tổng tiền bill (đ)' }).pressSequentially('250');
      await bill.getByLabel('Nhân viên làm').selectOption('u1');
      await activate(button(bill, 'Ghi bill'));
      await page.getByText('Đã ghi bill chờ duyệt.', { exact: true }).waitFor();
      const savedBill = sqlite.prepare('SELECT status, total_amount_vnd FROM bills WHERE appointment_id = ?')
        .get(storedBooking.get(bookings[0].fullName).id);
      assert.equal(savedBill.status, 'pending');
      assert.equal(savedBill.total_amount_vnd, 250_000);
      await openCalendar();
      await first.locator('summary').getByText('14:30', { exact: true }).waitFor();
      if (!await first.evaluate((element) => element.open)) await activate(first.locator('summary'));
      await button(first, 'Xem bill').waitFor();
      assert.deepEqual(pageErrors, []);
    });
  }
});
