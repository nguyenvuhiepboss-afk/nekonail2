import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const shopDay = '2027-01-01';
const fixedTime = new Date('2026-12-31T17:10:00Z');
const server = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await server.listen();
try {
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const width of [320, 390, 1280]) {
      for (const writable of [false, true]) {
        const page = await browser.newPage({
          viewport: { width, height: 844 },
          timezoneId: 'America/Los_Angeles',
          isMobile: width < 800,
          hasTouch: width < 800,
        });
        try {
          await checkCalendar(page, base, width, writable);
          console.log(`Đạt ${width}px: mở đúng ngày và quay về hôm nay (${writable ? 'ngày nhiều lịch' : 'ngày trống'})`);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}

async function checkCalendar(page, base, width, writable) {
  page.setDefaultTimeout(5_000);
  await page.clock.setFixedTime(fixedTime);
  const schedule = (day, count) => Array.from({ length: count }, (_, i) => ({
    id: `${day}-${i}`,
    customerId: 'c1',
    customer: { id: 'c1', fullName: 'Khách mẫu', phoneRaw: '0100000001' },
    appointmentDate: day,
    appointmentTime: `10:${String(i).padStart(2, '0')}`,
    source: 'organic',
    status: 'active',
    depositVnd: 0,
    billId: null,
  }));
  const todaysRows = schedule(shopDay, writable ? 24 : 0);
  const appointments = [
    ...schedule('2027-01-03', 36), ...todaysRows, ...schedule('2026-12-31', 36),
  ];
  const responses = {
    '/api/me': {
      id: 'u0', role: 'admin', isActive: true, fullName: 'Quản trị', email: 'admin@example.test',
    },
    '/api/appointments': { items: appointments, nextCursor: null },
    '/api/bills': { items: [], nextCursor: null },
    ...(writable && {
      '/api/staff': { items: [] },
      '/api/today': {
        date: shopDay,
        activeCount: todaysRows.length,
        pendingCount: 0,
        pendingBills: [],
        revenueVnd: 0,
        approvedCount: 0,
      },
    }),
  };
  await page.route('**/api/**', (route) => {
    const data = responses[new URL(route.request().url()).pathname];
    return data ? route.fulfill({ json: { data } }) : route.fulfill({ status: 404 });
  });

  await page.goto(base);
  const nav = page.locator(width < 800 ? '.bottom-nav' : '.side-nav');
  const today = page.locator(`[data-day="${shopDay}"]`);
  const heading = today.getByRole('heading', { name: '01/01/2027' });

  const checkPosition = async () => {
    await heading.waitFor();
    const shown = await heading.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      const searchBottom = document.querySelector('.calendar-search-sticky')
        .getBoundingClientRect().bottom;
      return top >= searchBottom && bottom <= Math.min(innerHeight, searchBottom + 100);
    });
    assert.ok(shown, 'Tiêu đề hôm nay phải nằm ngay dưới thanh tìm kiếm');
    assert.ok(await heading.evaluate((element) => element === document.activeElement));
    assert.equal(await today.locator('.day-entry').count(), todaysRows.length);
    if (!writable) await today.getByText('Hôm nay chưa có lịch hẹn.').waitFor();
  };

  await nav.getByRole('button', { name: 'Lịch hẹn', exact: true }).click();
  await checkPosition();
  await nav.getByRole('button', { name: 'Hôm nay', exact: true }).click();
  await page.getByRole('button', { name: 'Xem lịch', exact: true }).click();
  await checkPosition();

  const backToToday = page.getByRole('button', { name: 'Về hôm nay', exact: true });
  await backToToday.waitFor({ state: 'hidden' });

  async function scrollFromToday(side, extra) {
    await today.evaluate((element, { side, extra }) => {
      const group = element.getBoundingClientRect();
      const top = document.querySelector('.calendar-search-sticky').offsetHeight;
      const nav = document.querySelector('.bottom-nav');
      const bottom = nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight;
      const distance = bottom - top + extra;
      window.scrollBy({
        top: side === 'before' ? group.top - bottom - distance : group.bottom - top + distance,
        behavior: 'instant',
      });
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, { side, extra });
  }

  if (writable) {
    await today.evaluate((element) => {
      window.scrollBy({ top: element.offsetHeight * 0.7, behavior: 'instant' });
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await backToToday.waitFor({ state: 'hidden' });
  }

  for (const side of ['before', 'after']) {
    await scrollFromToday(side, -8);
    await backToToday.waitFor({ state: 'hidden' });
    await scrollFromToday(side, 8);
    await backToToday.waitFor();
    assert.ok((await backToToday.boundingBox()).height >= 44);
    await scrollFromToday(side, -8);
    await backToToday.waitFor({ state: 'hidden' });
    await scrollFromToday(side, 8);
    await backToToday.waitFor();
    if (width < 800) await backToToday.tap();
    else await backToToday.press('Enter');
    await checkPosition();
    await backToToday.waitFor({ state: 'hidden' });
  }
}
