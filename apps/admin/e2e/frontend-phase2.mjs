import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium, devices, webkit } from 'playwright';
import { handleAdminRequest } from '../server/api.ts';
import { seedAdminTestSession } from '../server/admin-test-harness.mjs';

const base = process.env.API_URL ?? 'http://127.0.0.1:4178';
const executablePath = process.env.CHROMIUM_PATH;
const fixedTime = new Date('2026-12-21T03:00:00Z');
const photos = [1, 2].map((index) =>
  fileURLToPath(
    new URL(`../src/demo-assets/bill-${index}.webp`, import.meta.url),
  ),
);

function fixture(interruptAfterStore, simulateImageFailure = true) {
  const sqlite = new DatabaseSync(':memory:');
  const folder = new URL('../migrations/', import.meta.url);
  for (const migration of readdirSync(folder).sort()) {
    sqlite.exec(readFileSync(new URL(migration, folder), 'utf8'));
  }
  sqlite.exec(
    readFileSync(
      new URL('../fixtures/admin-demo.sql', import.meta.url),
      'utf8',
    ),
  );
  sqlite
    .prepare(
      `INSERT INTO users
    (id, full_name, email_normalized, role)
    VALUES ('admin2', 'Quản trị thử', 'admin2@example.invalid', 'admin')`,
    )
    .run();
  const sessions = new Map(['u0', 'admin2'].map((id) => [id, seedAdminTestSession(sqlite, id, fixedTime)]));
  const prepare = (sql, params = []) => {
    const rows = () => sqlite.prepare(sql).all(...params);
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  const db = {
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
  };
  let loseStoredImageResponse = interruptAfterStore;
  let disconnectBeforeSecondImage = !interruptAfterStore;
  let disconnectBeforeAddedImage = true;
  const secondUploadStarted = Promise.withResolvers();
  let loseAppointmentResponse = true;
  const writes = [];
  const uploadResults = [];
  const stored = new Map();
  const imageOrder = sqlite.prepare('SELECT sort_order FROM bill_images WHERE id = ?');
  const images = {
    async head(id) {
      return stored.get(id) ?? null;
    },
    async get(id) {
      const value = stored.get(id);
      return value ? { ...value, body: new Response(value.bytes).body } : null;
    },
    async put(id, bytes, metadata) {
      if (stored.has(id)) return null;
      const value = { ...metadata, size: bytes.byteLength, bytes };
      stored.set(id, value);
      if (loseStoredImageResponse && !id.startsWith('thumbnail/') && imageOrder.get(metadata.imageId).sort_order === 1) {
        loseStoredImageResponse = false;
        throw new Error('Test interruption after storing the second image');
      }
      return value;
    },
  };
  async function attach(page, userId, billsReady) {
    await page.route('**/api/**', async (route) => {
      const input = route.request();
      const method = input.method();
      const headers = new Headers(await input.allHeaders());
      headers.set('Cookie', sessions.get(userId));
      const body = input.postDataBuffer() ?? undefined;
      const request = new Request(input.url(), { method, headers, body });
      const url = new URL(input.url());
      const path = url.pathname;
      const thumbnail = url.searchParams.get('variant') === 'thumbnail';
      if (method === 'GET' && path === '/api/bills') await billsReady;
      if (method !== 'GET' && !thumbnail)
        writes.push({ path, key: headers.get('idempotency-key'), body });
      if (simulateImageFailure && method === 'PUT' && !thumbnail && path.includes('/images/')) {
        const { sort_order: order } = imageOrder.get(path.split('/').at(-1));
        if (order === 2 && disconnectBeforeAddedImage) {
          disconnectBeforeAddedImage = false;
          return route.abort('internetdisconnected');
        }
        if (order === 0) await secondUploadStarted.promise;
        if (order === 1) {
          secondUploadStarted.resolve();
          if (disconnectBeforeSecondImage) {
            disconnectBeforeSecondImage = false;
            return route.abort('internetdisconnected');
          }
        }
      }
      const response = await handleAdminRequest(
        request,
        db,
        async () => new Response(null, { status: 404 }),
        { phase2: true, images, imageReaders: { r2: images }, now: () => fixedTime },
      );
      if (
        loseAppointmentResponse &&
        response.ok &&
        method === 'POST' &&
        path === '/api/appointments'
      ) {
        loseAppointmentResponse = false;
        return route.abort('internetdisconnected');
      }
      const responseBody = Buffer.from(await response.arrayBuffer());
      if (method === 'PUT')
        uploadResults.push([response.status, responseBody.toString()]);
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: responseBody,
      });
    });
  }
  return { sqlite, stored, writes, uploadResults, attach };
}

