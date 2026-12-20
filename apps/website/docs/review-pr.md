# Review bản cập nhật website Neko Nail sau PR #6

PR #6 đã squash merge vào `main` tại `70af4a7`. Bản cập nhật này triển khai nội dung và các mục nghiệm thu trong `apps/website/`.

## Đã xử lý trong repo

- **TikTok** dùng `https://www.tiktok.com/@neko.nail` từ [dữ liệu tiệm](../src/data/business.ts) cho UI, MCP và `NailSalon.sameAs`. URL hồ sơ trả HTTP 200 khi kiểm tra. Đã sao chép nguyên byte [tệp xác minh chính chủ](../public/tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt) từ URL cùng tên trên `https://nekonail.vn/` (HTTP 200, `text/plain`) và đối chiếu giá trị với tên tệp. Trạng thái xác minh tài khoản trong TikTok for Developers vẫn chờ kiểm tra.
- **Học nail** có [giao diện dùng chung](../src/components/CoursePage.astro) và [nội dung VI/EN/KO/JA](../src/data/courses.ts). Ba ô chờ ảnh dùng `--rose-paper`, tỉ lệ 1,22 cho hero và 4:3 cho hai ô bên dưới. Trang, FAQ, hộp thoại, bài hướng dẫn, `llms.txt`, `llms-full.txt` và payload MCP đã chuyển sang tư vấn qua Facebook, Instagram, Threads. Lịch, số buổi và sĩ số cần xác nhận trước khi công bố. Ảnh lớp học giữ ô chờ theo yêu cầu. Ảnh mặt tiền có thể cập nhật khi có ảnh thật.
- **Nội dung và bảng giá** đã đối chiếu [alt ảnh hero](../src/data/gallery.ts) với ảnh thực tế, xác nhận giờ hiển thị `09:00–19:30` và cập nhật [tài liệu kiến trúc](architecture.md). Đã rà [câu chữ và metadata](../src/i18n/index.ts) cùng [hướng dẫn hộp thoại](../src/lib/ui-copy.ts) EN/KO/JA. Bảng giá trình bày 17 dịch vụ với tên, đơn vị và giá, bỏ nhãn quảng bá chưa xác nhận. Trang chủ và phần mô tả SEO tập trung vào phong cách, thiết kế và địa điểm.
- **Dữ liệu cấu trúc** dùng [canonical và hreflang](../src/data/routes.ts) cho hai cụm dịch vụ và Học nail, với `x-default` về bản EN của từng cụm. [Sitemap](../src/pages/sitemap.xml.ts) thoát ký tự XML. [JSON-LD](../src/layouts/BaseLayout.astro) giữ `NailSalon` và bốn hồ sơ mạng xã hội. `priceRange` và `hasOfferCatalog` chỉ xuất trên các trang có bảng giá. 17 gói dịch vụ dùng `UnitPriceSpecification` với đơn vị, VND và giá đơn hoặc cặp `minPrice`/`maxPrice`. [Schema đề xuất MCP](../functions/_mcp/tools.ts) giới hạn khóa và kiểu dữ liệu cho `course`, `note` và `social`. [Schema.org UnitPriceSpecification](https://schema.org/UnitPriceSpecification)
- **Lockfile** độc lập trong [package-lock.json](../package-lock.json), cùng `@astrojs/check` và TypeScript trong [package.json](../package.json) để `npm run check` chạy trực tiếp. Dự án giữ Astro 5 theo đặc tả. Kết quả `npm audit --audit-level=high` báo 8 cảnh báo (1 critical, 3 high, 3 moderate, 1 low) và đề xuất Astro 7.5.2. Cần đánh giá bản nâng framework riêng trước khi triển khai, sau đó chạy lại kiểm tra CSP, build và E2E với bản vá.
- **Bản vá PR #6** vẫn giữ snapshot chỉ có ba bài đã xuất bản. Hai URL chính sách `.html` trả HTTP 404 kèm `noindex` trên Wrangler Pages dev. [Báo cáo E2E](e2e-report.md)

## Chờ nghiệm thu trên hạ tầng

- **Cloudflare WAF cho `/mcp`** chưa kiểm tra hoặc cấu hình trên zone production. Sau khi có quyền zone, thêm Rate Limiting Rule theo đường dẫn chính xác `/mcp`, giới hạn theo IP, lọc `POST` nếu gói hỗ trợ và dùng ngưỡng khởi đầu phù hợp với mức đọc hiện tại 60 yêu cầu/phút. Gửi thử yêu cầu hợp lệ trong ngưỡng, xác nhận vượt ngưỡng trả 429, rồi xem Security Events để điều chỉnh cho client dùng IP chung. [Cloudflare Rate Limiting Rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- **Google Search Console** chưa có kết quả kiểm tra chỉ mục cho `https://nekonail.vn/privacy-policy.html` và `https://nekonail.vn/terms-of-service.html`. Trong property `nekonail.vn`, kiểm tra trạng thái Google index của từng URL bằng URL Inspection. Nếu URL đã được lập chỉ mục và có trang chính sách thay thế đã duyệt, thiết lập redirect vĩnh viễn tới URL canonical trả 200. [Trợ giúp URL Inspection](https://support.google.com/webmasters/answer/9012289)
- **UI/UX và hiệu năng của bản deploy** chờ URL chạy đúng commit này. Trên cả bốn bản Học nail, kiểm tra giao diện ở 320/390/430/768/1440 px, tràn ngang, thứ tự nội dung, glyph KO/JA, vùng bấm 44 px, focus/hộp thoại bằng bàn phím và tương phản. Đối chiếu pin Maps với địa chỉ tiệm. Chạy Lighthouse/PageSpeed trên bản deploy và xem dữ liệu thực tế khi đủ mẫu, với p75 LCP ≤ 2,5 s, CLS ≤ 0,1 và INP ≤ 200 ms. [Core Web Vitals](https://web.dev/articles/vitals)

## Kiểm chứng tại máy

- `npm ci --no-audit --no-fund`, `npm run check` và `npm run build` đều đạt. Check kiểm 53 file, 0 lỗi, 0 cảnh báo. Build tạo 15 file HTML gồm trang 404, 14 URL canonical trong sitemap và snapshot ba bài đã xuất bản.
- MCP unit test đạt **17/17**. [E2E trên Wrangler Pages dev và Chromium](e2e-report.md) đạt **13/13**, gồm 70 lượt kiểm tra viewport, bốn bản Học nail có CSP, thao tác bàn phím, đường dẫn khi tắt JavaScript và axe-core 0 lỗi serious/critical trên 14 trang.
- Đối chiếu với bản dựng cho thấy cả hai SHA-256 trong [CSP](../public/_headers) khớp với nội dung inline script thực thi. Kiểm tra toàn bộ 15 file HTML không thấy ký tự em dash (U+2014). Tệp xác minh TikTok trong bản dựng trùng byte với bản hiện hành trên `nekonail.vn`.

## Danh sách file thay đổi

<details>
<summary>Git diff --stat trong apps/website/</summary>

```text
 docs/architecture.md                              |   14 +-
 docs/e2e-report.md                                |    9 +-
 docs/mcp.md                                       |    8 +-
 docs/review-pr.md                                 |  121 +-
 docs/security-audit.md                            |   10 +-
 functions/_mcp/mcp.test.mjs                       |   32 +-
 functions/_mcp/tools.ts                           |   48 +-
 package-lock.json                                 | 6439 +++++++++++++++++++++++++++++++++++++++++++++++++
 package.json                                      |    4 +
 public/llms-full.txt                              |    2 +-
 public/llms.txt                                   |    2 +-
 public/tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt |    1 +
 src/components/CoursePage.astro                   |   95 +
 src/components/FaqList.astro                      |   12 +-
 src/components/MobileCtaBar.astro                 |   11 +-
 src/components/SiteFooter.astro                   |    4 +-
 src/components/SiteHeader.astro                   |   15 +-
 src/content/articles/vi/hoc-nail-tu-so-0.md       |    2 +-
 src/data/business.ts                              |    5 +-
 src/data/courses.ts                               |  253 +-
 src/data/gallery.ts                               |    8 +-
 src/data/routes.ts                                |   39 +-
 src/i18n/index.ts                                 |   34 +-
 src/i18n/seo-integration.md                       |    6 +-
 src/layouts/BaseLayout.astro                      |   53 +-
 src/lib/ui-copy.ts                                |   32 +-
 src/pages/[locale]/nail-classes.astro             |   14 +
 src/pages/dao-tao-nail-ha-noi.astro               |   95 +-
 src/pages/sitemap.xml.ts                          |   11 +-
 src/styles/components.css                         |    7 +-
 src/styles/fe-pages-checklist.md                  |    2 +-
 tests/e2e/e2e.mjs                                 |   95 +-
 32 files changed, 7089 insertions(+), 394 deletions(-)
```

</details>
