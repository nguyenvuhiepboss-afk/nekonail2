import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';

const demo = process.env.DEMO_URL || 'http://127.0.0.1:4180';
const api = process.env.API_URL || 'http://127.0.0.1:4178';
const reference = process.env.REFERENCE_HTML;
const artifacts = process.env.E2E_ARTIFACTS || '/tmp/neko-e2e';
const options = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
const screens = [['home','Hôm nay','Hôm nay tại Neko'], ['calendar','Lịch hẹn','Lịch của khách'], ['bills','Bill','Bill khách hàng'], ['reports','Báo cáo','Doanh số & lương'], ['settings','Cài đặt','Cài đặt']];
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch(options);
let iphoneBrowser;
try {
  if (process.env.E2E_WEBKIT === '1') iphoneBrowser = await webkit.launch();
  for (const width of [320, 360, 390, 414, 430]) {
    const useIphone = width === 414 && iphoneBrowser;
    const engine = useIphone ? iphoneBrowser : browser;
    const device = devices[useIphone ? 'iPhone 11' : 'Pixel 7'];
    const viewport = useIphone ? device.viewport : { width, height: 844 };
    const context = await engine.newContext({ ...device, viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(demo);
    for (const [key, label, heading] of screens) {
      await page.locator('.bottom-nav').getByRole('button', { name: label, exact: true }).tap();
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${width} ${label}: tràn ngang`);
      await page.screenshot({ path: `${artifacts}/${width}-${key}.png` });
    }
    await page.locator('.bottom-nav').getByRole('button', { name: 'Hôm nay', exact: true }).tap();
    await page.getByRole('button', { name: 'Thêm lịch hẹn' }).tap();
    const inline = page.locator('.inline-appointment');
    const time = inline.getByRole('textbox', { name: 'Giờ hẹn' });
    await time.pressSequentially('2000');
    assert.equal(await time.inputValue(), '20:00');
    const deposit = inline.getByRole('textbox', { name: 'Tiền cọc (đ)' });
    await deposit.pressSequentially('50');
    assert.equal(await deposit.inputValue(), '50,000');
    await inline.getByRole('textbox', { name: 'Tên khách' }).fill('Khách kiểm thử');
    await inline.getByRole('textbox', { name: 'Số điện thoại' }).fill('0100000091');
    await inline.getByRole('button', { name: /Ghi vào ngày/ }).tap();
    const originalEntry = page.locator('.day-entry').filter({ hasText: 'Khách kiểm thử' });
    await originalEntry.locator('summary').tap();
    await originalEntry.getByRole('button', { name: 'Sửa lịch' }).tap();
    const dialog = page.getByRole('dialog');
    const name = dialog.getByRole('textbox', { name: 'Tên khách' });
    assert.equal(await name.inputValue(), 'Khách kiểm thử');
    await name.fill('Khách đã sửa tên');
    await dialog.getByRole('textbox', { name: 'Giờ hẹn' }).fill('0930');
    await dialog.getByRole('button', { name: 'Lưu lịch mẫu' }).tap();
    const entry = page.locator('.day-entry').filter({ hasText: 'Khách đã sửa tên' });
    await entry.locator('summary').getByText('09:30').waitFor();
    await entry.getByRole('button', { name: 'Ghi bill', exact: true }).tap();
    assert.equal(await dialog.locator('form input').first().getAttribute('name'), 'amount');
    assert.equal(await dialog.getByText('Số tiền đã cọc', { exact: true }).isVisible(), true);
    const billAmounts = dialog.locator('.bill-amounts');
    assert.match(await billAmounts.innerText(), /Số tiền đã cọc\s+50[,.]000/);
    const billTotal = dialog.getByRole('textbox', { name: 'Tổng tiền bill (đ)' });
    await billTotal.pressSequentially('200');
    assert.match(await billAmounts.innerText(), /Tổng tiền cần thanh toán\s+150[,.]000/);
    await billTotal.fill('');
    await billTotal.pressSequentially('50');
    assert.match(await billAmounts.innerText(), /Tổng tiền cần thanh toán\s+0/);
    await billTotal.fill('');
    await billTotal.pressSequentially('200');
    const sheetBounds = await dialog.locator('.sheet').boundingBox();
    const amountBounds = await billAmounts.boundingBox();
    assert.ok(amountBounds.x >= sheetBounds.x &&
      amountBounds.x + amountBounds.width <= sheetBounds.x + sheetBounds.width + 1,
    `${width}px: phần tiền bill nằm trong modal`);
    await dialog.getByLabel('Nhân viên làm').selectOption('u1');
    await dialog.getByLabel('Ảnh trong bill').setInputFiles(new URL('../src/demo-assets/bill-1.webp', import.meta.url).pathname);
    await dialog.getByAltText('Xem trước ảnh 1').waitFor();
    await dialog.getByRole('button', { name: 'Ghi bill mẫu' }).tap();
    await page.getByRole('button', { name: /#NK-.*Khách đã sửa tên/ }).tap();
    assert.match(await dialog.locator('.bill-total').innerText(), /Tổng tiền\s+200[,.]000/);
    assert.match(await billAmounts.innerText(), /Số tiền đã cọc\s+50[,.]000/);
    assert.match(await billAmounts.innerText(), /Số tiền khách thanh toán thêm\s+150[,.]000/);
    await dialog.getByLabel('Chọn ảnh thêm vào bill').setInputFiles(
      new URL('../src/demo-assets/bill-2.webp', import.meta.url).pathname,
    );
    const addPhoto = dialog.getByRole('button', { name: 'Thêm ảnh', exact: true });
    await addPhoto.scrollIntoViewIfNeeded();
    await addPhoto.tap();
    await dialog.getByRole('button', { name: 'Mở ảnh bill 2' }).waitFor();
    const approve = dialog.getByRole('button', { name: 'Duyệt bill mẫu', exact: true });
    await approve.scrollIntoViewIfNeeded();
    await approve.tap();
    await page.getByText('Đã duyệt bill mẫu.', { exact: true }).waitFor();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: /#NK-.*Khách đã sửa tên/ }).tap();
    await dialog.getByRole('button', { name: 'Mở ảnh bill 2' }).waitFor();
    assert.equal(await dialog.getByLabel('Chọn ảnh thêm vào bill').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: 5 màn hình, lịch, ảnh giả và tự đóng sau khi duyệt bill`);
    await context.close();
  }
  if (reference) {
    const source = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const app = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await source.goto(pathToFileURL(reference).href);
    await app.goto(demo);
    for (const [key, label] of screens) {
      for (const [page, suffix] of [[source, 'mau'], [app, 'app']]) {
        await page.locator('.bottom-nav').getByRole('button', { name: label, exact: true }).click();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `${artifacts}/390-${key}-${suffix}.png` });
      }
      assert.equal(await source.locator(`#page-${key} h1`).textContent(), await app.locator(`#page-${key} h1`).textContent());
    }
    console.log('PASS đối chiếu tiêu đề 5 màn hình với HTML mẫu, ảnh đã lưu');
    await source.close(); await app.close();
  }
  const page = await browser.newPage();
  await page.route('**/api/**', route => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }));
  await page.goto(api);
  await page.getByRole('heading', { name: 'Cần đăng nhập' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Đăng nhập' }).getAttribute('href'), '/login');
  console.log('PASS phiên giả lập 401 và liên kết đăng nhập');
  await page.close();
} finally { await Promise.all([browser.close(), iphoneBrowser?.close()]); }
