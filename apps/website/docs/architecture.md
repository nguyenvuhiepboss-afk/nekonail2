# Kiến trúc kỹ thuật website Neko Nail (`apps/website/`)

Tài liệu chốt kiến trúc Astro 5 tĩnh ngày 20/12/2026 cho monorepo `nguyenvuhiepboss-afk/nekonail2` (commit gốc `eceeb06` trên `main`).
Phạm vi bắt buộc: chỉ làm việc trong `apps/website/`, tuyệt đối không chỉnh sửa `apps/admin/`.

## 1. Kết quả kiểm tra đầu vào và hiện trạng

### 4 tài liệu đặc tả đã đọc đủ

| Tài liệu | Trạng thái | Ghi chú kiến trúc |
|---|---|---|
| `operations/dac-ta-ky-thuat-website-neko-nail.md` | Đủ (257 dòng) | Chốt kiến trúc Astro tĩnh, bảng màu, iframe Maps (mục 3), 17 mục bảng giá (mục 4), SEO/GEO (mục 5), Remote MCP (mục 9) |
| `operations/quy-tac-thiet-ke-web-neko-nail.md` | Đủ | Chốt nhận diện kem-đỏ mận, `--border-ui: #967E70`, font Playfair Display + Plus Jakarta Sans, quy tắc không đẩy giá, thứ tự 6 ảnh |
| `exports/neko-nail-demo/index.html` | Đủ (2862 dòng) | Chuẩn UI/UX duy nhất: 14 key `ASSETS` (base64), font WOFF2 nhúng, `PRICE_DATA` 17 mục, `LOOK_ASSETS` 7 ID (1 hero + 6 thư viện), `translations` EN/KO/JA, iframe Maps |
| `exports/neko-nail-demo/bai-mau-neko-nail.md` | Đủ | Mẫu frontmatter Markdown (`slug`, `locale`, `intentId`, `title`, `description`, `category`, `author`, `coverAlt`, `sources`, `targetPath`, `status`) |

Tài liệu phụ đã đối chiếu: `operations/ke-hoach-seo-geo-neko-nail.md` và `README.md` của monorepo.

### Hiện trạng `apps/website/` tại commit `eceeb06`

- Chỉ có khung tối thiểu: `package.json` (`astro: ^5.0.0`, Node `>=20`), `astro.config.mjs` (`site: 'https://nekonail.vn'`, `output: 'static'`), `tsconfig.json` (`extends: astro/tsconfigs/strict`), `public/robots.txt`, `src/pages/index.astro`, `src/pages/404.astro`.
- **Chưa cài `node_modules`** (Node cục bộ `v22.23.4`, npm `10.9.9`). Chưa có `@astrojs/check`, `typescript`, `@cloudflare/workers-types`.
- **Giờ hiển thị**: `09:00–19:30`, lấy từ `src/data/business.ts` và dùng cùng ký tự en dash trong `src/components/Hero.astro`.
- **Tệp xác minh TikTok**: bản sao nguyên byte từ `nekonail.vn` nằm trong `public/`.

### Điểm lệch giữa các tài liệu cần thống nhất

