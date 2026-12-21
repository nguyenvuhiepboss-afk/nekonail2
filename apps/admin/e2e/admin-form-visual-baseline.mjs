import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const base = new URL(process.env.DEMO_URL ?? 'http://127.0.0.1:4180');
assert.equal(base.protocol, 'http:');
assert.equal(base.hostname, '127.0.0.1', 'Chỉ chạy trên máy cục bộ');
const source = process.env.ADMIN_UI_SOURCE ?? fileURLToPath(new URL('../', import.meta.url));
const { loginPage } = await import(pathToFileURL(resolve(source, 'server/login-page.ts')).href);
const artifacts = resolve(process.env.E2E_ARTIFACTS ?? '/tmp/neko-admin-form-baseline');
const longName = 'Khách kiểm thử Nguyễn Thị Mai ' + 'ChuỗiTênDài'.repeat(5);
const screens = [
  ['01-hom-nay', 'Hôm nay', 'Hôm nay tại Neko'],
  ['02-lich-hen', 'Lịch hẹn', 'Lịch của khách'],
  ['03-danh-sach-bill', 'Bill', 'Bill khách hàng'],
  ['04-doanh-so', 'Báo cáo', 'Doanh số & lương'],
  ['07-cai-dat', 'Cài đặt', 'Cài đặt'],
];
const viewports = [
  { width: 320, height: 640, isMobile: true, hasTouch: true },
  { width: 390, height: 844, isMobile: true, hasTouch: true },
  { width: 1440, height: 900 },
];

