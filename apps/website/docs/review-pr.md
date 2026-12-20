# Review trước Draft PR, website Neko Nail bản 1

Nhánh làm việc: `javis/trien-khai-website-neko-nail-theo-79008f`, PR #5 đã mở trên `nguyenvuhiepboss-afk/nekonail2`. Phạm vi thay đổi so với `origin/main` chỉ nằm trong `apps/website/`; `apps/admin/` nguyên trạng. Repo chưa có CI cho commit hiện tại.

## Kết quả vá hai lỗi chặn

- `/data/articles.json` được sinh khi build từ Content Collections, chỉ gồm bài `status: published`. Ba bài published hiện có trong artifact. `list_articles` và `get_article` đã PASS khi gọi `/mcp` trên Wrangler Pages dev với `dist/` thật.
- Đã xóa `public/_redirects` vì chưa có hai trang chính sách được duyệt. `/privacy-policy.html` và `/terms-of-service.html` trả HTTP 404 kèm `noindex`, không còn chuyển hướng tới trang chết. Trước khi cắt DNS, kiểm tra các URL cũ đã được index chưa; nếu có, cần tạo trang chính sách thật và redirect tới trang hợp lệ.

## Kiểm chứng

- `npm run check`: PASS, 51 file, 0 lỗi, 0 cảnh báo, 0 gợi ý.
- `npm run build`: PASS, 12 trang HTML, sitemap và `dist/data/articles.json`. Snapshot không chứa bài draft/review hoặc trường `status`; `dist/_redirects` không tồn tại.
- CSP: hai SHA-256 trong `public/_headers` khớp toàn bộ inline script không phải JSON-LD trong `dist/**/*.html`; không dùng `unsafe-inline`.
- `node --test functions/_mcp/mcp.test.mjs`: 16/16 PASS.
- E2E live trên Playwright và Wrangler Pages dev: 12/12 PASS, gồm `list_articles`, `get_article`, 404 của URL chính sách cũ. Chi tiết ở `docs/e2e-report.md`.

## Review Summary

| Severity | Count | Status |
|----------|-------|--------|
| CRITICAL | 0 | pass |
| HIGH | 0 | pass |
| MEDIUM | 0 | pass |
| LOW | 0 | pass |

Verdict: APPROVE cho bản vá hiện tại. Chưa có CI trên repository; PR #5 hiện ở trạng thái Ready và cần chuyển sang Draft cho tới khi hoàn tất các mục nghiệm thu bên dưới.

## Mục kỹ thuật còn mở

- `HERO_LOOK.alt.vi` trong `src/data/gallery.ts` cần đối chiếu với ảnh hero thực tế.
- Chưa có `package-lock.json`; cần chốt lockfile để bản cài đặt có thể tái lập.
- Chưa có ảnh chụp nghiệm thu UI/UX và số đo LCP, CLS, INP, pin Maps trên bản deploy.
- Rate limit của `/mcp` dùng bộ nhớ trong tiến trình; cần cấu hình WAF production.
- Nếu sửa `src/scripts/site.ts` hoặc `src/components/FilterBar.astro`, tính lại hash CSP trong `public/_headers` và đối chiếu `dist/`.
- Siết schema dữ liệu course, note và social theo các điểm trong `docs/security-audit.md`.

## Chờ chủ tiệm cung cấp hoặc xác nhận

- Tệp xác minh TikTok gốc.
- Ba ảnh lớp học thật và một ảnh biển hiệu hoặc mặt tiền thật.
- Học phí, số buổi, sĩ số và lịch khai giảng chính thức.
- Xác nhận nhãn `Phổ biến` ở hai dòng giá.
- Rà bản địa cho EN, KO và JA.

## Bản nháp mô tả PR

Tiêu đề: Triển khai website Neko Nail bản 1 trong `apps/website/`

Triển khai website Astro tĩnh theo đặc tả ngày 20/12/2026, gồm trang dịch vụ, học nail, liên hệ, blog, ba landing page quốc tế, sitemap, dữ liệu SEO/GEO và Remote MCP Server. Bản vá bổ sung snapshot bài published cho MCP và bỏ redirect chính sách tới route chưa tồn tại. `apps/admin/` không thay đổi.

Kiểm chứng: Astro check và build PASS; MCP unit test 16/16; E2E live 12/12; CSP hash khớp artifact. Các mục kỹ thuật và dữ liệu chờ chủ tiệm được ghi ở trên.