1. **Tên route demo vs production**: bản demo dùng SPA hash (`/bang-gia`, `/hoc-nail`, `/blog`, `/blog/<slug>`). Bản Astro production bắt buộc dùng route tĩnh có dấu `/` cuối: `/lam-nail-chua-boc/`, `/dao-tao-nail-ha-noi/`, `/cam-nang/`, `/cam-nang/<slug>/`, `/lien-he/`, `/en/hanoi-nail-salon/`, `/ko/hanoi-nail-salon/`, `/ja/hanoi-nail-salon/`.
2. **`status` bài viết mẫu**: `bai-mau-neko-nail.md` để `status: draft`, trong khi đặc tả yêu cầu `/cam-nang/`, `sitemap.xml`, `llms.txt` và MCP `list_articles`/`get_article` chỉ trả bài `status: published`. Khi tạo 3 bài mẫu, giữ rõ quy tắc lọc này (chủ tiệm xác nhận trước khi đổi `status: published`).
3. **`public/robots.txt` vs `src/pages/robots.txt.ts`**: hiện có tệp tĩnh `public/robots.txt`. Chỉ giữ một trong hai (ưu tiên sinh động bằng `src/pages/robots.txt.ts` và xóa `public/robots.txt`, hoặc cập nhật trực tiếp `public/robots.txt` nếu không cần logic build-time) để tránh xung đột output Astro.
4. **Dữ liệu `priceRange` trong JSON-LD**: demo đặt `"priceRange": "1.000đ - 200.000đ"` trong JSON-LD `NailSalon`. Tuyệt đối không đưa giá vào `<title>`, `<meta name="description">`, `og:description`, Hero, dải 4 thông tin nhanh, thanh dính đáy mobile hay FAQ đầu trang chủ.
5. **Dữ liệu còn chờ chủ tiệm xác nhận** (không tự bịa):
   - 3 ảnh lớp học trang `/dao-tao-nail-ha-noi/` (bàn thực hành, buổi học trực tiếp, thành phẩm học viên).
   - 1 ảnh mặt tiền/biển hiệu thật thay ảnh minh họa ở `/lien-he/`.
   - Học phí, số buổi, thời lượng buổi, sĩ số, lịch khai giảng, chính sách học thử/bảo lưu.
   - Bảng giá HTML trình bày trung tính, dùng tên dịch vụ, đơn vị và giá theo bảng gốc.
   - Số điện thoại (nếu công khai), thời lượng làm móng trung bình, phương thức thanh toán.
   - Rà soát ngôn ngữ bản địa (`en`, `ko`, `ja`).

## 2. Sơ đồ kiến trúc tổng thể

```mermaid
flowchart LR
  subgraph SSoT["Single Source of Truth (apps/website/src/)"]
    DATA["src/data/*.ts (pure TS, 0 Astro imports)"]
    CONTENT["src/content/articles/<locale>/*.md"]
    ASSETS["src/assets/ (WOFF2 + ảnh tối ưu)"]
  end

  subgraph Build["Astro 5 Static Build (dist/)"]
    PAGES["src/pages/ (HTML tĩnh, 404.html)"]
    SEO["sitemap.xml, robots.txt, llms.txt, llms-full.txt"]
    SNAP["dist/data/articles.json (chỉ status: published)"]
    WK[".well-known/mcp.json & ai-catalog.json"]
  end

  subgraph Runtime["Cloudflare Pages (nekonail.vn)"]
    CDN["Static Assets + _redirects + _headers"]
    MCP["functions/mcp.ts (Streamable HTTP /mcp)"]
    SECRETS["Cloudflare Secrets (MCP_ADMIN_TOKEN)"]
  end

  DATA --> PAGES
  DATA --> SEO
  DATA --> MCP
  CONTENT --> PAGES
  CONTENT --> SEO
  CONTENT --> SNAP
  ASSETS --> PAGES
  SNAP -->|env.ASSETS.fetch| MCP
  SECRETS --> MCP
  PAGES --> CDN
  SEO --> CDN
  WK --> CDN
```

### Quy tắc Astro config (`astro.config.mjs`)

- `site: 'https://nekonail.vn'`
- `output: 'static'`
- `build: { format: 'directory' }` (xuất `/<route>/index.html` và `404.astro` -> `dist/404.html` để Cloudflare Pages trả HTTP 404 thật)
- `trailingSlash: 'always'` (khớp đặc tả slug ASCII có `/` cuối).
- Quyết định bỏ `public/_redirects` tạm thời: vì chưa có nội dung chính sách được duyệt để tạo `/privacy-policy/` và `/terms-of-service/`, không giữ rule `308` trỏ vào trang `404`; các đường dẫn cũ trả HTTP `404` kèm `noindex`. Khi có trang chính sách thật (hoặc trước khi cắt DNS nếu cần tương thích URL cũ), bổ sung trang đích kèm redirect 1 bước `/privacy-policy.html -> /privacy-policy/`.