await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const results = { chromium: browser.version(), viewports: [] };
try {
  for (const { width, height, isMobile = false, hasTouch = false } of viewports) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile, hasTouch, reducedMotion: 'reduce',
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.clock.setFixedTime(new Date('2026-12-21T03:00:00Z'));
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      // Phục vụ HTML đăng nhập của chính bản đang đo, với phản hồi lỗi giả.
      await page.route(new URL('/login', base).href, async (route) => {
        const posted = route.request().method() === 'POST';
        const response = posted ? loginPage(401, 'INVALID_CREDENTIALS') : loginPage();
        await route.fulfill({ status: response.status, contentType: 'text/html', body: await response.text() });
      });
      const snapshots = [];
      const focus = {};
      const validation = {};

      async function capture(key) {
        await page.evaluate(() => document.fonts.ready);
        const file = `${width}-${key}.png`;
        const layout = await page.evaluate(() => {
          const sheet = document.querySelector('dialog[open] .sheet');
          return {
            viewport: innerWidth,
            page: document.documentElement.scrollWidth,
            dialog: sheet ? { viewport: sheet.clientWidth, content: sheet.scrollWidth } : null,
          };
        });
        await page.screenshot({ path: resolve(artifacts, file), animations: 'disabled' });
        snapshots.push({ file, layout });
      }

      const nav = page.getByRole('navigation', { name: isMobile ? 'Điều hướng điện thoại' : 'Điều hướng máy tính' });
      const dialog = page.getByRole('dialog');
      await page.goto(base.href);
      for (const [key, label, heading] of screens) {
        await nav.getByRole('button', { name: label, exact: true }).click();
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        await capture(key);
        if (label === 'Báo cáo') {
          await page.getByRole('tab', { name: 'Lương nhân viên' }).click();
          await page.getByRole('tabpanel').getByRole('heading', { name: 'Lương nhân viên' }).waitFor();
          await capture('05-luong');
          await page.getByRole('tab', { name: 'Khách hàng' }).click();
          await page.getByLabel('Tìm tên hoặc số điện thoại').waitFor();
          await capture('06-khach-hang');
        }
      }
      const storeCard = page.locator('.card').filter({
        has: page.getByText('Tên cửa hàng', { exact: true }),
      });
      const card = await styleOf(storeCard);
      const adjacentHeading = page.getByRole('heading', { name: 'Hoa hồng nhân viên' });
      const cardBounds = await storeCard.boundingBox();
      const headingBounds = await adjacentHeading.boundingBox();
      assert.ok(cardBounds && headingBounds);
      const gapBelowStore = Math.round(headingBounds.y - cardBounds.y - cardBounds.height);

      await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
      const account = dialog.getByLabel('Tên người dùng');
      const accountPhone = dialog.getByLabel('Số điện thoại');
      const email = dialog.getByLabel('Email đăng nhập');
      const role = dialog.getByLabel('Vai trò');
      focus.account = await tabOrder(page, [account, accountPhone, email, role]);
      await role.selectOption('admin');
      await account.fill('Quản trị kiểm thử');
      await email.fill('dia-chi-sai');
      await dialog.getByRole('button', { name: 'Tạo tài khoản mẫu' }).click();
      await dialog.getByText('Nhập email hợp lệ cho tài khoản quản trị.').waitFor();
      validation.account = await fieldError(email, dialog);
      await capture('08-tao-tai-khoan-loi-email');
      await email.fill('quan-tri@example.test');
      await dialog.getByRole('button', { name: 'Tạo tài khoản mẫu' }).click();
      await dialog.waitFor({ state: 'detached' });
      await page.getByText('Quản trị kiểm thử', { exact: true }).waitFor();

      await nav.getByRole('button', { name: 'Hôm nay' }).click();
      await page.getByRole('button', { name: 'Thêm lịch hẹn' }).click();
      const form = page.locator('.inline-appointment');
      const time = form.getByLabel('Giờ hẹn');
      const name = form.getByLabel('Tên khách');
      const phone = form.getByLabel('Số điện thoại');
      const save = form.getByRole('button', { name: /Ghi vào ngày/ });
      await time.waitFor();
      await save.focus();
      const idleTime = await styleOf(time);
      focus.appointment = await tabOrder(page, [time, name, phone, form.getByLabel('Nguồn'), form.getByLabel('Tiền cọc (đ)')]);
      await page.keyboard.press('Shift+Tab');
      await expectFocus(form.getByLabel('Nguồn'));
      await phone.fill('123');
      await name.fill(longName);
      await time.fill('2999');
      await phone.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      await expectFocus(time);
      const focusedTime = await styleOf(time);
      await save.click();
      validation.appointmentTime = await fieldError(time, form);
      await capture('09-dat-lich-loi-gio');
      await time.fill('1030');
      await save.click();
      validation.appointmentPhone = await fieldError(phone, form);
      await capture('10-dat-lich-loi-sdt');
      await phone.fill('0100000191');
      await save.click();
      const entry = page.locator('.day-entry').filter({ hasText: longName });
      await entry.waitFor();
      const summaryName = entry.getByText(longName, { exact: true });
      const longText = await summaryName.evaluate((element) => ({
        scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
        overflow: getComputedStyle(element).overflowX, textOverflow: getComputedStyle(element).textOverflow,
      }));
      await summaryName.scrollIntoViewIfNeeded();
      await capture('11-lich-ten-dai');
      await summaryName.click();
      await entry.getByRole('button', { name: 'Sửa lịch' }).click();
      await dialog.getByLabel('Giờ hẹn').waitFor();
      await capture('12-sua-lich-ten-dai');
      await dialog.getByRole('button', { name: 'Đóng' }).click();
      await dialog.waitFor({ state: 'detached' });
      await entry.getByRole('button', { name: 'Hủy lịch' }).click();
      await dialog.getByRole('heading', { name: 'Hủy lịch', exact: true }).waitFor();
      await capture('13-xac-nhan-huy');
      await dialog.getByRole('button', { name: 'Đóng' }).click();
      await entry.getByRole('button', { name: 'Ghi bill', exact: true }).click();

      const amount = dialog.getByLabel('Tổng tiền bill (đ)');
      const staff = dialog.getByLabel('Nhân viên làm');
      const photos = dialog.getByLabel('Ảnh trong bill');
      const saveBill = dialog.getByRole('button', { name: 'Ghi bill mẫu' });
      focus.bill = await tabOrder(page, [amount, dialog.getByLabel('Ngày tạo'), dialog.getByLabel('Thanh toán'), staff, photos]);
      await amount.fill('0');
      await staff.selectOption({ index: 1 });
      await saveBill.click();
      const amountError = dialog.getByText('Nhập tổng tiền bill lớn hơn 0.');
      await amountError.waitFor();
      validation.billAmount = await fieldError(amount, dialog);
      await capture('14-ghi-bill-loi-tien');
      await amountError.scrollIntoViewIfNeeded();
      await capture('14b-ghi-bill-vi-tri-thong-bao');
      await amount.fill('');
      await amount.pressSequentially('650');
      assert.equal(await amount.inputValue(), '650,000');
      await photos.setInputFiles({ name: 'tep-thu.txt', mimeType: 'text/plain', buffer: Buffer.from('mau') });
      await dialog.getByRole('alert').waitFor();
      validation.billPhoto = await fieldError(photos, dialog);
      await dialog.getByRole('alert').scrollIntoViewIfNeeded();
      await capture('15-ghi-bill-loi-anh');
      await photos.setInputFiles(resolve(source, 'src/demo-assets/bill-1.webp'));
      await dialog.getByAltText('Xem trước ảnh 1').waitFor();
      await saveBill.click();
      const bill = page.getByRole('button', { name: /#NK-.*Khách kiểm thử Nguyễn Thị Mai/ });
      await bill.click();
      await dialog.getByRole('heading', { name: /Bill #NK-/ }).waitFor();
      await dialog.getByText('650.000đ', { exact: true }).waitFor();
      await capture('16-chi-tiet-bill');

      await page.goto(new URL('/login', base).href);
      const username = page.getByLabel('Tên đăng nhập');
      const password = page.getByLabel('Mật khẩu', { exact: true });
      await username.fill('kiemthu@example.test');
      await password.fill('mat-khau-mau');
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await page.getByRole('alert').waitFor();
      await capture('17-dang-nhap-loi-gia');

      assert.deepEqual(errors, []);
      results.viewports.push({ width, height, focus, validation, longText, styles: { card, gapBelowStore, idleTime, focusedTime }, snapshots });
      console.log(`${width}×${height}: ${snapshots.length} ảnh, đã ghi lịch, tạo tài khoản và ghi bill mẫu`);
    } finally {
      await context.close();
    }
  }
  await writeFile(resolve(artifacts, 'ket-qua.json'), JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
}

async function expectFocus(field) {
  assert.equal(await field.evaluate((element) => document.activeElement === element), true, 'Sai thứ tự lấy tiêu điểm');
}

async function tabOrder(page, fields) {
  await fields[0].focus();
  await expectFocus(fields[0]);
  const transitions = [];
  for (const [index, field] of fields.slice(1).entries()) {
    const previous = fields[index];
    let tabPresses = 0;
    do {
      await page.keyboard.press('Tab');
      tabPresses += 1;
      // Chromium có thể dừng ở từng phần của ô ngày khi bấm Tab.
    } while (tabPresses < 5 && await previous.evaluate(
      (element) => element.type === 'date' && document.activeElement === element,
    ));
    const step = await field.evaluate((element) => ({
      expected: element.name,
      actual: document.activeElement?.getAttribute('name') ?? document.activeElement?.getAttribute('aria-label'),
      matched: document.activeElement === element,
    }));
    transitions.push({ ...step, tabPresses });
    if (!step.matched) await field.focus();
  }
  return transitions;
}

async function styleOf(locator) {
  return locator.evaluate(async (element) => {
    await Promise.all(element.getAnimations()
      .filter((animation) => animation instanceof CSSTransition)
      .map((transition) => transition.finished.catch(() => {})));
    const style = getComputedStyle(element);
    return {
      border: style.borderTop,
      background: style.backgroundColor,
      outline: style.outline,
      shadow: style.boxShadow,
    };
  });
}

async function fieldError(field, scope) {
  const state = await field.evaluate((element) => ({
    nativeMessage: element.validationMessage,
    invalid: element.getAttribute('aria-invalid'),
    errorReference: element.getAttribute('aria-errormessage'),
    descriptionReference: element.getAttribute('aria-describedby'),
    active: document.activeElement === element,
  }));
  const alerts = scope.getByRole('alert');
  const messages = await alerts.allTextContents();
  const fieldBounds = await field.boundingBox();
  const alertBounds = messages.length === 1 ? await alerts.boundingBox() : null;
  const gap = fieldBounds && alertBounds
    ? Math.round(alertBounds.y - fieldBounds.y - fieldBounds.height)
    : null;
  return { ...state, alerts: messages, gap };
}