const browser = await chromium.launch({ executablePath });
const nav = (page, label) =>
  page.locator('.bottom-nav').getByRole('button', { name: label, exact: true });
const row = (page, name) =>
  page.locator('.day-entry').filter({ hasText: name });
const sheet = (page) => page.getByRole('dialog');

async function assertBillFieldsFit(dialog) {
  const date = await dialog.getByLabel('Ngày tạo').boundingBox();
  const payment = await dialog.getByLabel('Thanh toán').boundingBox();
  const form = await dialog.locator('.bill-date-payment').boundingBox();
  assert.ok(date && payment && form);
  assert.ok(payment.y >= date.y + date.height, 'Ngày tạo và Thanh toán xếp thành hai hàng');
  for (const field of [date, payment]) {
    assert.ok(field.x >= form.x - 1 && field.x + field.width <= form.x + form.width + 1,
      'Ô nhập phải nằm trong chiều rộng của form');
  }
}

async function assertAppointmentFieldsFit(dialog) {
  const form = await dialog.locator('form').boundingBox();
  assert.ok(form);
  for (const label of ['Tên khách', 'Ngày hẹn', 'Giờ hẹn', 'Số điện thoại (tùy chọn)', 'Số tiền cọc (đ)']) {
    const field = await dialog.getByLabel(label, { exact: true }).boundingBox();
    assert.ok(field && field.x >= form.x - 1 && field.x + field.width <= form.x + form.width + 1,
      `${label} phải nằm trong chiều rộng của form`);
  }
}

async function assertToday(page) {
  await page.locator('[data-day="2026-12-21"] .inline-appointment').waitFor();
  await page.waitForFunction(() => {
    const sticky = document.querySelector('.calendar-search-sticky').getBoundingClientRect();
    const header = document.querySelector('[data-day="2026-12-21"] h2').getBoundingClientRect();
    return header.top >= sticky.bottom - 1 && header.bottom < innerHeight;
  });
}

async function fillAppointment(page, name, phone) {
  const form = page.locator('.inline-appointment');
  await form.getByRole('textbox', { name: 'Giờ hẹn' }).fill('1400');
  await form.getByRole('textbox', { name: 'Tên khách' }).fill(name);
  await form.getByRole('textbox', { name: 'Số điện thoại' }).fill(phone);
  await form.getByRole('button', { name: /Ghi vào ngày/ }).tap();
  return form;
}

