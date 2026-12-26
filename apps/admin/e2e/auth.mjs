import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = new URL(process.env.AUTH_E2E_URL ?? 'https://127.0.0.1:8788');
assert.equal(base.protocol, 'https:', 'Use a local HTTPS Pages instance');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use an isolated local D1 fixture');
const username = process.env.AUTH_E2E_USERNAME;
const passwordFile = process.env.AUTH_E2E_PASSWORD_FILE;
assert.ok(username && passwordFile, 'Set AUTH_E2E_USERNAME and AUTH_E2E_PASSWORD_FILE for the local fixture');
const password = (await readFile(passwordFile, 'utf8')).replace(/\r?\n$/, '');
const wrong = randomBytes(32).toString('base64url');
const replacement = randomBytes(32).toString('base64url');

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
const headings = [
  ['Hôm nay', 'Hôm nay tại Neko'],
  ['Lịch hẹn', 'Lịch của khách'],
  ['Bill', 'Bill khách hàng'],
  ['Báo cáo', 'Doanh số & lương'],
  ['Cài đặt', 'Cài đặt'],
];
async function open(width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 800,
    hasTouch: width < 800,
    ignoreHTTPSErrors: true,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  page.on('pageerror', () => errors.push('Unexpected uncaught error in browser'));
  await page.goto(base.href);
  await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/login');
  return { context, page };
}

async function submitLogin(page, value) {
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(value);
  await page.getByLabel('Mật khẩu', { exact: true }).press('Enter');
}

async function checkAxe(page) {
  if (!process.env.AXE_PATH) return;
  await page.evaluate(await readFile(process.env.AXE_PATH, 'utf8'));
  const results = await page.evaluate(() => window.axe.run({
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  }));
  assert.deepEqual(results.violations.map((violation) => violation.id), []);
}

try {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [844, 390], [1280, 900]]) {
    const { context, page } = await open(width, height);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'username');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'password');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.type), 'submit');
    if (width === 320) {
      await checkAxe(page);
      if (process.env.AUTH_E2E_SCREENSHOT) await page.screenshot({ path: process.env.AUTH_E2E_SCREENSHOT });
    }
    await context.close();
  }

  const { context, page } = await open(320, 568);
  await submitLogin(page, wrong);
  await page.getByRole('alert').filter({ hasText: 'Tên đăng nhập hoặc mật khẩu không đúng.' }).waitFor();
  assert.equal(await page.getByLabel('Mật khẩu', { exact: true }).inputValue(), '');
  await submitLogin(page, password);
  const nav = page.getByRole('navigation', { name: 'Điều hướng điện thoại' });
  for (const [label, name] of headings) {
    await nav.getByRole('button', { name: label, exact: true }).tap();
    await page.getByRole('heading', { name, exact: true }).waitFor();
  }
  const session = (await context.cookies()).find(({ name }) => name === '__Host-neko_admin');
  assert.ok(session?.httpOnly && session.secure && session.sameSite === 'Strict');
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);

  const other = await open(390, 844);
  await submitLogin(other.page, password);
  await other.page.getByRole('heading', { name: 'Hôm nay tại Neko' }).waitFor();

  await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).tap();
  const dialog = page.getByRole('dialog', { name: 'Đổi mật khẩu' });
  await dialog.waitFor();
  await checkAxe(page);
  await dialog.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(wrong);
  await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill(replacement);
  const confirm = dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true });
  const save = dialog.getByRole('button', { name: 'Lưu mật khẩu mới' });
  await confirm.fill(wrong);
  await save.tap();
  await dialog.getByRole('alert').filter({ hasText: 'Hai ô mật khẩu mới chưa khớp.' }).waitFor();

  await confirm.fill(replacement);
  await save.tap();
  await dialog.getByRole('alert').filter({ hasText: 'Mật khẩu hiện tại không đúng.' }).waitFor();

  await dialog.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(password);
  await save.tap();
  await page.getByRole('status').filter({ hasText: 'Đã đổi mật khẩu.' }).waitFor();
  assert.equal((await context.cookies()).some(({ name }) => name === '__Host-neko_admin'), false);

  await other.page.getByRole('navigation', { name: 'Điều hướng điện thoại' })
    .getByRole('button', { name: 'Cài đặt' }).tap();
  await other.page.getByRole('alert').filter({ hasText: 'Phiên đăng nhập đã kết thúc.' }).waitFor();
  assert.equal(await other.page.evaluate(() => document.activeElement.textContent), 'Cần đăng nhập');
  await other.page.getByRole('link', { name: 'Đăng nhập' }).click();
  await other.page.getByRole('heading', { name: 'Đăng nhập' }).waitFor();
  await other.context.close();

  await submitLogin(page, password);
  await page.getByRole('alert').filter({ hasText: 'Tên đăng nhập hoặc mật khẩu không đúng.' }).waitFor();
  await submitLogin(page, replacement);
  await nav.getByRole('button', { name: 'Cài đặt' }).tap();
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).tap();
  await page.getByRole('heading', { name: 'Chưa đăng xuất được' }).waitFor();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).tap();
  await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
  assert.equal((await context.cookies()).some(({ name }) => name === '__Host-neko_admin'), false);
  await page.goto(base.href);
  assert.equal(new URL(page.url()).pathname, '/login');
  await submitLogin(page, replacement);
  await page.getByRole('alert').filter({ hasText: 'Vui lòng đợi 15 phút rồi thử lại.' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS 5 viewport, keyboard, 5 business screens, invalid credentials, password change, expired session, logout retry and 429');
} finally {
  await browser.close();
}