## 3. Sơ đồ route VI / EN / KO / JA và ma trận `hreflang`

Nguồn dữ liệu định tuyến duy nhất: `apps/website/src/data/routes.ts`.

| Route production | Locale | Mục đích | Cụm `hreflang` | Canonical |
|---|---|---|---|---|
| `/` | `vi` | Trang chủ thương hiệu (Hero, 4 thông tin nhanh, thư viện 6 mẫu, thẻ Học nail, thẻ Đến tiệm + Maps gọn, FAQ 4 câu, 3 bài Blog) | Không gắn giả (chỉ tự canonical) | `https://nekonail.vn/` |
| `/lam-nail-chua-boc/` | `vi` | Dịch vụ & bảng giá 17 hạng mục HTML lọc 4 nhóm + ảnh gốc phóng to + quy trình đặt lịch 3 bước | Cụm `salon` (`vi`, `en`, `ko`, `ja`, `x-default`) | `https://nekonail.vn/lam-nail-chua-boc/` |
| `/en/hanoi-nail-salon/` | `en` | Landing dịch vụ tiếng Anh (giá VND, giờ `09:00-19:30`, giữ địa chỉ tiếng Việt) | Cụm `salon` (`vi`, `en`, `ko`, `ja`, `x-default`) | `https://nekonail.vn/en/hanoi-nail-salon/` |
| `/ko/hanoi-nail-salon/` | `ko` | Landing dịch vụ tiếng Hàn (giá VND, giờ `09:00-19:30`, giữ địa chỉ tiếng Việt) | Cụm `salon` (`vi`, `en`, `ko`, `ja`, `x-default`) | `https://nekonail.vn/ko/hanoi-nail-salon/` |
| `/ja/hanoi-nail-salon/` | `ja` | Landing dịch vụ tiếng Nhật (giá VND, giờ `09:00-19:30`, giữ địa chỉ tiếng Việt) | Cụm `salon` (`vi`, `en`, `ko`, `ja`, `x-default`) | `https://nekonail.vn/ja/hanoi-nail-salon/` |
| `/dao-tao-nail-ha-noi/` | `vi` | Trang Học nail với ba ô chờ ảnh và CTA tư vấn | Cụm `course` | `https://nekonail.vn/dao-tao-nail-ha-noi/` |
| `/en/nail-classes/` | `en` | Trang Học nail tiếng Anh | Cụm `course`, đích `x-default` | `https://nekonail.vn/en/nail-classes/` |
| `/ko/nail-classes/` | `ko` | Trang Học nail tiếng Hàn | Cụm `course` | `https://nekonail.vn/ko/nail-classes/` |
| `/ja/nail-classes/` | `ja` | Trang Học nail tiếng Nhật | Cụm `course` | `https://nekonail.vn/ja/nail-classes/` |
| `/lien-he/` | `vi` | Địa chỉ + Sao chép + Mở Google Maps + ảnh mặt tiền minh họa + iframe Maps trực tiếp + 4 thẻ MXH (bỏ khung ghi chú riêng khách Hàn/Nhật) | Không gắn giả | `https://nekonail.vn/lien-he/` |
| `/cam-nang/` | `vi` | Danh sách Blog lọc 4 nhóm (`Tất cả / Mẫu nail / Chăm sóc móng / Học nail`), chỉ hiện bài `published` | Không gắn giả | `https://nekonail.vn/cam-nang/` |
| `/cam-nang/<slug>/` | `vi` | Chi tiết bài cẩm nang (`status: published`) kèm `BlogPosting` JSON-LD | Không gắn giả | `https://nekonail.vn/cam-nang/<slug>/` |
| `/404.html` (`404.astro`) | `vi` | Trang 404 trả HTTP 404 thật | `noindex` | Không đưa vào sitemap |
| `/privacy-policy`, `/terms-of-service` | `vi` | Tạm bỏ (`public/_redirects` đã xóa để tránh `308 -> 404`); URL cũ trả `404` + `noindex` cho tới khi bổ sung trang chính sách thật | Không | Chờ nội dung được duyệt |

