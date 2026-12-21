# Neko Nail Website E2E Test Report

- **Passed:** 18/18
- **Failed:** 0
- **Runtime:** Astro static build (`dist/`) + Cloudflare Pages Functions (`wrangler pages dev`) + Playwright Chromium

| Category | Check | Result | Details |
|---|---|---|---|
| Header dropdowns | Navigation and locale controls across salon and course routes | PASS | 40 checks across 4 locales and 5 viewports, including keyboard, outside click, and both navigation flows |
| Brand update | Facebook, heading rhythm, footer and decorative cats across locales | PASS | 14 routes at 320px and 1440px, all four locales |
| Localized courses | Static locale links, empty image slots, consulting channels and structured data | PASS | Verified VI/EN/KO/JA, keyboard CTA with CSP enforced, TikTok, hero alt and 17 service offers |
| 1. Viewports & Responsive | All 17 routes x 5 viewports: no horizontal overflow, mobile CTA visibility, no broken images/errors | PASS | 85 checks (17 routes x 5 viewports) passed with 0 overflow, 0 broken images, correct <48rem mobile-cta visibility |
| 2. No-JS Degradation | Content, 17 HTML price items, 3 booking links, and navigation work with JS disabled | PASS | Home, pricing (17 HTML rows), booking fallback (3 channels), EN/KO/JA, courses, contact, blog navigation all verified with JS disabled |
| 3. HTTP 404 & Noindex | Non-existent paths return HTTP 404 with noindex | PASS | HTTP 404 with noindex verified on both missing routes |
| Legal pages | Vietnamese content, footer navigation, contrast and legacy redirects | PASS | 6 viewport/route checks, canonical HTTP 200 and one-hop legacy redirects, minimum back-link border contrast 3.28:1, no overflow or console/CSP errors |
| 4. Accessibility (axe-core) | Scan all 17 routes for WCAG violations (0 critical/serious) | PASS | 0 critical/serious violations across 17 routes and 8 open dropdown states |
| 5a. Booking & Course Dialog + FAQ chips | Booking dialog shows 3 channels in order, thumbnail on look click, course dialog & FAQ 3 chips | PASS | Booking dialog, look thumbnail preview, course dialog, and FAQ 3-chip order verified |
| 5b. Copy address + Gallery & Price filters + Lightbox | Copy address updates clipboard/status; gallery (6->filtered) and price table (4 groups/17 items->filtered) + lightbox work | PASS | Gallery filter (6 looks), price filter (4 groups / 17 rows), price lightbox, and copy address clipboard verified |
| 6a. Static GEO/SEO files | robots.txt, sitemap.xml, llms.txt, llms-full.txt, /.well-known/mcp.json, /.well-known/ai-catalog.json valid | PASS | robots.txt, sitemap.xml (29 URLs), llms.txt, llms-full.txt, mcp.json, ai-catalog.json verified |
| 6b. Head metadata, hreflang, rel=ai-catalog, JSON-LD @graph | Home rel=ai-catalog, bidirectional hreflang on 4 salon pages, JSON-LD @graph WebSite/NailSalon/hasOfferCatalog/BreadcrumbList/BlogPosting | PASS | rel=ai-catalog, 4-locale bidirectional hreflang, and JSON-LD @graph schemas verified |
| 6c. Search appearance | Square favicon, homepage copy and indexable main menu URLs | PASS | 96 × 96 PNG and all 5 static menu routes verified |
| 6d. Google Tag Manager | GTM-KZS8XJ2R loads once per route with strict CSP hash and zero violations | PASS | 17 routes verified (1 tag each, hash matched, no unsafe-inline), 0 CSP violations, gtm.js HTTP 200 |
| 7a. /mcp Streamable HTTP protocol & auth (401 on missing/wrong token) | OPTIONS 204, GET 405, initialize, tools/list (9 tools), 401 on missing/invalid Bearer token | PASS | OPTIONS 204, GET 405, initialize, tools/list (9), and HTTP 401 on missing/wrong Bearer token verified |
| 7b. /mcp 5 public tools (studio, services, designs, course, booking) + 2 admin tools with valid token | get_studio_info, list_services(17), list_designs(6), get_course_overview, get_booking_links(3), create_article_draft, update_studio_data | PASS | 5 public read tools and 2 authorized write tools verified |
| 7c. /mcp public article tools (list_articles, get_article) against live dist ASSETS | list_articles and get_article return published articles from /data/articles.json | PASS | snapshotAvailable=true, 15 published articles returned |
| 7d. /mcp Rate Limiting (HTTP 429 + Retry-After) and fail-closed 503 when MCP_ADMIN_TOKEN unset | Enforces 429 on read/write buckets and 503 when token is unset | PASS | 503 fail-closed, write-bucket 429 (Retry-After: 60s), and read-bucket 429 (Retry-After: 60s) verified |
