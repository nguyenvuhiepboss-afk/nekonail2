import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE_DIR = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(WEBSITE_DIR, 'dist');

function resolveFirstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const PLAYWRIGHT_PATH = resolveFirstExisting([
  process.env.PLAYWRIGHT_MODULE,
  path.join(WEBSITE_DIR, 'node_modules/playwright'),
  '/home/javis/.npm/_npx/9833c18b2d85bc59/node_modules/playwright',
  '/home/javis/.npm/_npx/e41f203b7505f1fb/node_modules/playwright',
  '/home/javis/.npm/_npx/705bc6b22212b352/node_modules/playwright',
]);

const CHROMIUM_EXECUTABLE = resolveFirstExisting([
  process.env.CHROMIUM_PATH,
  '/home/javis/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome',
]);

const WRANGLER_BIN = resolveFirstExisting([
  process.env.WRANGLER_BIN,
  path.join(WEBSITE_DIR, 'node_modules/.bin/wrangler'),
  '/home/javis/.npm/_npx/51a813340f790e87/node_modules/.bin/wrangler',
]);

const AXE_PATH = resolveFirstExisting([
  process.env.AXE_PATH,
  path.join(WEBSITE_DIR, 'node_modules/axe-core/axe.min.js'),
  '/tmp/neko-axe-79008f91.R1EGJt/package/axe.min.js',
  '/tmp/neko-admin-tools.C26oJC/a11y/package/axe.min.js',
]);

if (!PLAYWRIGHT_PATH) throw new Error('Playwright module not found');
if (!WRANGLER_BIN) throw new Error('Wrangler binary not found');
if (!AXE_PATH) throw new Error('axe.min.js not found');

const { chromium } = require(PLAYWRIGHT_PATH);

const VIEWPORTS = [320, 390, 430, 768, 1440];
const SALON_ROUTES = {
  vi: '/lam-nail-chua-boc/',
  en: '/en/hanoi-nail-salon/',
  ko: '/ko/hanoi-nail-salon/',
  ja: '/ja/hanoi-nail-salon/',
};
const COURSE_ROUTES = {
  vi: '/dao-tao-nail-ha-noi/',
  en: '/en/nail-classes/',
  ko: '/ko/nail-classes/',
  ja: '/ja/nail-classes/',
};
const TIKTOK_URL = 'https://www.tiktok.com/@neko.nail';
const FACEBOOK_URL = 'https://facebook.com/nekonailchuaboc';
const SITE_ORIGIN = 'https://nekonail.vn';
const HERO_HEADINGS = {
  '/': 'Neko Nail',
  '/en/hanoi-nail-salon/': 'A nail salon in Hanoi for your own style',
  '/ko/hanoi-nail-salon/': '하노이에서 만나는 나만의 네일',
  '/ja/hanoi-nail-salon/': 'ハノイで自分らしいネイルを',
};

const BRAND_ROUTES = [
  '/',
  '/lam-nail-chua-boc/',
  ...Object.values(COURSE_ROUTES),
  '/lien-he/',
  '/cam-nang/',
  '/cam-nang/trang/2/',
  '/cam-nang/hoc-nail-tu-so-0/',
  '/cam-nang/mot-bo-mong-mot-cau-chuyen/',
  '/en/hanoi-nail-salon/',
  '/ko/hanoi-nail-salon/',
  '/ja/hanoi-nail-salon/',
];

const LEGAL_PAGES = [
  { route: '/terms-of-service/', title: 'Điều khoản dịch vụ', sections: 8 },
  { route: '/privacy-policy/', title: 'Chính sách bảo mật', sections: 9 },
];
const ALL_ROUTES = [...BRAND_ROUTES, '/mau-nail/', ...LEGAL_PAGES.map(({ route }) => route)];

const EXPECTED_CHANNELS = [
  FACEBOOK_URL,
  'https://www.instagram.com/neko.nail_art',
  'https://www.threads.net/@neko.nail_art',
];

const results = [];

function record(category, name, passed, details = '') {
  results.push({ category, name, passed, details });
  const tag = passed ? 'PASS' : 'FAIL';
  console.log(`[${tag}] [${category}] ${name}${details ? ` -- ${details}` : ''}`);
}

async function runCheck(category, name, fn) {
  try {
    const details = await fn();
    record(category, name, true, typeof details === 'string' ? details : '');
  } catch (err) {
    record(category, name, false, err instanceof Error ? err.message : String(err));
  }
}