### Quy tắc `hreflang` hai chiều và `LocaleSwitcher`

- Chỉ **4 trang dịch vụ tương đương** phát `<link rel="alternate" hreflang="...">` đầy đủ 5 thẻ (tự trỏ + 3 ngôn ngữ còn lại + `x-default`):
  - `vi`: `https://nekonail.vn/lam-nail-chua-boc/`
  - `en`: `https://nekonail.vn/en/hanoi-nail-salon/`
  - `ko`: `https://nekonail.vn/ko/hanoi-nail-salon/`
  - `ja`: `https://nekonail.vn/ja/hanoi-nail-salon/`
  - `x-default`: `https://nekonail.vn/en/hanoi-nail-salon/` (fallback quốc tế cho trình duyệt ngoài `vi/en/ko/ja`).
- `<xhtml:link rel="alternate" hreflang="...">` trong `sitemap.xml` phải lấy từ chính `SALON_HREFLANG_LINKS` trong `src/data/routes.ts` để đảm bảo khớp 100% với thẻ `<link>` trong HTML.
- `LocaleSwitcher` dùng thẻ `<a href="..." hreflang="..." lang="...">` thật (hoạt động cả khi tắt JS):
  - Từ `/`, `/dao-tao-nail-ha-noi/`, `/lien-he/`, `/cam-nang/` khi chọn `EN/KO/JA` -> dẫn sang `/en/hanoi-nail-salon/`, `/ko/hanoi-nail-salon/`, `/ja/hanoi-nail-salon/`.
  - Từ `/en|ko|ja/hanoi-nail-salon/` khi chọn `VI` -> dẫn về `/lam-nail-chua-boc/`.

## 4. Cấu trúc dữ liệu dùng chung tại `apps/website/src/data/`

Nguyên tắc bắt buộc: **tất cả file trong `src/data/` là TypeScript thuần**, không import `astro:*`, không dùng API trình duyệt (`window`/`document`). Nhờ đó cả Astro static build lẫn Cloudflare Pages Function `apps/website/functions/mcp.ts` đều import trực tiếp được cùng một nguồn sự thật.

