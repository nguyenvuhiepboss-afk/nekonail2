# Báo cáo rà soát bảo mật `apps/website/`

Ngày rà soát: 2026-12-20
Phạm vi: chỉ trong `apps/website/` (không chạm `apps/admin/`, không tạo payload khai thác).

## 1. Tóm tắt kết quả

- **CRITICAL / HIGH:** 0 phát hiện trong mã nguồn hiện tại.
- **Secret bị lộ:** không tìm thấy API key, token, mật khẩu hay PAT thật trong `src/`, `functions/`, `public/`.
- **Phạm vi Git:** toàn bộ thay đổi chỉ nằm trong `apps/website/`.
- **Link ngoài & iframe Google Maps:** 100% thẻ `<a target="_blank">` trong `src/` đều có `rel="noopener noreferrer"`; `mapsEmbedSrc` trong `src/data/business.ts` khớp đúng từng ký tự với mục 3 đặc tả (`loading="lazy"`, `referrerpolicy="strict-origin-when-cross-origin"`, có `title` trợ năng).
- **XSS client & JSON-LD:** `src/scripts/site.ts` và `src/components/FilterBar.astro` không dùng `innerHTML`/`eval`/`document.write` (chỉ dùng `textContent`, `hidden`, `setAttribute`). JSON-LD trong `src/layouts/BaseLayout.astro:116` đã thoát `<` thành `\u003c`.
- **Xác thực MCP (`/mcp`):** `functions/_mcp/auth.ts` dùng SHA-256 + XOR constant-time, thiếu/trống `MCP_ADMIN_TOKEN` trả HTTP `503` (fail-closed), thiếu/sai token trả HTTP `401` kèm `WWW-Authenticate: Bearer`, không lộ token/stack trace.

## 2. Đã sửa trực tiếp trong lượt này

1. **`apps/website/public/_headers` (tạo mới):**
   - `Content-Security-Policy`: khóa `default-src 'self'`, `script-src 'self'` kèm đúng 2 SHA-256 hash của 2 inline module Astro hiện tại (`site.ts`, `FilterBar.astro`), `style-src 'self'`, `font-src 'self'`, `img-src 'self' data:`, `connect-src 'self'`, `frame-src https://www.google.com`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests`.
   - Bổ sung `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `Cross-Origin-Opener-Policy: same-origin`.
   - Lưu ý: Cloudflare Pages chỉ áp `_headers` cho tài nguyên tĩnh; endpoint `/mcp` tự trả security headers riêng trong `functions/mcp.ts`.
2. **`apps/website/functions/mcp.ts`:**
   - Siết kiểm tra `Content-Type` theo đúng media type `application/json` (tránh `text/plain; x=application/json`).
   - Đọc body dạng stream có giới hạn `64 KB` (`readBodyWithLimit`), hủy stream ngay khi vượt ngưỡng kể cả khi client bỏ `Content-Length`.
   - Cắt ngắn và loại bỏ ký tự điều khiển cho nhãn `toolName`/`method` phản chiếu trong thông báo lỗi JSON-RPC (`safeErrorLabel`, tối đa 64 ký tự).
   - Bổ sung `X-Frame-Options: DENY` và `Referrer-Policy: no-referrer` vào phản hồi `/mcp`.
3. **`apps/website/functions/_mcp/tools.ts`:**
   - `hasForbiddenKeys`: chuyển sang fail-closed (trả `true` khi độ sâu > 8) thay vì bỏ qua kiểm tra prototype pollution ở object lồng sâu.
   - `isSafeInternalPath`: chặn thêm ký tự điều khiển `\x00-\x1f`, `\x7f`, `..` và xác minh cùng origin `https://nekonail.vn`.
   - `isHttpsUrl`: chặn URL chứa thông tin đăng nhập nhúng (`username`/`password`).
   - `persistDraftToGithub`: chặn `branch` chứa `..` và `.trim()` khi kiểm tra cấu hình `GITHUB_TOKEN`/`GITHUB_REPO`.
   - `validateSectionChanges`: `hours` chỉ chấp nhận đúng khóa `opens`/`closes`; `pricing` kiểm tra `id`/`price` chuỗi không rỗng, tối đa 64 ký tự.
4. **`apps/website/functions/_mcp/mcp.test.mjs`:** bổ sung test hồi quy cho toàn bộ các ca hardening trên (chạy đỏ trước khi sửa, xanh sau khi sửa).

## 3. Phát hiện còn lại cần theo dõi / đề xuất sửa

| Mức độ | Vị trí | Tác động & Đề xuất |
|---|---|---|
| **Medium** | `apps/website/functions/_mcp/rateLimit.ts:21` | Bộ đếm HTTP `429` nằm trong bộ nhớ isolate nên chỉ nhất quán trên từng POP/isolate. Trước khi mở traffic lớn, bật thêm Cloudflare WAF Rate Limiting Rules cho `/mcp` (hoặc Durable Object/KV). |
| **Đã xử lý** | `apps/website/functions/_mcp/tools.ts` | Đề xuất `course`, `note` và `social` được kiểm tra khóa, kiểu dữ liệu và độ dài trước khi lưu. |
| **Đã xử lý** | `apps/website/src/pages/data/articles.json.ts` | Build sinh snapshot từ bài đã xuất bản. |
| **Low-Medium** | `apps/website/public/_headers` + `astro.config.mjs` | Hai SHA-256 hash trong `script-src` phụ thuộc nội dung inline script do Astro đóng gói (`site.ts`, `FilterBar.astro`). Nếu sửa 2 file này phải cập nhật lại hash, hoặc cấu hình Vite/Astro xuất script rời để chỉ cần `script-src 'self'`. |
| **Mở** | `apps/website/package-lock.json` | Đã có lockfile độc lập. Audit báo 8 cảnh báo và đề xuất nâng Astro lên 7.5.2. Xem [review-pr.md](review-pr.md). |
| **Low** | `apps/website/functions/_mcp/audit.ts:5` | `hashIp` băm SHA-256 không muối; nên thêm secret `MCP_LOG_SALT` tùy chọn khi triển khai nếu cần chống tra ngược IPv4 từ log. |
| **Đã xử lý** | `apps/website/src/pages/sitemap.xml.ts` | Sitemap thoát URL trong node và thuộc tính XML. |
| **Info** | `apps/website/public/` & Preview | Tệp xác minh TikTok lấy từ URL công khai trên `nekonail.vn`. Cấu hình `X-Robots-Tag: noindex` riêng cho Preview Deployments trên Cloudflare Pages. Duyệt tay Markdown trước khi đổi `status: published`. |
| **Info** | `apps/website/functions/mcp.ts:26` | `Access-Control-Allow-Origin: *` phù hợp cho MCP công khai stateless (không dùng cookie, không đặt `Access-Control-Allow-Credentials`). |

## 4. Kiểm chứng

- `node --test apps/website/functions/_mcp/mcp.test.mjs`: pass **16/16** (đã bundle thử bằng `esbuild --platform=neutral`).
- `npm --prefix apps/website run check`: thực hiện sau khi sửa.
- `npm --prefix apps/website run build`: giữ `dist/` khớp hash CSP (chỉ kiểm tra, không ghi đè file đang do nhóm hiệu năng/UI sửa).
- `git status`: xác nhận không chạm ngoài `apps/website/`.