async function startWrangler(port, bindings = {}) {
  const args = [
    'pages',
    'dev',
    DIST_DIR,
    '--port',
    String(port),
    '--ip',
    '127.0.0.1',
    '--no-show-interactive-dev-session',
  ];
  for (const [k, v] of Object.entries(bindings)) {
    args.push('--binding', `${k}=${v}`);
  }
  const proc = spawn(WRANGLER_BIN, args, {
    cwd: WEBSITE_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let logs = '';
  proc.stdout.on('data', chunk => {
    logs += chunk.toString();
  });
  proc.stderr.on('data', chunk => {
    logs += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Wrangler exited early (${proc.exitCode}): ${logs}`);
    }
    try {
      const res = await fetch(`${baseUrl}/`);
      if (res.ok) {
        return {
          baseUrl,
          stop: async () => {
            if (proc.exitCode === null) {
              proc.kill('SIGTERM');
              await new Promise(resolve => {
                const timer = setTimeout(() => {
                  if (proc.exitCode === null) proc.kill('SIGKILL');
                  resolve();
                }, 3000);
                proc.once('exit', () => {
                  clearTimeout(timer);
                  resolve();
                });
              });
            }
          },
        };
      }
    } catch {
      // Wait until server listens
    }
    await new Promise(r => setTimeout(r, 250));
  }
  proc.kill('SIGKILL');
  throw new Error(`Wrangler timed out starting on port ${port}: ${logs}`);
}

async function callMcp(baseUrl, body, headers = {}) {
  return fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function main() {
  const adminToken = 'e2e-test-admin-token-0123456789abcdef';
  const mainServer = await startWrangler(8791, {
    MCP_ADMIN_TOKEN: adminToken,
    MCP_RATE_LIMIT_READ: '200',
    MCP_RATE_LIMIT_WRITE: '30',
  });
  const baseUrl = mainServer.baseUrl;

  const browser = await chromium.launch({
    headless: true,
    ...(CHROMIUM_EXECUTABLE ? { executablePath: CHROMIUM_EXECUTABLE } : {}),
  });

  try {
    await runCheck('Header dropdowns', 'Navigation and locale controls across salon and course routes', async () => {
      const context = await browser.newContext({ reducedMotion: 'reduce' });
      try {
        await context.route('**/*', route => route.request().url().startsWith(`${baseUrl}/`)
          ? route.continue() : route.abort());
        const page = await context.newPage();
        const localeTrigger = page.locator('.locale-switcher > summary');
        const menuTrigger = page.locator('.mobile-nav > summary');

        async function checkDropdown(trigger, panel, where) {
          const id = await panel.getAttribute('id');
          assert.ok(id, where);
          assert.equal(await trigger.getAttribute('aria-controls'), id, where);
          const collapsed = trigger.and(page.locator('[aria-expanded="false"]'));
          const expanded = trigger.and(page.locator('[aria-expanded="true"]'));
          await collapsed.waitFor();
          assert.equal(await panel.isVisible(), false, where);
          const box = await trigger.boundingBox();
          assert.ok(box?.width >= 44 && box.height >= 44, where);

          await trigger.press('Space');
          await expanded.waitFor();
          await panel.waitFor({ state: 'visible' });
          const panelBox = await panel.boundingBox();
          assert.ok(panelBox.x >= 0 && panelBox.x + panelBox.width <= page.viewportSize().width, where);
          const links = panel.getByRole('link');
          await page.keyboard.press('Tab');
          assert.ok(await links.first().evaluate(link => link === document.activeElement), where);
          await page.keyboard.press('Escape');
          await collapsed.waitFor();
          await panel.waitFor({ state: 'hidden' });
          assert.ok(await trigger.evaluate(el => el === document.activeElement), where);

          await trigger.click();
          await expanded.waitFor();
          await page.mouse.click(4, 300);
          await collapsed.waitFor();
          await panel.waitFor({ state: 'hidden' });
        }

        for (const routes of [SALON_ROUTES, COURSE_ROUTES]) {
          for (const [locale, route] of Object.entries(routes)) {
            for (const width of VIEWPORTS) {
              const where = `${route} @${width}px`;
              await page.setViewportSize({ width, height: 900 });
              await page.goto(`${baseUrl}${route}`, { waitUntil: 'load' });
              assert.equal(await localeTrigger.count(), 1, where);
              assert.equal((await localeTrigger.textContent()).trim(), locale.toUpperCase(), where);
              const localePanel = page.locator('.locale-switcher nav');
              await checkDropdown(localeTrigger, localePanel, where);

              const nav = page.locator('.site-header').getByRole('navigation')
                .filter({ has: page.locator('a[href="/cam-nang/"]') });
              if (width < 1024) {
                const menuPanel = page.locator('.mobile-nav nav');
                await checkDropdown(menuTrigger, menuPanel, where);
                await menuTrigger.click();
                await localeTrigger.click();
                await menuPanel.waitFor({ state: 'hidden' });
                await localePanel.waitFor({ state: 'visible' });
                await menuTrigger.click();
                await localePanel.waitFor({ state: 'hidden' });
              } else {
                assert.equal(await menuTrigger.isVisible(), false, where);
              }
              await nav.waitFor();
              assert.equal(await nav.count(), 1, `${where} visible main navigation`);
              const linkedRoutes = routes === SALON_ROUTES ? COURSE_ROUTES : SALON_ROUTES;
              const menuHref = linkedRoutes[locale];
              await nav.locator(`a[href="${menuHref}"]`).click();
              await page.waitForURL(`${baseUrl}${menuHref}`);

              await localeTrigger.click();
              const links = localePanel.getByRole('link');
              await links.first().waitFor();
              assert.deepEqual(await links.evaluateAll(elements => elements.map(link => [
                link.getAttribute('hreflang'), link.getAttribute('href'), link.getAttribute('lang'),
              ])), Object.entries(linkedRoutes).map(([language, href]) => [language, href, language]), where);
              assert.equal(await localePanel.locator('[aria-current="page"]').getAttribute('hreflang'), locale, where);
              const languages = Object.keys(linkedRoutes);
              const nextLocale = languages[(languages.indexOf(locale) + 1) % languages.length];
              await localePanel.locator(`a[hreflang="${nextLocale}"]`).click();
              await page.waitForURL(`${baseUrl}${linkedRoutes[nextLocale]}`);
              assert.equal(await page.locator('html').getAttribute('lang'), nextLocale, where);
            }
          }
        }
        return `${2 * Object.keys(SALON_ROUTES).length * VIEWPORTS.length} checks across 4 locales and 5 viewports, including keyboard, outside click, and both navigation flows`;
      } finally {
        await context.close();
      }
    });

    await runCheck('Brand update', 'Facebook, heading rhythm, footer and decorative cats across locales', async () => {
      const context = await browser.newContext();
      const issues = [];
      try {
        const page = await context.newPage();
        page.on('pageerror', err => issues.push(err.message));
        await page.addInitScript(() => {
          window.cspViolations = [];
          document.addEventListener('securitypolicyviolation', event => {
            window.cspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`);
          });
        });

        for (const route of BRAND_ROUTES) {
          for (const width of HERO_HEADINGS[route] ? VIEWPORTS : [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
            assert.equal(response.status(), 200, route);
            await page.evaluate(() => document.fonts.ready);
            const where = `${route} @${width}px`;
            const metrics = await page.evaluate(() => {
              const facebookLinks = [...document.querySelectorAll('a[href]')].filter(link =>
                /(^|\.)facebook\.com$|^m\.me$/.test(new URL(link.href).hostname)
              );
              const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
              const eyebrowPairs = [...document.querySelectorAll('.eyebrow + :is(h1, h2, h3)')];
              const cats = [...document.querySelectorAll('.cat-mark')];
              const h1 = getComputedStyle(document.querySelector('main h1'));
              const body = getComputedStyle(document.body);
              return {
                facebook: facebookLinks.map(link => ({
                  url: link.getAttribute('href'),
                  safe: link.target !== '_blank' || (link.relList.contains('noopener') && link.relList.contains('noreferrer')),
                })),
                sameAs: graph.find(node => node['@type'] === 'NailSalon').sameAs.filter(url => url.includes('facebook.com')),
                gaps: eyebrowPairs.map(heading => heading.getBoundingClientRect().top -
                  heading.previousElementSibling.getBoundingClientRect().bottom),
                galleryGap: document.querySelector('#gallery-title')?.previousElementSibling?.classList.contains('eyebrow'),
                footerTxt: [...document.querySelectorAll('footer a')].some(link => new URL(link.href).pathname.endsWith('.txt')),
                catSizes: cats.map(cat => cat.getBoundingClientRect().width),
                catsDecorative: cats.every(cat => cat.getAttribute('aria-hidden') === 'true' && cat.getAttribute('focusable') === 'false'),
                bodySize: parseFloat(body.fontSize),
                h1Size: parseFloat(h1.fontSize),
                h1Leading: parseFloat(h1.lineHeight) / parseFloat(h1.fontSize),
                h1Tracking: h1.letterSpacing,
                locale: document.documentElement.lang,
                cspViolations: window.cspViolations,
              };
            });
            if (!metrics.facebook.length || metrics.facebook.some(link => link.url !== FACEBOOK_URL || !link.safe) ||
              metrics.sameAs.length !== 1 || metrics.sameAs[0] !== FACEBOOK_URL) issues.push(`${where} Facebook URL or sameAs`);
            const minGap = width < 768 ? 10 : 12;
            if ((route === '/' && !metrics.galleryGap) || metrics.gaps.some(gap => gap < minGap - 0.1)) {
              issues.push(`${where} eyebrow gaps: ${metrics.gaps.join(', ')}px`);
            }
            if (metrics.footerTxt) issues.push(`${where} .txt linked in footer`);
            const expectedSizes = route === '/' ? [28, 22, 20] : [20];
            if (HERO_HEADINGS[route]) {
              const size = width < 768 ? 24 : 28;
              expectedSizes.unshift(size);
              const heading = page.getByRole('heading', { level: 1, name: HERO_HEADINGS[route], exact: true });
              const cat = heading.locator('.cat-mark');
              const headingBox = await heading.count() === 1 ? await heading.boundingBox() : null;
              const catBox = await cat.count() === 1 ? await cat.boundingBox() : null;
              if (!headingBox || !catBox || catBox.height !== size || catBox.x < headingBox.x ||
                catBox.x + catBox.width > headingBox.x + headingBox.width) {
                issues.push(`${where} Hero icon size or alignment`);
              }
            }
            if (!metrics.catsDecorative || String(metrics.catSizes) !== String(expectedSizes)) {
              issues.push(`${where} decorative cat sizes: ${metrics.catSizes.join(', ')}px`);
            }
            if (metrics.bodySize < 16 || metrics.bodySize > 18 || metrics.h1Size > (route === '/' ? 80 : 64) ||
              (['ko', 'ja'].includes(metrics.locale) && (metrics.h1Leading < 1.24 || metrics.h1Tracking !== 'normal'))) {
              issues.push(`${where} heading or body typography`);
            }
            for (const violation of metrics.cspViolations) issues.push(`${where} ${violation}`);
            if ((await response.text()).includes('\u2014')) issues.push(`${where} em dash`);
          }
        }
        assert.equal(issues.length, 0, issues.join('\n'));
        return `${BRAND_ROUTES.length} routes at 320px and 1440px, all four locales`;
      } finally {
        await context.close();
      }
    });

    await runCheck('Localized courses', 'Static locale links, empty image slots, consulting channels and structured data', async () => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const sitemap = await (await fetch(`${baseUrl}/sitemap.xml`)).text();

        for (const [locale, route] of Object.entries(COURSE_ROUTES)) {
          const response = await page.goto(`${baseUrl}${route}`);
          assert.equal(response.status(), 200, route);
          assert.doesNotMatch(await response.text(), /học phí|tuition|수강료|수업료|受講料|学費|—/i, route);
          assert.equal(await page.locator('html').getAttribute('lang'), locale);
          assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), SITE_ORIGIN + route);
          assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${route}</loc>`), route);
          for (const [language, href] of Object.entries(COURSE_ROUTES)) {
            assert.equal(await page.locator(`.locale-switcher a[hreflang="${language}"]`).getAttribute('href'), href);
            assert.equal(await page.locator(`link[hreflang="${language}"]`).getAttribute('href'), SITE_ORIGIN + href);
          }

          const slots = page.locator('main .photo-slot');
          assert.equal(await slots.count(), 3);
          assert.equal(await slots.locator('img').count(), 0);
          assert.equal(await slots.first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(239, 225, 217)');

          const cta = page.locator('main [data-dialog="course-dialog"]').first();
          await cta.focus();
          await cta.press('Enter');
          const dialog = page.locator('#course-dialog[open]');
          await dialog.waitFor();
          assert.deepEqual(await dialog.locator('.social-cards a').evaluateAll(links => links.map(link => link.href)), EXPECTED_CHANNELS);
          await page.keyboard.press('Escape');

          const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
          const salon = graph.find(node => node['@type'] === 'NailSalon');
          assert.ok(salon.sameAs.includes(TIKTOK_URL));
          assert.equal(salon.hasOfferCatalog, undefined);
        }

        await page.goto(baseUrl);
        assert.equal(await page.locator('main a[href*="tiktok.com"]').getAttribute('href'), TIKTOK_URL);
        const hero = page.locator('.hero-photo');
        assert.match(await hero.getAttribute('alt'), /xoắn/);
        await page.goto(`${baseUrl}/lam-nail-chua-boc/`);
        const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
        const salon = graph.find(node => node['@type'] === 'NailSalon');
        const offers = salon.hasOfferCatalog.itemListElement.flatMap(group => group.itemListElement);
        assert.equal(offers.length, 17);
        for (const { priceSpecification } of offers) {
          assert.equal(priceSpecification.priceCurrency, 'VND');
          assert.ok(priceSpecification.unitText);
          assert.ok(Number.isFinite(priceSpecification.price) ||
            (priceSpecification.minPrice > 0 && priceSpecification.maxPrice >= priceSpecification.minPrice));
        }
        return 'Verified VI/EN/KO/JA, keyboard CTA with CSP enforced, TikTok, hero alt and 17 service offers';
      } finally {
        await context.close();
      }
    });

    // 1. Viewports 320/390/430/768/1440px for all routes
    await runCheck('1. Viewports & Responsive', `All ${ALL_ROUTES.length} routes x ${VIEWPORTS.length} viewports: no horizontal overflow, mobile CTA visibility, no broken images/errors`, async () => {
      const issues = [];
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();

      for (const route of ALL_ROUTES) {
        const consoleErrors = [];
        const pageErrors = [];
        const failedRequests = [];

        const onConsole = msg => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        };
        const onPageError = err => pageErrors.push(err.message);
        const onReqFailed = req => {
          const url = req.url();
          const errText = req.failure()?.errorText ?? '';
          if (url.startsWith(baseUrl) && errText !== 'net::ERR_ABORTED') {
            failedRequests.push(`${req.method()} ${url}: ${errText}`);
          }
        };

        page.on('console', onConsole);
        page.on('pageerror', onPageError);
        page.on('requestfailed', onReqFailed);

        for (const width of VIEWPORTS) {
          await page.setViewportSize({ width, height: 900 });
          const response = await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
          if (!response || response.status() !== 200) {
            issues.push(`${route} @${width}px HTTP ${response?.status()}`);
            continue;
          }
          await page.evaluate(() => document.fonts.ready);

          // Scroll each visible image into view so lazy images load, then verify naturalWidth > 0
          await page.evaluate(async () => {
            const visibleImgs = [...document.querySelectorAll('img')].filter(img => {
              const rect = img.getBoundingClientRect();
              return img.getClientRects().length > 0 && rect.width > 0 && rect.height > 0;
            });
            for (const img of visibleImgs) {
              if (!img.complete || img.naturalWidth === 0) {
                img.scrollIntoView({ behavior: 'instant', block: 'center' });
                await new Promise(resolve => {
                  if (img.complete && img.naturalWidth > 0) return resolve();
                  img.addEventListener('load', resolve, { once: true });
                  img.addEventListener('error', resolve, { once: true });
                  setTimeout(resolve, 4000);
                });
              }
            }
            window.scrollTo(0, 0);
          });

          const metrics = await page.evaluate(() => {
            const doc = document.documentElement;
            const mobileCta = document.querySelector('.mobile-cta');
            const ctaStyle = mobileCta ? getComputedStyle(mobileCta) : null;
            const ctaRect = mobileCta ? mobileCta.getBoundingClientRect() : null;
            const brokenImgs = [...document.querySelectorAll('img')]
              .filter(img => {
                const rect = img.getBoundingClientRect();
                if (img.getClientRects().length === 0 || rect.width === 0 || rect.height === 0) return false;
                return !img.complete || img.naturalWidth === 0;
              })
              .map(img => img.getAttribute('src'));

            return {
              scrollWidth: doc.scrollWidth,
              clientWidth: doc.clientWidth,
              hasMobileCta: Boolean(mobileCta),
              ctaDisplay: ctaStyle?.display ?? null,
              ctaHeight: ctaRect?.height ?? 0,
              brokenImgs,
            };
          });

          if (metrics.scrollWidth > metrics.clientWidth) {
            issues.push(`${route} @${width}px overflow: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`);
          }
          if (!metrics.hasMobileCta) {
            issues.push(`${route} @${width}px missing .mobile-cta`);
          } else if (width < 768) {
            if (metrics.ctaDisplay === 'none' || metrics.ctaHeight <= 0) {
              issues.push(`${route} @${width}px .mobile-cta should be visible (display=${metrics.ctaDisplay}, h=${metrics.ctaHeight})`);
            }
          } else {
            if (metrics.ctaDisplay !== 'none') {
              issues.push(`${route} @${width}px .mobile-cta should be hidden >= 48rem (display=${metrics.ctaDisplay})`);
            }
          }
          if (metrics.brokenImgs.length > 0) {
            issues.push(`${route} @${width}px broken images: ${metrics.brokenImgs.join(', ')}`);
          }
        }

        if (consoleErrors.length > 0) issues.push(`${route} console errors: ${consoleErrors.join(' | ')}`);
        if (pageErrors.length > 0) issues.push(`${route} page errors: ${pageErrors.join(' | ')}`);
        if (failedRequests.length > 0) issues.push(`${route} failed local requests: ${failedRequests.join(' | ')}`);

        page.off('console', onConsole);
        page.off('pageerror', onPageError);
        page.off('requestfailed', onReqFailed);
      }

      await context.close();
      assert.equal(issues.length, 0, issues.join('\n'));
      return `${ALL_ROUTES.length * VIEWPORTS.length} checks (${ALL_ROUTES.length} routes x ${VIEWPORTS.length} viewports) passed with 0 overflow, 0 broken images, correct <48rem mobile-cta visibility`;
    });

    // 2. No-JS scenario
    await runCheck('2. No-JS Degradation', 'Content, 17 HTML price items, 3 booking links, and navigation work with JS disabled', async () => {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 800 } });
      const page = await context.newPage();

      // Home page
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      const homeH1 = await page.locator('main h1').textContent();
      assert.ok(homeH1 && homeH1.trim().length > 0, 'Home H1 missing with JS off');
      const fallbackLinks = await page.locator('#booking .social-cards a').evaluateAll(els => els.map(el => el.href));
      assert.deepEqual(fallbackLinks, EXPECTED_CHANNELS, `Booking fallback links mismatch: ${fallbackLinks}`);

      // Navigate via header link to pricing without JS
      await page.locator('.mobile-nav > summary').click();
      await page.locator('.mobile-nav a[href="/lam-nail-chua-boc/"]').click();
      await page.waitForURL('**/lam-nail-chua-boc/');
      const priceRowCount = await page.locator('table.price-table tbody tr').count();
      assert.equal(priceRowCount, 17, `Expected 17 price rows, got ${priceRowCount}`);

      // Switch to EN via locale switcher without JS
      await page.locator('.locale-switcher > summary').click();
      await page.locator('.locale-switcher a[href="/en/hanoi-nail-salon/"]').click();
      await page.waitForURL('**/en/hanoi-nail-salon/');
      const enRows = await page.locator('table.price-table tbody tr').count();
      assert.equal(enRows, 17, `Expected 17 EN price rows, got ${enRows}`);

      // Traverse all course locales and open their contact fallback without JS.
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator(`.desktop-nav a[href="${COURSE_ROUTES.en}"]`).click();
      await page.waitForURL(`**${COURSE_ROUTES.en}`);
      for (const [locale, route] of Object.entries(COURSE_ROUTES)) {
        await page.locator('.locale-switcher > summary').click();
        await page.locator(`.locale-switcher a[hreflang="${locale}"]`).click();
        await page.waitForURL(`**${route}`);
        await page.locator('main a[href="#course"]').first().click();
        const fallback = page.locator('#course:target .social-cards a');
        assert.deepEqual(await fallback.evaluateAll(links => links.map(link => link.href)), EXPECTED_CHANNELS);
        assert.ok(await fallback.first().isVisible(), `Course contact fallback hidden on ${route}`);
      }

      // Courses, Contact, Blog, KO, JA
      for (const route of ['/dao-tao-nail-ha-noi/', '/lien-he/', '/cam-nang/', '/ko/hanoi-nail-salon/', '/ja/hanoi-nail-salon/']) {
        const res = await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
        assert.equal(res?.status(), 200, `${route} failed with JS off`);
        const h1Text = await page.locator('main h1').textContent();
        assert.ok(h1Text && h1Text.trim().length > 0, `${route} missing H1 with JS off`);
      }

      // Blog pagination without JS: 15 items on page 1, navigate to page 2
      await page.goto(`${baseUrl}/cam-nang/`, { waitUntil: 'domcontentloaded' });
      assert.equal(await page.locator('.blog-card').count(), 15, 'Expected 15 blog cards on /cam-nang/ with JS off');
      await page.locator('[data-blog-pagination] a[href="/cam-nang/trang/2/"]').first().click();
      await page.waitForURL('**/cam-nang/trang/2/');
      assert.ok((await page.locator('.blog-card').count()) >= 1, 'Expected articles on /cam-nang/trang/2/ with JS off');

      await context.close();
      return 'Home, pricing (17 HTML rows), booking fallback (3 channels), EN/KO/JA, courses, contact, blog navigation all verified with JS disabled';
    });

    // 3. HTTP 404 (including removed legacy policy paths)
    await runCheck('3. HTTP 404 & Noindex', 'Non-existent paths return HTTP 404 with noindex', async () => {
      for (const badPath of ['/khong-ton-tai/', '/en/missing-page-404']) {
        const res = await fetch(`${baseUrl}${badPath}`, { redirect: 'manual' });
        assert.equal(res.status, 404, `Expected 404 for ${badPath}, got ${res.status}`);
        const html = await res.text();
        assert.match(html, /name="robots"\s+content="noindex"/, `404 page missing noindex for ${badPath}`);
      }

      return 'HTTP 404 with noindex verified on both missing routes';
    });

    await runCheck('Legal pages', 'Vietnamese content, footer navigation, contrast and legacy redirects', async () => {
      const context = await browser.newContext({ reducedMotion: 'reduce' });
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('console', message => {
          if (message.type() === 'error') errors.push(message.text());
        });
        page.on('pageerror', error => errors.push(error.message));
        await page.exposeFunction('recordPolicyViolation', violation => errors.push(violation));
        await page.addInitScript(() => {
          document.addEventListener('securitypolicyviolation', event => {
            window.recordPolicyViolation(`${event.effectiveDirective}: ${event.blockedURI}`);
          });
        });
        const axeSource = fs.readFileSync(AXE_PATH, 'utf8');
        let minBorderContrast = Infinity;

        for (const { route, title, sections } of LEGAL_PAGES) {
          const target = await page.request.get(`${baseUrl}${route}`, { maxRedirects: 0 });
          assert.equal(target.status(), 200, route);
          const legacy = await page.request.get(`${baseUrl}${route.slice(0, -1)}.html`, { maxRedirects: 0 });
          assert.equal(legacy.status(), 301, route);
          assert.equal(new URL(legacy.headers().location, baseUrl).pathname, route);
          const shortUrl = await page.request.get(`${baseUrl}${route.slice(0, -1)}`);
          assert.equal(shortUrl.status(), 200, route);
          assert.equal(shortUrl.url(), `${baseUrl}${route}`);

          for (const width of [320, 390, 1440]) {
            const where = `${route} @${width}px`;
            await page.setViewportSize({ width, height: 900 });
            await page.goto(`${baseUrl}/`);
            await page.locator('.site-footer').getByRole('link', { name: title, exact: true }).click();
            await page.waitForURL(`${baseUrl}${route}`, { waitUntil: 'load' });
            await page.evaluate(() => document.fonts.ready);

            const main = page.getByRole('main');
            const other = LEGAL_PAGES.find(entry => entry.route !== route);
            assert.ok(await main.getByRole('heading', { level: 1, name: title, exact: true }).isVisible(), where);
            assert.equal(await main.getByRole('heading', { level: 2 }).count(), sections, where);
            assert.equal(await main.getByRole('listitem').count(), 3, where);
            assert.equal(await main.getByText('Cập nhật lần cuối: 18/11/2026', { exact: true }).count(), 1, where);
            assert.ok(await main.locator('.notice').isVisible(), where);
            assert.equal(await main.getByRole('link', { name: 'Messenger' }).getAttribute('href'),
              'https://m.me/1172504779269989', where);
            assert.equal(await main.getByRole('link', { name: other.title }).getAttribute('href'), other.route, where);
            assert.equal(await page.title(), `${title} | Neko Nail Studio`, where);
            assert.equal(await page.locator('meta[name="description"]').getAttribute('content'),
              `${title} của Neko Nail Studio.`, where);
            assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), `${SITE_ORIGIN}${route}`, where);
            assert.equal(await page.locator('html').getAttribute('lang'), 'vi', where);
            assert.equal(await page.locator('link[hreflang]').count(), 0, where);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), where);

            await page.evaluate(axeSource);
            const contrast = await page.evaluate(() => window.axe.run({ runOnly: ['color-contrast'] }));
            assert.deepEqual(contrast.violations.map(rule => rule.nodes.map(node => node.target)), [], where);

            const backLink = main.getByRole('link', { name: 'Về trang chính' });
            const borderContrast = await backLink.evaluate(link => {
              function luminance(rgb) {
                const [r, g, b] = rgb.match(/\d+/g).map(channel => {
                  const value = Number(channel) / 255;
                  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
                });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
              }
              const button = getComputedStyle(link);
              const border = luminance(button.borderTopColor);
              return Math.min(...[button.backgroundColor, getComputedStyle(document.body).backgroundColor]
                .map(color => {
                  const surface = luminance(color);
                  return (Math.max(border, surface) + 0.05) / (Math.min(border, surface) + 0.05);
                }));
            });
            assert.ok(borderContrast >= 3, `${where} border contrast ${borderContrast.toFixed(2)}:1`);
            minBorderContrast = Math.min(minBorderContrast, borderContrast);

            await backLink.click();
            await page.waitForURL(`${baseUrl}/`);
          }
        }

        for (const home of Object.values(SALON_ROUTES)) {
          await page.goto(`${baseUrl}${home}`);
          for (const { route, title } of LEGAL_PAGES) {
            const link = page.locator('.site-footer').getByRole('link', { name: title, exact: true });
            assert.equal(await link.getAttribute('lang'), 'vi', home);
            assert.equal(await link.getAttribute('href'), route, home);
          }
        }
        assert.deepEqual(errors, []);
        return `6 viewport/route checks, canonical HTTP 200 and one-hop legacy redirects, minimum back-link border contrast ${minBorderContrast.toFixed(2)}:1, no overflow or console/CSP errors`;
      } finally {
        await context.close();
      }
    });

    // 4. Accessibility with axe-core
    await runCheck('4. Accessibility (axe-core)', `Scan all ${ALL_ROUTES.length} routes for WCAG violations (0 critical/serious)`, async () => {
      const axeSource = fs.readFileSync(AXE_PATH, 'utf8');
      const context = await browser.newContext({ bypassCSP: true, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();

      const seriousOrCritical = [];
      const minorOrModerate = [];

      async function scan(label, scope) {
        const axeResult = await page.evaluate(scope => {
          return window.axe.run(scope ?? document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          });
        }, scope);

        for (const v of axeResult.violations) {
          const summary = `${label}: [${v.impact}] ${v.id} (${v.nodes.length} nodes) - ${v.help}`;
          if (v.impact === 'critical' || v.impact === 'serious') {
            seriousOrCritical.push(summary);
          } else {
            minorOrModerate.push(summary);
          }
        }
      }
      for (const route of ALL_ROUTES) {
        await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(axeSource);
        await scan(route);
      }

      await page.setViewportSize({ width: 320, height: 900 });
      for (const route of Object.values(SALON_ROUTES)) {
        await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(axeSource);
        for (const dropdown of ['mobile-nav', 'locale-switcher']) {
          await page.locator(`.${dropdown} > summary`).click();
          await page.locator(`.${dropdown}[open] .dropdown-panel a`).first().waitFor();
          await scan(`${route} ${dropdown} open`, '.site-header');
        }
      }

      await context.close();
      assert.equal(seriousOrCritical.length, 0, seriousOrCritical.join('\n'));
      const extra = minorOrModerate.length > 0 ? `; moderate/minor: ${minorOrModerate.join(' | ')}` : '';
      return `0 critical/serious violations across ${ALL_ROUTES.length} routes and 8 open dropdown states${extra}`;
    });

    // 5. Interactive UI flows
    await runCheck('5a. Booking & Course Dialog + FAQ chips', 'Booking dialog shows 3 channels in order, thumbnail on look click, course dialog & FAQ 3 chips', async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('.hero a.btn-primary[data-dialog="booking-dialog"][aria-haspopup="dialog"]').waitFor();

      // Hero booking CTA -> #booking-dialog
      await page.locator('.hero a.btn-primary[data-dialog="booking-dialog"]').click();
      const bookingDialog = page.locator('#booking-dialog');
      await bookingDialog.waitFor({ state: 'visible' });
      const links = await bookingDialog.locator('.social-cards a').evaluateAll(els => els.map(e => e.href));
      assert.deepEqual(links, EXPECTED_CHANNELS, `Dialog channel order mismatch: ${links}`);
      assert.equal(await bookingDialog.locator('input[type="date"], input[type="time"], textarea').count(), 0, 'Unexpected form/textarea in booking dialog');
      assert.equal(await bookingDialog.locator('[data-selected-look]').isVisible(), false, 'Selected look should be hidden on generic booking click');
      await bookingDialog.locator('.dialog-close').click();
      await bookingDialog.waitFor({ state: 'hidden' });

      // Click first nail look card -> thumbnail preview visible
      const firstLookLink = page.locator('.gallery-grid .look-card a').first();
      const expectedTitle = (await firstLookLink.locator('.look-caption').textContent())?.replace('↗', '').trim();
      await firstLookLink.click();
      await bookingDialog.waitFor({ state: 'visible' });
      const preview = bookingDialog.locator('[data-selected-look]');
      assert.equal(await preview.isVisible(), true, 'Selected look thumbnail should be visible');
      const lookName = (await preview.locator('[data-look-name]').textContent())?.trim();
      assert.equal(lookName, expectedTitle, `Preview look name mismatch: ${lookName} !== ${expectedTitle}`);
      const thumbSrc = await preview.locator('img').getAttribute('src');
      assert.ok(thumbSrc && thumbSrc.length > 0, 'Thumbnail src missing');
      await bookingDialog.locator('.dialog-close').click();

      // FAQ 3 chips on home (2nd FAQ is booking question with showBookingChips: true)
      const bookingFaq = page.locator('.faq-grid details').nth(1);
      await bookingFaq.locator('summary').click();
      const faqChips = await bookingFaq.locator('.social-chips a').evaluateAll(els => els.map(e => e.href));
      assert.deepEqual(faqChips, EXPECTED_CHANNELS, `Home FAQ chips mismatch: ${faqChips}`);

      // Course dialog & FAQ chips on /dao-tao-nail-ha-noi/
      await page.goto(`${baseUrl}/dao-tao-nail-ha-noi/`, { waitUntil: 'domcontentloaded' });
      await page.locator('a[data-dialog="course-dialog"][aria-haspopup="dialog"]').first().waitFor();
      await page.locator('a[data-dialog="course-dialog"]').first().click();
      const courseDialog = page.locator('#course-dialog');
      await courseDialog.waitFor({ state: 'visible' });
      const courseLinks = await courseDialog.locator('.social-cards a').evaluateAll(els => els.map(e => e.href));
      assert.deepEqual(courseLinks, EXPECTED_CHANNELS, `Course dialog links mismatch: ${courseLinks}`);
      await courseDialog.locator('.dialog-close').click();

      const courseFaqWithChips = page.locator('.faq-grid details:has(.social-chips)').first();
      await courseFaqWithChips.locator('summary').click();
      const courseFaqChips = await courseFaqWithChips.locator('.social-chips a').evaluateAll(els => els.map(e => e.href));
      assert.deepEqual(courseFaqChips, EXPECTED_CHANNELS, `Course FAQ chips mismatch: ${courseFaqChips}`);

      await context.close();
      return 'Booking dialog, look thumbnail preview, course dialog, and FAQ 3-chip order verified';
    });

    await runCheck('5b. Copy address + Gallery & Price filters + Lightbox', 'Copy address updates clipboard/status; gallery (6->filtered) and price table (4 groups/17 items->filtered) + lightbox work', async () => {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      const page = await context.newPage();

      // Gallery filter on /
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('#mau-nail [data-filters]:not([hidden])').waitFor();
      const totalLooks = await page.locator('.gallery-grid [data-filter-item]').count();
      assert.equal(totalLooks, 6, `Expected 6 gallery looks, got ${totalLooks}`);
      for (const style of ['soft', 'sparkle', 'art']) {
        await page.locator(`#mau-nail button[data-filter="${style}"]`).click();
        const visibleCount = await page.locator('.gallery-grid [data-filter-item]:not([hidden])').count();
        const wrongCount = await page.locator(`.gallery-grid [data-filter-item]:not([data-filter-item="${style}"]):not([hidden])`).count();
        assert.ok(visibleCount > 0 && wrongCount === 0, `Gallery filter ${style} failed (visible=${visibleCount}, wrong=${wrongCount})`);
      }
      await page.locator('#mau-nail button[data-filter="all"]').click();
      assert.equal(await page.locator('.gallery-grid [data-filter-item]:not([hidden])').count(), 6);

      // Price filter & lightbox on /lam-nail-chua-boc/
      await page.goto(`${baseUrl}/lam-nail-chua-boc/`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-filters]:not([hidden])').waitFor();
      assert.equal(await page.locator('.price-group').count(), 4);
      assert.equal(await page.locator('.price-table tbody tr').count(), 17);
      for (const cat of ['basic', 'ext', 'design', 'charm']) {
        await page.locator(`button[data-filter="${cat}"]`).click();
        const visibleGroups = await page.locator('.price-group:not([hidden])').count();
        assert.equal(visibleGroups, 1, `Expected 1 visible price group for ${cat}, got ${visibleGroups}`);
      }
      await page.locator('button[data-filter="all"]').click();
      assert.equal(await page.locator('.price-group:not([hidden])').count(), 4);

      await page.locator('a[data-dialog="price-lightbox"]').first().click();
      await page.locator('#price-lightbox').waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const img = document.querySelector('#price-lightbox img');
        return img && img.complete && img.naturalWidth > 0;
      });
      await page.locator('#price-lightbox .dialog-close').click();

      // Copy address on /lien-he/
      await page.goto(`${baseUrl}/lien-he/`, { waitUntil: 'domcontentloaded' });
      const copyBtn = page.locator('[data-copy-address]:not([hidden])');
      await copyBtn.waitFor();
      assert.equal(await copyBtn.isVisible(), true, 'Copy address button should be visible');
      await copyBtn.click();
      const copyStatus = page.locator('[data-copy-status]:not([hidden])');
      await copyStatus.waitFor();
      const statusText = (await copyStatus.textContent())?.trim();
      assert.equal(statusText, 'Đã sao chép địa chỉ.');
      const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(clipboardText, '11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội');

      await context.close();
      return 'Gallery filter (6 looks), price filter (4 groups / 17 rows), price lightbox, and copy address clipboard verified';
    });

    await runCheck('5c. Blog pagination & newest-first order', 'Blog shows 15 newest articles on page 1, paginates to page 2, and filters across all published posts', async () => {
      const snapshotRes = await fetch(`${baseUrl}/data/articles.json`);
      assert.equal(snapshotRes.status, 200);
      const snapshot = await snapshotRes.json();
      const expectedSlugs = snapshot.articles.map(article => article.slug);
      assert.ok(expectedSlugs.length > 15, `Expected > 15 published articles to verify pagination, got ${expectedSlugs.length}`);

      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await context.newPage();
        const cspViolations = [];
        page.on('pageerror', err => cspViolations.push(err.message));
        await page.addInitScript(() => {
          window.blogCspViolations = [];
          document.addEventListener('securitypolicyviolation', event => {
            window.blogCspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`);
          });
        });

        await page.goto(`${baseUrl}/cam-nang/`, { waitUntil: 'domcontentloaded' });
        await page.locator('[data-blog-list] [data-filters]:not([hidden])').waitFor();

        const page1Hrefs = await page.locator('.blog-card h3 a').evaluateAll(links => links.map(el => el.getAttribute('href')));
        assert.equal(page1Hrefs.length, 15, `Expected 15 cards on page 1, got ${page1Hrefs.length}`);
        assert.deepEqual(page1Hrefs, expectedSlugs.slice(0, 15).map(slug => `/cam-nang/${slug}/`));
        assert.equal(await page.locator('link[rel="next"]').getAttribute('href'), `${SITE_ORIGIN}/cam-nang/trang/2/`);
        assert.equal(await page.locator('[data-blog-pagination] [aria-current="page"]').textContent(), '1');

        await page.locator('[data-blog-pagination] a[href="/cam-nang/trang/2/"]').first().click();
        await page.waitForURL(`${baseUrl}/cam-nang/trang/2/`);
        const page2Hrefs = await page.locator('.blog-card h3 a').evaluateAll(links => links.map(el => el.getAttribute('href')));
        assert.deepEqual(page2Hrefs, expectedSlugs.slice(15, 30).map(slug => `/cam-nang/${slug}/`));
        assert.equal(await page.locator('link[rel="prev"]').getAttribute('href'), `${SITE_ORIGIN}/cam-nang/`);

        // Category filter from page 1 searches across all pages (including Học nail)
        await page.goto(`${baseUrl}/cam-nang/`, { waitUntil: 'domcontentloaded' });
        await page.locator('[data-blog-list] [data-filters]:not([hidden])').waitFor();
        for (const category of ['Mẫu nail', 'Chăm sóc móng', 'Học nail']) {
          const expectedCategorySlugs = snapshot.articles
            .filter(article => article.category === category)
            .slice(0, 15)
            .map(article => `/cam-nang/${article.slug}/`);
          await page.locator(`[data-blog-list] button[data-filter="${category}"]`).click();
          const actualHrefs = await page.locator('.blog-card h3 a').evaluateAll(links => links.map(el => el.getAttribute('href')));
          assert.deepEqual(actualHrefs, expectedCategorySlugs, `Category ${category} order/items mismatch`);
        }

        await page.locator('[data-blog-list] button[data-filter="all"]').click();
        const restoredHrefs = await page.locator('.blog-card h3 a').evaluateAll(links => links.map(el => el.getAttribute('href')));
        assert.deepEqual(restoredHrefs, expectedSlugs.slice(0, 15).map(slug => `/cam-nang/${slug}/`));

        const runtimeViolations = await page.evaluate(() => window.blogCspViolations);
        assert.deepEqual([...cspViolations, ...runtimeViolations], []);
        return `Verified 15/page split (${expectedSlugs.length} posts), newest-first ordering, page 2 navigation, and category filters`;
      } finally {
        await context.close();
      }
    });

    // 6. SEO / GEO / Agent Readiness
    await runCheck('6a. Static GEO/SEO files', 'robots.txt, sitemap.xml, llms.txt, llms-full.txt, /.well-known/mcp.json, /.well-known/ai-catalog.json valid', async () => {
      const robotsRes = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(robotsRes.status, 200);
      const robots = await robotsRes.text();
      for (const token of ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Sitemap: https://nekonail.vn/sitemap.xml']) {
        assert.ok(robots.includes(token), `robots.txt missing ${token}`);
      }

      const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
      assert.equal(sitemapRes.status, 200);
      const sitemap = await sitemapRes.text();
      const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
      assert.ok(locs.length >= 10, `Expected >=10 sitemap URLs, got ${locs.length}`);
      for (const expectedPath of [
        'https://nekonail.vn/',
        'https://nekonail.vn/lam-nail-chua-boc/',
        'https://nekonail.vn/dao-tao-nail-ha-noi/',
        'https://nekonail.vn/lien-he/',
        'https://nekonail.vn/cam-nang/',
        'https://nekonail.vn/en/hanoi-nail-salon/',
        'https://nekonail.vn/ko/hanoi-nail-salon/',
        'https://nekonail.vn/ja/hanoi-nail-salon/',
        ...LEGAL_PAGES.map(({ route }) => `${SITE_ORIGIN}${route}`),
      ]) {
        assert.ok(locs.includes(expectedPath), `sitemap.xml missing ${expectedPath}`);
      }

      for (const txtPath of ['/llms.txt', '/llms-full.txt']) {
        const res = await fetch(`${baseUrl}${txtPath}`);
        assert.equal(res.status, 200, `${txtPath} HTTP ${res.status}`);
        const text = await res.text();
        assert.ok(text.includes('09:00-19:30') && text.includes('/mcp'), `${txtPath} missing hours or /mcp`);
      }

      const mcpJsonRes = await fetch(`${baseUrl}/.well-known/mcp.json`);
      assert.equal(mcpJsonRes.status, 200);
      const mcpJson = await mcpJsonRes.json();
      assert.equal(mcpJson.url, 'https://nekonail.vn/mcp');
      assert.equal(mcpJson.tools.publicReadOnly.length, 7);
      assert.equal(mcpJson.tools.administrative.length, 2);

      const aiCatRes = await fetch(`${baseUrl}/.well-known/ai-catalog.json`);
      assert.equal(aiCatRes.status, 200);
      const aiCat = await aiCatRes.json();
      assert.deepEqual(aiCat.languages, ['vi', 'en', 'ko', 'ja']);

      return `robots.txt, sitemap.xml (${locs.length} URLs), llms.txt, llms-full.txt, mcp.json, ai-catalog.json verified`;
    });

    await runCheck('6b. Head metadata, hreflang, rel=ai-catalog, JSON-LD @graph', 'Home rel=ai-catalog, bidirectional hreflang on 4 salon pages, JSON-LD @graph WebSite/NailSalon/hasOfferCatalog/BreadcrumbList/BlogPosting', async () => {
      const homeHtml = await (await fetch(`${baseUrl}/`)).text();
      assert.match(homeHtml, /<link\s+rel="ai-catalog"\s+href="\/\.well-known\/ai-catalog\.json"/);

      const salonPaths = ['/lam-nail-chua-boc/', '/en/hanoi-nail-salon/', '/ko/hanoi-nail-salon/', '/ja/hanoi-nail-salon/'];
      for (const p of salonPaths) {
        const html = await (await fetch(`${baseUrl}${p}`)).text();
        for (const hl of ['vi', 'en', 'ko', 'ja', 'x-default']) {
          assert.ok(html.includes(`hreflang="${hl}"`), `${p} missing hreflang="${hl}"`);
        }
      }

      // Parse JSON-LD on Home, Pricing, and Blog Post
      const parseGraph = html => {
        const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
        assert.ok(match, 'Missing JSON-LD script');
        return JSON.parse(match[1])['@graph'];
      };

      const homeGraph = parseGraph(homeHtml);
      const webSite = homeGraph.find(n => n['@type'] === 'WebSite');
      const salon = homeGraph.find(n => n['@type'] === 'NailSalon');
      assert.deepEqual(webSite?.inLanguage, ['vi', 'en', 'ko', 'ja']);
      assert.equal(salon?.openingHoursSpecification?.closes, '19:30');
      assert.ok(salon?.hasMap, 'NailSalon missing hasMap');
      assert.equal(salon?.hasOfferCatalog, undefined, 'Home should keep service pricing on the menu');
      assert.equal(salon?.priceRange, undefined, 'Home should keep service pricing on the menu');

      const pricingHtml = await (await fetch(`${baseUrl}/lam-nail-chua-boc/`)).text();
      const pricingGraph = parseGraph(pricingHtml);
      const pricingSalon = pricingGraph.find(n => n['@type'] === 'NailSalon');
      assert.equal(pricingSalon?.hasOfferCatalog?.itemListElement?.length, 4, 'OfferCatalog should have 4 groups');
      assert.equal(pricingSalon?.priceRange, '1.000đ - 200.000đ');
      assert.ok(pricingGraph.some(n => n['@type'] === 'BreadcrumbList'), 'Pricing page missing BreadcrumbList');

      const postHtml = await (await fetch(`${baseUrl}/cam-nang/hoc-nail-tu-so-0/`)).text();
      const postGraph = parseGraph(postHtml);
      assert.ok(postGraph.some(n => n['@type'] === 'BlogPosting'), 'Article page missing BlogPosting');

      return 'rel=ai-catalog, 4-locale bidirectional hreflang, and JSON-LD @graph schemas verified';
    });

    await runCheck('6c. Search appearance', 'Square favicon, homepage copy and indexable main menu URLs', async () => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      try {
        const page = await context.newPage();
        await page.goto(baseUrl);
        assert.match(await page.title(), /Neko Nail.*Tiệm nail Hàn - Nhật.*Hà Nội/);
        const description = await page.locator('meta[name="description"]').getAttribute('content');
        assert.match(description, /Xem mẫu móng thật, tra bảng giá và nhắn tiệm để đặt lịch/);
        assert.ok(description.length >= 145 && description.length <= 160);
        assert.match(await page.locator('.hero .intro').textContent(), /xem mẫu móng thật, tra bảng giá.*đặt lịch/);

        const favicon = page.locator('head link[rel="icon"]');
        assert.equal(await favicon.getAttribute('sizes'), '96x96');
        const icon = await fetch(new URL(await favicon.getAttribute('href'), baseUrl));
        assert.equal(icon.status, 200);
        assert.match(icon.headers.get('content-type'), /^image\/png/);
        const image = Buffer.from(await icon.arrayBuffer());
        assert.equal(image.toString('ascii', 12, 16), 'IHDR');
        assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [96, 96]);

        const menuPaths = await page.locator('.desktop-nav a').evaluateAll(links =>
          links.map(link => link.getAttribute('href'))
        );
        assert.deepEqual(menuPaths, ['/mau-nail/', '/lam-nail-chua-boc/', '/dao-tao-nail-ha-noi/', '/cam-nang/', '/lien-he/']);
        const sitemap = await (await fetch(`${baseUrl}/sitemap.xml`)).text();
        for (const route of menuPaths) {
          const response = await page.goto(`${baseUrl}${route}`);
          assert.equal(response.status(), 200, route);
          assert.doesNotMatch(response.headers()['x-robots-tag'] ?? '', /noindex|none/i, route);
          const robots = await page.locator('meta[name="robots"]').evaluateAll(tags => tags.map(tag => tag.content).join(','));
          assert.doesNotMatch(robots, /noindex|none/i, route);
          assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), SITE_ORIGIN + route);
          assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${route}</loc>`), route);
          assert.equal(await page.locator('main h1').count(), 1, route);
        }

        await page.goto(`${baseUrl}/mau-nail/`);
        assert.equal(await page.locator('.gallery-grid .look-card').count(), 6);
        return '96 × 96 PNG and all 5 static menu routes verified';
      } finally {
        await context.close();
      }
    });

    await runCheck('6d. Google Tag Manager', 'GTM-KZS8XJ2R loads once per route with strict CSP hash and zero violations', async () => {
      const crypto = await import('node:crypto');
      const gtmSrc = 'https://www.googletagmanager.com/gtm.js?id=GTM-KZS8XJ2R';
      const headersText = fs.readFileSync(path.join(WEBSITE_DIR, 'public/_headers'), 'utf8');
      const cspLine = headersText.split('\n').find(line => line.trim().startsWith('Content-Security-Policy:')) ?? '';
      assert.ok(cspLine.includes('https://www.googletagmanager.com'), 'CSP missing googletagmanager.com');
      const scriptSrc = cspLine.match(/script-src\s+([^;]+)/)?.[1] ?? '';
      assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'script-src must not use unsafe-inline');

      const allHtml = [];
      for (const route of ALL_ROUTES) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 200, route);
        const html = await res.text();
        allHtml.push({ route, html });
        const matches = html.match(/googletagmanager\.com\/gtm\.js\?id=GTM-KZS8XJ2R/g) ?? [];
        assert.equal(matches.length, 1, `${route} expected 1 GTM script, got ${matches.length}`);
        const inlineMatch = html.match(/<script>([\s\S]*?window\.dataLayer[\s\S]*?)<\/script>/);
        assert.ok(inlineMatch, `${route} missing GTM inline init script`);
        for (const scriptMatch of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
          const attrs = scriptMatch[1];
          if (/\bsrc\s*=/.test(attrs)) continue;
          if (/type\s*=\s*["'](?:application\/ld\+json|application\/json)["']/.test(attrs)) continue;
          const expectedHash = `'sha256-${crypto.createHash('sha256').update(scriptMatch[2], 'utf8').digest('base64')}'`;
          assert.ok(scriptSrc.includes(expectedHash), `${route} CSP script-src missing ${expectedHash}`);
        }
      }

      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const gtmRequests = [];
        let gtmStatus = null;
        await page.addInitScript(() => {
          window.gtmCspViolations = [];
          document.addEventListener('securitypolicyviolation', event => {
            window.gtmCspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`);
          });
        });
        page.on('request', req => {
          if (req.url() === gtmSrc) gtmRequests.push(req.url());
        });
        page.on('response', res => {
          if (res.url() === gtmSrc) gtmStatus = res.status();
        });
        await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' }).catch(() => {});
        await page.waitForTimeout(1000);
        const state = await page.evaluate(() => ({
          tagCount: document.querySelectorAll('head script[src="https://www.googletagmanager.com/gtm.js?id=GTM-KZS8XJ2R"]').length,
          hasDataLayer: Array.isArray(window.dataLayer),
          hasGtag: typeof window.gtag === 'function',
          containerLoaded: Boolean(window.google_tag_manager?.['GTM-KZS8XJ2R']),
          violations: window.gtmCspViolations,
        }));
        assert.equal(state.tagCount, 1);
        assert.equal(gtmRequests.length, 1);
        assert.equal(state.hasDataLayer, true);
        assert.equal(state.hasGtag, true);
        assert.deepEqual(state.violations, []);
        if (gtmStatus === 200) {
          assert.equal(state.containerLoaded, true, 'GTM-KZS8XJ2R did not initialize after HTTP 200');
        }
        return `${allHtml.length} routes verified (1 tag each, hash matched, no unsafe-inline), 0 CSP violations, gtm.js HTTP ${gtmStatus ?? 'unreachable'}`;
      } finally {
        await context.close();
      }
    });

    // 7. Remote MCP Server (/mcp)
    await runCheck('7a. /mcp Streamable HTTP protocol & auth (401 on missing/wrong token)', 'OPTIONS 204, GET 405, initialize, tools/list (9 tools), 401 on missing/invalid Bearer token', async () => {
      const optRes = await fetch(`${baseUrl}/mcp`, { method: 'OPTIONS' });
      assert.equal(optRes.status, 204);

      const getRes = await fetch(`${baseUrl}/mcp`, { method: 'GET' });
      assert.equal(getRes.status, 405);

      const initRes = await callMcp(baseUrl, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', clientInfo: { name: 'e2e', version: '1.0' } },
      });
      assert.equal(initRes.status, 200);
      const initBody = await initRes.json();
      assert.equal(initBody.result.serverInfo.name, 'nekonail-mcp');

      const listRes = await callMcp(baseUrl, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.result.tools.length, 9);

      // Missing & wrong Bearer token -> 401 for both write tools
      for (const toolName of ['create_article_draft', 'update_studio_data']) {
        const noAuthRes = await callMcp(baseUrl, {
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: { name: toolName, arguments: {} },
        });
        assert.equal(noAuthRes.status, 401, `Expected 401 without token for ${toolName}, got ${noAuthRes.status}`);
        assert.ok(noAuthRes.headers.get('www-authenticate')?.includes('Bearer'));

        const badAuthRes = await callMcp(
          baseUrl,
          { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: toolName, arguments: {} } },
          { Authorization: 'Bearer invalid-token' },
        );
        assert.equal(badAuthRes.status, 401, `Expected 401 with bad token for ${toolName}, got ${badAuthRes.status}`);
      }

      return 'OPTIONS 204, GET 405, initialize, tools/list (9), and HTTP 401 on missing/wrong Bearer token verified';
    });

    await runCheck('7b. /mcp 5 public tools (studio, services, designs, course, booking) + 2 admin tools with valid token', 'get_studio_info, list_services(17), list_designs(6), get_course_overview, get_booking_links(3), create_article_draft, update_studio_data', async () => {
      const callTool = async (name, args = {}, headers = {}) => {
        const res = await callMcp(baseUrl, {
          jsonrpc: '2.0',
          id: Math.floor(Math.random() * 10000),
          method: 'tools/call',
          params: { name, arguments: args },
        }, headers);
        return { res, body: await res.json() };
      };

      const studio = await callTool('get_studio_info', { locale: 'vi' });
      assert.equal(studio.res.status, 200);
      assert.equal(studio.body.result.structuredContent.closes, '19:30');
      assert.equal(studio.body.result.structuredContent.opens, '09:00');

      const services = await callTool('list_services', { locale: 'vi' });
      assert.equal(services.res.status, 200);
      assert.equal(services.body.result.structuredContent.totalItems, 17);

      const designs = await callTool('list_designs', { locale: 'vi' });
      assert.equal(designs.res.status, 200);
      assert.equal(designs.body.result.structuredContent.totalDesigns, 6);

      const course = await callTool('get_course_overview', { locale: 'vi' });
      assert.equal(course.res.status, 200);
      assert.ok(course.body.result.structuredContent.pendingFields.length >= 4);

      const booking = await callTool('get_booking_links', { locale: 'vi' });
      assert.equal(booking.res.status, 200);
      assert.deepEqual(booking.body.result.structuredContent.channels.map(c => c.url), EXPECTED_CHANNELS);

      const draft = await callTool(
        'create_article_draft',
        {
          slug: 'e2e-test-draft',
          locale: 'vi',
          intentId: 'e2e',
          title: 'E2E Test Draft',
          description: 'Mo ta thu nghiem',
          category: 'Mẫu nail',
          coverAlt: 'Anh thu nghiem',
          sources: ['https://www.instagram.com/neko.nail_art/'],
          targetPath: '/lam-nail-chua-boc/',
          body: 'Noi dung bai viet thu nghiem.',
        },
        { Authorization: `Bearer ${adminToken}` },
      );
      assert.equal(draft.res.status, 200);
      assert.notEqual(draft.body.result.isError, true);
      assert.equal(draft.body.result.structuredContent.status, 'draft');

      const update = await callTool(
        'update_studio_data',
        {
          section: 'hours',
          summary: 'Verify opening hours',
          changes: { opens: '09:00', closes: '19:30' },
        },
        { Authorization: `Bearer ${adminToken}` },
      );
      assert.equal(update.res.status, 200);
      assert.notEqual(update.body.result.isError, true);
      assert.equal(update.body.result.structuredContent.status, 'pending_review');

      return '5 public read tools and 2 authorized write tools verified';
    });

    await runCheck('7c. /mcp public article tools (list_articles, get_article) against live dist ASSETS', 'list_articles and get_article return published articles from /data/articles.json', async () => {
      const listRes = await callMcp(baseUrl, {
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'list_articles', arguments: {} },
      });
      const listBody = await listRes.json();
      assert.equal(listRes.status, 200);
      assert.notEqual(listBody.result?.isError, true, 'list_articles returned isError=true');
      const articlesData = listBody.result.structuredContent;
      assert.equal(articlesData.snapshotAvailable, true, `snapshotAvailable=false (dist/data/articles.json missing in build output; returned ${articlesData.totalArticles} articles)`);
      assert.ok(articlesData.totalArticles >= 3, `Expected >= 3 published articles, got ${articlesData.totalArticles}`);
      for (const art of articlesData.articles ?? []) {
        if ('status' in art) {
          assert.equal(art.status, 'published', `Unexpected non-published article status for ${art.slug}`);
        }
      }

      const getRes = await callMcp(baseUrl, {
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: 'hoc-nail-tu-so-0' } },
      });
      const getBody = await getRes.json();
      assert.equal(getRes.status, 200);
      assert.notEqual(getBody.result?.isError, true, 'get_article failed for hoc-nail-tu-so-0');
      const articleDetail = getBody.result.structuredContent;
      assert.equal(articleDetail?.slug, 'hoc-nail-tu-so-0', `Unexpected slug: ${articleDetail?.slug}`);
      assert.ok(typeof articleDetail?.body === 'string' && articleDetail.body.length > 0, 'get_article returned empty body');
      return `snapshotAvailable=true, ${articlesData.totalArticles} published articles returned`;
    });

    await runCheck('7d. /mcp Rate Limiting (HTTP 429 + Retry-After) and fail-closed 503 when MCP_ADMIN_TOKEN unset', 'Enforces 429 on read/write buckets and 503 when token is unset', async () => {
      const rlServer = await startWrangler(8792, {
        MCP_RATE_LIMIT_READ: '10',
        MCP_RATE_LIMIT_WRITE: '2',
      });
      try {
        // Without MCP_ADMIN_TOKEN -> 503 fail-closed (also consumes 1 write-bucket slot)
        const unconf = await callMcp(rlServer.baseUrl, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'create_article_draft', arguments: {} },
        });
        assert.equal(unconf.status, 503, `Expected 503 when MCP_ADMIN_TOKEN unset, got ${unconf.status}`);

        // Exhaust write bucket (limit=2; 1 already consumed above => within 2 more calls must hit 429)
        let write429 = false;
        let writeRetryAfter = null;
        for (let i = 0; i < 3; i++) {
          const r = await callMcp(rlServer.baseUrl, {
            jsonrpc: '2.0',
            id: 50 + i,
            method: 'tools/call',
            params: { name: 'update_studio_data', arguments: {} },
          });
          if (r.status === 429) {
            write429 = true;
            writeRetryAfter = r.headers.get('retry-after');
            break;
          }
        }
        assert.equal(write429, true, 'Expected HTTP 429 on write bucket');

        // Exhaust read bucket (limit=10)
        let read429 = false;
        let readRetryAfter = null;
        for (let i = 0; i < 12; i++) {
          const r = await callMcp(rlServer.baseUrl, { jsonrpc: '2.0', id: 100 + i, method: 'ping' });
          if (r.status === 429) {
            read429 = true;
            readRetryAfter = r.headers.get('retry-after');
            break;
          }
        }
        assert.equal(read429, true, 'Expected HTTP 429 on read bucket');
        assert.ok(readRetryAfter && Number(readRetryAfter) >= 1, `Expected valid Retry-After header, got ${readRetryAfter}`);
        return `503 fail-closed, write-bucket 429 (Retry-After: ${writeRetryAfter}s), and read-bucket 429 (Retry-After: ${readRetryAfter}s) verified`;
      } finally {
        await rlServer.stop();
      }
    });
  } finally {
    await browser.close();
    await mainServer.stop();
  }

  const passedCount = results.filter(r => r.passed).length;
  const failedCount = results.filter(r => !r.passed).length;
  console.log(`\nSUMMARY: ${passedCount}/${results.length} passed, ${failedCount} failed.`);

  const reportLines = [
    '# Neko Nail Website E2E Test Report',
    '',
    `- **Passed:** ${passedCount}/${results.length}`,
    `- **Failed:** ${failedCount}`,
    `- **Runtime:** Astro static build (\`dist/\`) + Cloudflare Pages Functions (\`wrangler pages dev\`) + Playwright Chromium`,
    '',
    '| Category | Check | Result | Details |',
    '|---|---|---|---|',
    ...results.map(r => `| ${r.category} | ${r.name} | ${r.passed ? 'PASS' : 'FAIL'} | ${r.details.replaceAll('|', '\\|').replaceAll('\n', '; ')} |`),
    '',
  ];
  fs.mkdirSync(path.join(WEBSITE_DIR, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(WEBSITE_DIR, 'docs/e2e-report.md'), reportLines.join('\n'), 'utf8');

  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
