import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const artifacts = process.env.E2E_ARTIFACTS || '/tmp/neko-e2e';
const screens = [
  ['home', 'Hôm nay', 'Hôm nay tại Neko'],
  ['calendar', 'Lịch hẹn', 'Lịch của khách'],
  ['bills', 'Bill', 'Bill khách hàng'],
  ['reports', 'Báo cáo', 'Doanh số & lương'],
  ['settings', 'Cài đặt', 'Cài đặt'],
];
try {
  await mkdir(artifacts, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.DEMO_URL || 'http://127.0.0.1:4180');
  for (const [key, label, heading] of screens) {
    await page.locator('.side-nav').getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${label}: tràn ngang`);
    await page.screenshot({ path: `${artifacts}/1280-${key}.png` });
  }
  assert.deepEqual(errors, []);
  console.log('PASS 1280px: điều hướng 5 màn hình, không tràn ngang hoặc lỗi trình duyệt');
} finally {
  await browser.close();
}
