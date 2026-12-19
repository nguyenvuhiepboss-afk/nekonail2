import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const { REFERENCE_HTML, CHROMIUM_PATH } = process.env;
assert.ok(REFERENCE_HTML, 'Set REFERENCE_HTML to the approved HTML file with its adjacent assets.');
const demo = process.env.DEMO_URL ?? 'http://127.0.0.1:4180';
const output = process.env.E2E_ARTIFACTS ?? '/tmp/neko-phase4-comparison';
const widths = [320, 360, 390, 430, 1280];
const screens = [
  ['home', 'Hôm nay', ['.home-metrics', '.quick', '.dashboard-grid']],
  ['calendar', 'Lịch hẹn', ['.calendar-search-sticky', '.day-columns', '.inline-appointment', '.notes-fab']],
  ['bills', 'Bill', ['.bill-filter-card', '.bill-period-modes', '.bill-staff-filter', '.bill-card']],
  ['reports', 'Báo cáo', ['.tabs', '.period-card', '.report-metrics']],
  ['settings', 'Cài đặt', ['.setting-row', '.permission-list']],
];
const fontDirectory = new URL('../src/fonts/', import.meta.url);
let fonts = await readFile(new URL('fonts.css', fontDirectory), 'utf8');
for (const [url, filename] of fonts.matchAll(/url\(\.\/([^)]+)\)/g)) {
  const bytes = await readFile(new URL(filename, fontDirectory));
  fonts = fonts.replace(url, `url(data:font/woff2;base64,${bytes.toString('base64')})`);
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
try {
  for (const width of widths) {
    const mobile = width < 800;
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    });
    try {
      const reference = await context.newPage();
      const app = await context.newPage();
      for (const page of [reference, app]) await page.clock.setFixedTime(new Date('2026-12-19T01:30:00Z'));
      await reference.route('https://fonts.googleapis.com/css2?**', (route) =>
        route.fulfill({ contentType: 'text/css', body: fonts }),
      );
      await reference.goto(pathToFileURL(REFERENCE_HTML).href);
      await app.goto(demo);
      const nav = mobile ? '.bottom-nav' : '.side-nav';
      const pairs = [[reference, 'mau'], [app, 'app']];

      async function capture(page, name) {
        await page.evaluate(async () => {
          await document.fonts.ready;
          window.scrollTo({ top: 0, behavior: 'instant' });
        });
        await page.screenshot({ path: `${output}/${width}-${name}.png`, fullPage: true });
      }

      for (const [key, label, landmarks] of screens) {
        const title = `#page-${key} h1`;
        for (const [page, variant] of pairs) {
          await page.locator(nav).getByRole('button', { name: label, exact: true }).click();
          await page.locator(title).waitFor();
          for (const selector of landmarks)
            await page.locator(`#page-${key} ${selector}`).first().waitFor();
          if (mobile) {
            const box = await page.locator(nav).boundingBox();
            assert.equal(Math.round(box.y + box.height), 844, `${key}: nav must sit at the bottom`);
            assert.equal(Math.round(box.width), width);
          } else {
            assert.equal((await page.locator('.sidebar').boundingBox()).width, 238);
          }
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            `${width}px ${key} ${variant}: horizontal page overflow`,
          );
          await capture(page, `${key}-${variant}`);
          if (key === 'reports') {
            for (const [tab, selector] of [['Lương nhân viên', '.payroll-table'], ['Khách hàng', '.customer-card']]) {
              await page.getByRole('tab', { name: tab, exact: true }).click();
              await page.locator(selector).first().waitFor();
              await capture(page, `${key}-${selector.slice(1)}-${variant}`);
            }
          }
        }
        assert.equal(await app.locator(title).textContent(), await reference.locator(title).textContent());
      }
      console.log(`PASS ${width}px: 5 màn hình và 2 tab báo cáo, ảnh đối chiếu tại ${output}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