try {
  for (const width of [320, 360, 390, 414, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    const interruptAfterStore = width === 320 || width === 390;
    const data = fixture(interruptAfterStore);
    const otherContext = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const { promise: billsReady, resolve: releaseBills } = Promise.withResolvers();
    try {
      const page = await context.newPage();
      await page.clock.setFixedTime(fixedTime);
      page.setDefaultTimeout(8_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await data.attach(page, 'u0', billsReady);
      await page.goto(base);
      await page.getByRole('button', { name: 'Thêm lịch hẹn' }).tap();
      const customer = `Khách thử ${width}`;
      const inline = await fillAppointment(page, customer, '0100000081');

      await inline
        .getByRole('alert')
        .getByText(/Kiểm tra kết nối/)
        .waitFor();
      await inline.getByRole('button', { name: /Ghi vào ngày/ }).tap();
      const entry = row(page, customer);
      await entry.locator('summary').waitFor();
      await inline.locator('fieldset:not([disabled])').waitFor();
      const nextName = inline.getByRole('textbox', { name: 'Tên khách' });
      await nextName.fill('Lịch đang nhập');
      releaseBills();
      await page.getByText('Đang tải thêm lịch và bill…').waitFor({ state: 'hidden' });
      assert.equal(await nextName.inputValue(), 'Lịch đang nhập');
      await nextName.clear();
      const [first, retry] = data.writes;
      assert.equal(first.key, retry.key);
      assert.deepEqual(first.body, retry.body);
      assert.equal(
        data.sqlite
          .prepare(
            'SELECT count(*) AS n FROM appointments a JOIN customers c ON c.id = a.customer_id WHERE c.full_name = ?',
          )
          .get(customer).n,
        1,
      );
      assert.equal(await entry.locator('.staff-short').count(), 0);

      const earlierDay = page.locator('[data-day="2026-12-19"]');
      const firstEntry = earlierDay.locator('.day-entry').filter({ hasText: '09:30' });
      const secondEntry = earlierDay.locator('.day-entry').filter({ hasText: '15:00' });
      await firstEntry.locator('summary').tap();
      await firstEntry.locator('.day-detail').waitFor();
      await secondEntry.locator('summary').tap();
      await secondEntry.locator('.day-detail').waitFor();
      assert.equal(await firstEntry.locator('.day-detail').isVisible(), false, 'Thu gọn lịch vừa mở cùng ngày');
      await entry.locator('summary').tap();
      await entry.locator('.day-detail').waitFor();
      assert.equal(await secondEntry.locator('.day-detail').isVisible(), false, 'Thu gọn lịch vừa mở ở ngày khác');
      await entry.locator('summary').tap();
      assert.equal(await entry.locator('.day-detail').isVisible(), false, 'Chạm lại để thu gọn lịch đang mở');

      await entry.locator('summary').tap();
      await entry.getByRole('button', { name: 'Sửa lịch' }).tap();
      await sheet(page).getByRole('textbox', { name: 'Giờ hẹn' }).fill('1520');
      await sheet(page)
        .getByRole('button', { name: 'Lưu lịch', exact: true })
        .tap();
      await entry.locator('summary').getByText('15:20').waitFor();
      if (
        !(await entry
          .getByRole('button', { name: 'Ghi bill', exact: true })
          .isVisible())
      ) {
        await entry.locator('summary').tap();
      }
      await entry.getByRole('button', { name: 'Ghi bill', exact: true }).tap();
      const create = sheet(page);
      await assertBillFieldsFit(create);
      assert.equal(
        await create.locator('form input').first().getAttribute('name'),
        'amount',
      );
      await create
        .getByRole('textbox', { name: 'Tổng tiền bill (đ)' })
        .pressSequentially('650');
      await create.getByLabel('Nhân viên làm').selectOption('u1');
      await create.getByLabel('Ảnh trong bill').setInputFiles(photos);
      await create.getByRole('button', { name: 'Ghi bill', exact: true }).tap();

      await sheet(page).getByText('Ảnh 2 chưa tải xong').waitFor({ timeout: 10000 });
      assert.equal(
        await sheet(page)
          .getByRole('button', { name: 'Duyệt bill', exact: true })
          .isDisabled(),
        true,
      );
      assert.equal(
        [...data.stored.keys()].filter((key) => !key.startsWith('thumbnail/')).length,
        interruptAfterStore ? 2 : 1,
        JSON.stringify(data.uploadResults),
      );
      await page.reload();
      await page
        .getByRole('button', { name: new RegExp(`#NK-.*${customer}`) })
        .tap();
      await sheet(page)
        .getByLabel('Chọn lại đúng ảnh 2')
        .setInputFiles(photos[1]);
      await sheet(page).getByText('bill-2.webp').waitFor();
      const thumbnailUploaded = page.waitForResponse((response) =>
        response.request().method() === 'PUT' && response.url().endsWith('?variant=thumbnail'),
      );
      await sheet(page).getByRole('button', { name: 'Thử tải ảnh 2' }).tap();
      assert.equal((await thumbnailUploaded).status(), 200);
      await sheet(page)
        .getByRole('button', { name: 'Mở ảnh bill 2' })
        .waitFor();
      await sheet(page).getByRole('button', { name: 'Mở ảnh bill 2' }).tap();
      const enlarged = sheet(page).getByAltText(
        'Ảnh 2 trong bill, kích thước lớn',
      );
      await enlarged.waitFor();
      assert.match(
        await enlarged.getAttribute('src'),
        /^\/api\/bills\/.+\/images\//,
      );
      await enlarged.evaluate((img) => img.decode());
      await sheet(page).getByRole('button', { name: 'Thu gọn ảnh' }).tap();
      assert.equal([...data.stored.keys()].filter((key) => !key.startsWith('thumbnail/')).length, 2);
      assert.ok([...data.stored.keys()].some((key) => key.startsWith('thumbnail/')));
      assert.equal(
        data.sqlite
          .prepare(
            "SELECT count(*) AS n FROM bill_images WHERE state = 'ready' AND id NOT IN ('i1', 'i2')",
          )
          .get().n,
        2,
      );

      const extraPhoto = sheet(page).getByLabel('Chọn ảnh thêm vào bill');
      await extraPhoto.setInputFiles(photos[0]);
      const addPhoto = sheet(page).getByRole('button', { name: 'Thêm ảnh', exact: true });
      const fieldBounds = await extraPhoto.boundingBox();
      const sheetBounds = await sheet(page).locator('.sheet').boundingBox();
      assert.ok(fieldBounds.x >= sheetBounds.x - 1 &&
        fieldBounds.x + fieldBounds.width <= sheetBounds.x + sheetBounds.width + 1);
      await addPhoto.scrollIntoViewIfNeeded();
      await addPhoto.tap();
      await sheet(page).getByRole('alert').getByText(/Kiểm tra kết nối/).waitFor();
      assert.ok(await sheet(page).getByRole('button', { name: 'Duyệt bill', exact: true }).isDisabled());
      await sheet(page).getByRole('button', { name: 'Thử tải ảnh 3' }).tap();
      await sheet(page).getByRole('button', { name: 'Mở ảnh bill 3' }).waitFor();
      assert.equal(data.stored.size, 3);

      const other = await otherContext.newPage();
      await other.clock.setFixedTime(fixedTime);
      other.setDefaultTimeout(8_000);
      await data.attach(other, 'admin2');
      await other.goto(base);
      await other
        .getByRole('button', { name: new RegExp(`#NK-.*${customer}`) })
        .tap();
      await sheet(other)
        .getByRole('navigation', { name: 'Duyệt bill liên tiếp' })
        .waitFor();
      const queue = sheet(other).getByRole('navigation', {
        name: 'Duyệt bill liên tiếp',
      });
      assert.equal(
        await queue.getByRole('button', { name: '← Trước' }).isDisabled(),
        true,
      );
      await queue.getByRole('button', { name: 'Tiếp →' }).tap();
      await sheet(other).getByText('2/2 chờ duyệt').waitFor();
      assert.equal(
        await queue.getByRole('button', { name: 'Tiếp →' }).isDisabled(),
        true,
      );
      await queue.getByRole('button', { name: '← Trước' }).tap();
      await sheet(other).getByText('1/2 chờ duyệt').waitFor();
      await page.route('**/api/bills/*/approve', (route) =>
        route.abort('internetdisconnected'), { times: 1 },
      );
      await sheet(page).getByRole('button', { name: 'Duyệt bill', exact: true }).tap();
      await sheet(page).getByRole('alert').getByText(/Kiểm tra kết nối/).waitFor();
      await Promise.all(
        [page, other].map((tab) =>
          sheet(tab)
            .getByRole('button', { name: 'Duyệt bill', exact: true })
            .tap(),
        ),
      );
      await Promise.all(
        [page, other].map((tab) =>
          tab
            .getByRole('status')
            .getByText(/Đã duyệt bill|Bill đã được duyệt ở phiên khác/)
            .waitFor(),
        ),
      );
      await Promise.all(
        [page, other].map((tab) => sheet(tab).waitFor({ state: 'hidden' })),
      );
      assert.equal(
        data.sqlite
          .prepare(
            "SELECT count(*) AS n FROM audit_log WHERE action = 'bill.approve'",
          )
          .get().n,
        1,
      );

      await other.reload();
      const revenue = other.locator('.home-metrics .featured');
      await revenue.getByText('650.000đ').waitFor();
      assert.equal(
        await other
          .locator('.home-pending-row')
          .filter({ hasText: customer })
          .count(),
        0,
      );
      await nav(other, 'Bill').tap();
      await other
        .getByRole('group', { name: 'Lọc bill theo thời gian' })
        .getByRole('button', { name: 'Tuần' })
        .tap();
      await other
        .getByRole('group', { name: 'Lọc bill theo trạng thái' })
        .getByRole('button', { name: 'Đã duyệt' })
        .tap();
      await other.getByLabel('Nhân viên làm').selectOption('u1');
      await other.locator('.bill-summary').getByText('650.000đ').waitFor();
      await other.locator('.bill-summary').getByText('1 bill').waitFor();
      assert.equal(await other.locator('.bill-card').count(), 1);
      assert.equal(
        data.sqlite
          .prepare(
            "SELECT count(*) AS n FROM bills WHERE total_amount_vnd = 650000 AND status = 'approved'",
          )
          .get().n,
        1,
      );

      await page.reload();
      await nav(page, 'Lịch hẹn').tap();
      await row(page, customer)
        .locator('.staff-short')
        .getByText('L', { exact: true })
        .waitFor();
      await page
        .getByRole('searchbox', { name: 'Tìm tên hoặc SĐT' })
        .fill('+84 100 000 081');
      await row(page, customer).locator('summary').waitFor();
      assert.equal(await page.locator('.day-entry').count(), 1);
      await page.getByRole('searchbox', { name: 'Tìm tên hoặc SĐT' }).fill('');
      const cancelName = 'Lịch sẽ hủy';
      await fillAppointment(page, cancelName, '0100000082');
      const cancelled = row(page, cancelName);
      await cancelled.locator('summary').tap();
      await cancelled.getByRole('button', { name: 'Hủy lịch' }).tap();
      await sheet(page)
        .getByRole('button', { name: 'Xác nhận hủy lịch' })
        .tap();
      await cancelled.waitFor({ state: 'detached' });
      assert.equal(
        data.sqlite
          .prepare(
            `SELECT a.status FROM appointments a
        JOIN customers c ON c.id = a.customer_id WHERE c.full_name = ?`,
          )
          .get(cancelName).status,
        'cancelled',
      );

      const newName = `Tên mới ${width}`;
      await fillAppointment(page, newName, '+84 100 000 081');
      await row(page, newName).locator('summary').waitFor();
      await row(page, customer).locator('summary').getByText('15:20').waitFor();

      const noPhoneName = `Khách chưa có số ${width}`;
      await fillAppointment(page, noPhoneName, '');
      const noPhoneRow = row(page, noPhoneName);
      await noPhoneRow.locator('summary').waitFor();
      assert.equal(await noPhoneRow.locator('.day-phone').textContent(), '');
      await noPhoneRow.locator('summary').tap();
      await noPhoneRow.getByRole('button', { name: 'Sửa lịch' }).tap();
      const editor = sheet(page);
      await assertAppointmentFieldsFit(editor);
      const nameField = editor.getByRole('textbox', { name: 'Tên khách' });
      const saveEdit = editor.getByRole('button', { name: 'Lưu lịch', exact: true });
      assert.equal(await nameField.inputValue(), noPhoneName);
      await nameField.fill('   ');
      await saveEdit.tap();
      await editor.getByText('Nhập tên khách.').waitFor();
      const correctedName = `Tên đã sửa ${width}`;
      await nameField.fill(correctedName);
      await editor.getByRole('textbox', { name: 'Số điện thoại (tùy chọn)' }).fill('0100000083');
      await saveEdit.tap();
      await row(page, correctedName).locator('.day-phone').getByText('0100000083').waitFor();
      await noPhoneRow.waitFor({ state: 'detached' });

      const later = page.locator('.new-day-form');
      await later.locator('input[type=date]').fill('2026-12-28');
      await later.getByRole('button', { name: 'Thêm ngày', exact: true }).tap();
      await page.locator('[data-day="2026-12-28"] .inline-appointment').waitFor();
      const todayButton = page.locator('.calendar-search-sticky').getByRole('button', { name: 'Hôm nay' });
      await todayButton.tap();
      await assertToday(page);
      await later.locator('input[type=date]').fill('2026-12-28');
      await later.getByRole('button', { name: 'Thêm ngày', exact: true }).tap();
      await nav(page, 'Bill').tap();
      await nav(page, 'Lịch hẹn').tap();
      await assertToday(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await todayButton.tap();
      await assertToday(page);

      await nav(page, 'Báo cáo').tap();
      await page.getByRole('tab', { name: 'Khách hàng', exact: true }).tap();
      await page.getByRole('searchbox').fill('0100000081');
      const card = page.locator('.customer-card').filter({ hasText: newName });
      await card.waitFor();
      assert.equal(await page.locator('.customer-card').count(), 1);
      await card.tap();
      const visits = sheet(page).locator('.history-section').filter({ hasText: 'Lịch sử đặt lịch' });
      await visits.getByText(customer, { exact: true }).waitFor();
      await visits.getByText(newName, { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        true,
      );
      console.log(
        `PASS ${width}px: lịch, tải lại ảnh, thêm ảnh vào bill chờ duyệt và 2 phiên duyệt`,
      );
    } finally {
      releaseBills();
      await otherContext.close();
      await context.close();
      data.sqlite.close();
    }
  }
} finally {
  await browser.close();
}

if (process.env.WEBKIT_PATH) {
  const safari = await webkit.launch({ executablePath: process.env.WEBKIT_PATH });
  const data = fixture(false, false);
  try {
    const page = await safari.newPage({ ...devices['iPhone 11'], viewport: { width: 414, height: 896 } });
    // WebKit's Playwright route does not expose request bodies backed by Blob.
    await page.addInitScript(() => {
      const send = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        if (init?.body instanceof Blob) return send(input, { ...init, body: await init.body.arrayBuffer() });
        return send(input, init);
      };
    });
    await page.clock.setFixedTime(fixedTime);
    await data.attach(page, 'u0');
    await page.goto(base);
    await nav(page, 'Lịch hẹn').tap();
    const unbilled = page.locator('[data-day="2026-12-19"] .day-entry').filter({
      has: page.getByText('15:00', { exact: true }),
    });
    await unbilled.locator('summary').tap();
    await unbilled.getByRole('button', { name: 'Sửa lịch' }).tap();
    await assertAppointmentFieldsFit(sheet(page));
    const correctedName = 'Khách thử WebKit';
    await sheet(page).getByRole('textbox', { name: 'Tên khách' }).fill(correctedName);
    const saveEdit = sheet(page).getByRole('button', { name: 'Lưu lịch', exact: true });
    await saveEdit.scrollIntoViewIfNeeded();
    await saveEdit.tap();
    await unbilled.locator('summary').getByText(correctedName, { exact: true }).waitFor();
    if (!(await unbilled.getByRole('button', { name: 'Ghi bill', exact: true }).isVisible())) {
      await unbilled.locator('summary').tap();
    }
    await unbilled.getByRole('button', { name: 'Ghi bill', exact: true }).tap();
    await assertBillFieldsFit(sheet(page));
    await sheet(page).getByRole('button', { name: 'Ghi bill', exact: true }).scrollIntoViewIfNeeded();
    assert.ok(await sheet(page).getByRole('button', { name: 'Ghi bill', exact: true }).isVisible());
    await sheet(page).getByRole('textbox', { name: 'Tổng tiền bill (đ)' }).pressSequentially('650');
    await sheet(page).getByLabel('Nhân viên làm').selectOption('u1');
    await sheet(page).getByLabel('Ảnh trong bill').setInputFiles(photos[0]);
    const thumbnailUploaded = page.waitForResponse((response) =>
      response.request().method() === 'PUT' && response.url().endsWith('?variant=thumbnail'),
    );
    await sheet(page).getByRole('button', { name: 'Ghi bill', exact: true }).tap();
    assert.equal((await thumbnailUploaded).status(), 200);
    await page.getByRole('button', { name: new RegExp(`#NK-.*${correctedName}`) }).tap();
    await sheet(page).getByRole('button', { name: 'Mở ảnh bill 1' }).tap();
    await sheet(page).getByAltText('Ảnh 1 trong bill, kích thước lớn').evaluate((image) => image.decode());
    console.log('PASS WebKit 414px: sửa tên khách, ghi bill, tải ảnh thu nhỏ và xem ảnh đầy đủ trên iPhone 11 giả lập');
  } finally {
    await safari.close();
    data.sqlite.close();
  }
}