| File | Trách nhiệm | Bên dùng chính |
|---|---|---|
| `src/data/types.ts` | Toàn bộ type/interface dùng chung (đã tạo) | Astro, Content Collections, MCP, SEO |
| `src/data/routes.ts` | Hằng `SITE_ORIGIN`, `ROUTES`, `NAV_ITEMS`, `SALON_HREFLANG_LINKS`, helper `getSalonHreflang()`, `getLocaleSwitchHref()` (đã tạo) | Layouts, Header, Footer, LocaleSwitcher, Sitemap |
| `src/data/business.ts` | Thông tin tiệm (`Neko Nail`, địa chỉ `11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội`, giờ `09:00-19:30`, `mapsUrl`, `mapsEmbedSrc`, `socialLinks` 4 kênh, `bookingChannels` đúng thứ tự FB/IG/Threads, `quickFacts` 4 ô) | Hero, FactsStrip, LienHe, BookingDialog, JSON-LD, MCP (`get_studio_info`, `get_booking_links`) |
| `src/data/prices.ts` | `PRICE_GROUPS` đúng 4 nhóm (`basic`: 5, `ext`: 4, `design`: 5, `charm`: 3 = 17 hạng mục) đa ngôn ngữ `vi/en/ko/ja`, kèm `popular?: boolean` có thể bật/tắt tập trung | PriceTables, `/en|ko|ja/hanoi-nail-salon/`, JSON-LD `hasOfferCatalog`, MCP (`list_services`) |
| `src/data/gallery.ts` | `HERO_LOOK` (`jelly-swirl`, `DgZ9Rz4o-7O`) và `GALLERY_LOOKS` đúng thứ tự 6 mẫu (`pastel-pearl`, `cherry-flower`, `pearl-flower`, `fig-red`, `amber-brown`, `smoky-flower`) + filter (`all/soft/sparkle/art`) + ánh xạ file ảnh trong `src/assets/` | Hero, NailGallery, BookingDialog thumbnail, MCP (`list_designs`) |
| `src/data/courses.ts` | Cấu trúc landing page Học nail (3 nhóm đồng cảm, 2 hướng học, 3 chặng thực hành, 3 điểm tại studio, 3 bước tư vấn, 3 ô chờ ảnh, trạng thái chờ lịch học `pendingFields`, FAQ kèm `showBookingChips: true`) | `/dao-tao-nail-ha-noi/`, CourseDialog, MCP (`get_course_overview`) |
| `src/data/faqs.ts` | FAQ trang chủ (4 câu, không đẩy giá) và FAQ học nail; cờ `showBookingChips` để render 3 chip kênh chat trực tiếp | Trang chủ, `/dao-tao-nail-ha-noi/` |
| `src/data/i18n/{vi,en,ko,ja}.ts` | Chuỗi UI, metadata SEO, nội dung định vị 4 ngôn ngữ (không chứa em dash, không đẩy giá ở vùng đầu trang chủ) | Pages, Components, SeoHead |

## 5. Cấu hình Content Collections cho `/cam-nang/`

Đặt tại `apps/website/src/content.config.ts` (tạo đồng thời cùng thư mục `src/content/articles/vi/` để loader `glob` của Astro 5 không báo cảnh báo thư mục trống).

```ts
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const articles = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/articles' }),
  schema: z.object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    locale: z.enum(['vi', 'en', 'ko', 'ja']).default('vi'),
    intentId: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1).max(200),
    category: z.enum(['Mẫu nail', 'Chăm sóc móng', 'Học nail']),
    author: z.string().default('Neko Nail'),
    publishedAt: z.coerce.date().optional(),
    updatedAt: z.coerce.date().optional(),
    cover: z.string().optional(),
    coverAlt: z.string().min(1),
    sources: z.array(z.string().url()).default([]),
    targetPath: z.string().startsWith('/'),
    status: z.enum(['draft', 'review', 'published']).default('draft'),
  }),
});

export const collections = { articles };
```

### Quy tắc lọc xuất bản (bắt buộc nhất quán)

- Dùng một điều kiện duy nhất ở mọi nơi: `entry.data.status === 'published'`.
- Áp dụng đồng bộ cho:
  1. `src/pages/cam-nang/index.astro` (danh sách + đếm bài)
  2. `src/pages/cam-nang/[slug].astro` (`getStaticPaths()` chỉ sinh route cho bài `published`, URL lạ tự rơi về `404.html`)
  3. Xem trước 3 bài trên trang chủ `/` (nếu < 3 bài `published`, chỉ hiện số bài hiện có hoặc thông báo nhẹ gọn, không bịa bài)
  4. `src/pages/sitemap.xml.ts`
  5. `src/pages/llms.txt.ts` và `src/pages/llms-full.txt.ts`
  6. `src/pages/data/articles.json.ts` (snapshot tĩnh phục vụ Remote MCP)
- **Kiểm trùng slug lúc build**: trong `getStaticPaths()` và `sitemap.xml.ts`, ném lỗi (`throw new Error(...)`) nếu phát hiện 2 bài cùng `(locale, slug)`.

## 6. Kiến trúc Remote MCP Server (`apps/website/functions/mcp.ts`)

### ADR-001: Tách nguồn đọc tĩnh khỏi ghi có xác thực cho `/mcp`

