import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.env.API_URL ?? 'http://127.0.0.1:4178';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const day = '2026-12-19';
const customer = { id: 'c4', fullName: 'Khách kiểm thử', phoneRaw: '0100000084' };
const appointment = {
  id: 'a4', customer, appointmentDate: day, appointmentTime: '14:00',
  status: 'active', source: 'organic', depositVnd: 0, revision: 1,
};
const fixturePhoto = fileURLToPath(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
const photoBytes = await readFile(fixturePhoto);
let bill;
let failRefresh = false;
let failImage = true;
let uploads = 0;
let creates = 0;

try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(5_000);
  await page.clock.setFixedTime(new Date(day + 'T03:00:00Z'));
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    const respond = (data) => route.fulfill({ json: { data } });
    if (pathname === '/api/me') return respond({
      id: 'admin', fullName: 'Quản trị mẫu', email: 'admin@example.invalid',
      role: 'admin', isActive: true,
    });
    if (pathname === '/api/staff') return respond({ items: [{ id: 'u1', fullName: 'Linh' }] });
    if (pathname === '/api/appointments') return respond({
      items: [{ ...appointment, billId: bill?.id, staffName: bill?.staffName }], nextCursor: null,
    });
    if (pathname === '/api/today') return respond({
      date: day, revenueVnd: 0, approvedCount: 0, activeCount: 1, upcomingCount: 1,
      pendingCount: bill ? 1 : 0, pendingBills: bill ? [bill] : [], upcomingAppointments: [appointment],
    });
    if (pathname === '/api/bills' && method === 'POST') {
      creates += 1;
      const draft = route.request().postDataJSON();
      bill = {
        ...draft, id: 'test', billCode: '#NK-0001', status: 'pending',
        customer, staffName: 'Linh', createdAt: day + 'T03:00:00Z',
        images: [{ id: 'photo', uploadKey: draft.uploadKeys[0], state: 'uploading', sortOrder: 0 }],
      };
      failRefresh = true;
      return respond(bill);
    }
    if (pathname === '/api/bills') {
      if (failRefresh) return route.fulfill({ status: 503 });
      return respond({ items: bill ? [bill] : [], nextCursor: null });
    }
    if (pathname === '/api/bills/test') return respond(bill);
    if (pathname === '/api/bills/test/images/photo' && method === 'PUT') {
      uploads += 1;
      bill.images[0].state = 'ready';
      return respond({ ...bill.images[0] });
    }
    if (pathname === '/api/bills/test/images/photo') {
      if (failImage) return route.fulfill({ status: 503 });
      return route.fulfill({ contentType: 'image/webp', body: photoBytes });
    }
    return route.fulfill({ status: 404 });
  });

  await page.goto(base);
  await page.getByRole('button', { name: 'Ghi bill mới' }).tap();
  const entry = page.locator('.day-entry').filter({ hasText: customer.fullName });
  await entry.locator('summary').tap();
  await entry.getByRole('button', { name: 'Ghi bill', exact: true }).tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Tổng tiền bill (đ)' }).pressSequentially('650');
  await dialog.getByLabel('Nhân viên làm').selectOption('u1');
  await dialog.getByLabel('Ảnh trong bill').setInputFiles(fixturePhoto);
  await dialog.getByRole('button', { name: 'Ghi bill', exact: true }).tap();

  const sync = page.getByRole('button', { name: 'Tải lại dữ liệu' });
  await sync.waitFor();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(creates, 1);
  assert.equal(uploads, 1);
  failRefresh = false;
  await sync.tap();
  const card = page.getByRole('button', { name: /#NK-0001.*Khách kiểm thử/ });
  await card.tap();
  const retry = dialog.getByRole('button', { name: 'Thử xem lại ảnh 1' });
  await retry.waitFor();
  failImage = false;
  await retry.tap();
  const openPhoto = dialog.getByRole('button', { name: 'Mở ảnh bill 1' });
  await openPhoto.tap();
  await dialog.getByAltText('Ảnh 1 trong bill, kích thước lớn').evaluate((image) => image.decode());
  assert.equal(creates, 1);
  assert.equal(uploads, 1);
  console.log('PASS: ghi thành công khi tải lại lỗi, tải ảnh đúng một lần, thử lại ảnh từ chi tiết bill');
} finally {
  await browser.close();
}