- **Bối cảnh**: Cloudflare Pages Functions chạy trên Workers runtime, không có `fs` và không import được `astro:content`.
- **Quyết định**:
  - Endpoint `POST /mcp` (Streamable HTTP, MCP JSON-RPC 2.0) chạy tại `apps/website/functions/mcp.ts` (+ module phụ trong `apps/website/functions/_mcp/` nếu cần tách gọn).
  - Nhóm **public read-only** (7 tool): `get_studio_info`, `list_services`, `list_designs`, `list_articles`, `get_article`, `get_course_overview`, `get_booking_links`.
    - `get_studio_info`, `list_services`, `list_designs`, `get_course_overview`, `get_booking_links` import trực tiếp từ `src/data/*.ts`.
    - `list_articles` và `get_article` đọc snapshot công khai `dist/data/articles.json` qua `env.ASSETS.fetch(new URL('/data/articles.json', request.url))` (chỉ chứa bài `status: published`, không thể lộ bài nháp).
    - Rate limit trả HTTP `429` kèm header `Retry-After` (in-memory sliding window theo IP + ghi chú có thể nâng lên Cloudflare Rate Limiting binding/KV ở production).
  - Nhóm **ghi / quản trị** (2 tool): `create_article_draft`, `update_studio_data`.
    - Bắt buộc xác thực `Authorization: Bearer <token>` so sánh constant-time với `env.MCP_ADMIN_TOKEN` (từ Cloudflare Secrets). Thiếu hoặc sai token trả HTTP `401` (hoặc JSON-RPC error code rõ ràng, không tiết lộ cấu hình secret).
    - Không tự xuất bản (`create_article_draft` luôn ép `status: 'draft'`).
    - Các tool đặt lịch thật (`check_booking_slots`, `create_booking_request`) để giai đoạn sau khi đấu nối D1 từ `admin.nekonail.vn`.
- **Đánh đổi**:
  - *Ưu*: Một repo, một lần deploy Pages, zero VPS, không bao giờ lệch dữ liệu giữa HTML và MCP.
  - *Nhược*: Rate limit theo Isolate bộ nhớ chỉ là lớp phòng thủ cơ bản; production có traffic cao nên bật Cloudflare WAF/Rate Limiting rule hoặc KV/Durable Object.
  - *Phương án khác đã cân nhắc*: Worker riêng `mcp.nekonail.vn` (tách biệt tốt hơn nhưng tăng chi phí cấu hình/CI ở giai đoạn đầu; có thể tách sau mà không đổi logic tool vì toàn bộ code MCP nằm trong `functions/_mcp/`).

### Tệp khám phá AI Agent

- `public/.well-known/mcp.json`: endpoint `/mcp`, giao thức Streamable HTTP, 7 tool public + auth spec cho 2 tool ghi.
- `public/.well-known/ai-catalog.json`: danh mục gom `mcp.json`, `llms.txt`, `llms-full.txt`, `sitemap.xml`. Gắn `<link rel="ai-catalog" href="/.well-known/ai-catalog.json" />` trong `<head>` trang chủ.
- `src/pages/llms.txt.ts` & `src/pages/llms-full.txt.ts`: sinh tự động lúc build từ `src/data/` và bài `published`.

## 7. Danh mục asset cần tách từ `exports/neko-nail-demo/index.html`

Dòng 1535 của demo chứa object `ASSETS` với đúng **14 khóa**:

| Nhóm | Khóa trong demo | Mục tiêu lưu trữ |
|---|---|---|
| Brand | `logo` | `src/assets/images/logo.png` (hoặc webp/svg gốc) |
| Hero | `hero` (`jelly-swirl`, `DgZ9Rz4o-7O`) | `src/assets/images/hero-jelly-swirl.*` |
| Thư viện 1-6 (giữ đúng thứ tự) | `look1` (`pastel-pearl`), `look2` (`cherry-flower`), `look3` (`pearl-flower`), `look4` (`fig-red`), `look5` (`amber-brown`), `look6` (`smoky-flower`) | `src/assets/images/look-{1..6}-*.*` |
| Liên hệ & Bảng giá | `studio` (mặt tiền minh họa), `menu` (ảnh bảng giá gốc 1054x1492) | `src/assets/images/studio-placeholder.*`, `src/assets/images/price-menu-original.*` |
| Icon MXH (4 icon) | `fb`, `ig`, `th`, `tt` | `src/assets/icons/{facebook,instagram,threads,tiktok}.*` |
| Font WOFF2 | Các khối `@font-face` Playfair Display (normal/italic, latin + vietnamese) và Plus Jakarta Sans | `src/assets/fonts/*.woff2` (`font-display: swap`) |

## 8. Ranh giới sở hữu file để không ghi đè nhau

| Thành viên | Thư mục / File sở hữu | Không được sửa |
|---|---|---|
| **Kiến trúc sư phần mềm** | `docs/architecture.md`, `src/data/types.ts`, `src/data/routes.ts` | `apps/admin/`, `src/pages/`, `src/styles/`, `functions/` |
| **Chuyên gia UI/UX & Thương hiệu** | `src/styles/tokens.css`, kiểm soát tương phản/WCAG 2.2, soát layout & rule không đẩy giá | `functions/`, `src/content/` |
| **Lập trình viên frontend** | `astro.config.mjs`, `package.json`, `src/assets/`, `src/styles/{layout,components}.css`, `src/layouts/`, `src/components/`, `src/data/{business,prices,gallery,courses,faqs}.ts`, `src/pages/{index,404,lam-nail-chua-boc,dao-tao-nail-ha-noi,lien-he}.astro`, `src/pages/cam-nang/` | `apps/admin/`, `functions/` |
| **Chuyên gia SEO, GEO & Nội dung web** | `src/content.config.ts`, `src/content/articles/<locale>/`, `src/data/i18n/{vi,en,ko,ja}.ts`, `src/pages/{en,ko,ja}/hanoi-nail-salon.astro`, `src/pages/{sitemap.xml,robots.txt,llms.txt,llms-full.txt}.ts`, `src/pages/data/articles.json.ts`, `public/_redirects`, `public/.well-known/{mcp,ai-catalog}.json`, `src/components/SeoHead.astro` | `apps/admin/`, `functions/` |
| **Kiến trúc sư backend** | `functions/mcp.ts`, `functions/_mcp/`, `public/_headers` (cùng Security soát), cấu hình Secrets/env docs | `apps/admin/`, `src/styles/`, `src/pages/*.astro` |
| **Người tối ưu hiệu năng** | Tối ưu ảnh (`src/assets/`, `<Picture>`/`<Image>`, `srcset`), font preload, `fetchpriority`, ngân sách CWV | `apps/admin/`, `functions/` logic nghiệp vụ |
| **Người soát bảo mật** | Rà soát `functions/mcp.ts`, Bearer token/timing-safe, XSS/JSON-LD escaping, CSP/`_headers`, rate limit 429 | Chỉ vá lỗ hổng đã thống nhất hoặc báo cáo rõ file/dòng |
| **Người chạy test E2E** | `tests/` (Playwright 320/390/430/768/1440px, tắt JS, HTTP 404, axe, test `/mcp`) | Không sửa code nguồn để ép test xanh |
| **Người review code** | Review tổng thể `git diff` (đảm bảo 0 file ngoài `apps/website/`), chuẩn bị báo cáo PR | Không push/tạo PR khi chưa có duyệt |

> Ghi chú phối hợp: `public/robots.txt` và `src/pages/robots.txt.ts` không được tồn tại cùng lúc. `apps/website/src/data/business.ts` và `routes.ts` là nguồn dữ liệu gốc cho cả SEO/GEO lẫn Remote MCP.
