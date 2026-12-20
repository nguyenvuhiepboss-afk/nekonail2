# Biên bản chuyển đổi `nekonail.vn` sang `nekonail2`

Thực hiện ngày 20/12/2026 (UTC). Đã chuyển domain `nekonail.vn` từ project Pages cũ `nekonail` (repo `nguyenvuhiepboss-afk/nekonail`) sang project Pages mới `nekonail-web` (monorepo `nguyenvuhiepboss-afk/nekonail2`, nhánh `main`, root `apps/website`).

## Trạng thái tài nguyên Cloudflare

- **Account ID:** `be09132a60d74294677265efd21b39ca`
- **Zone `nekonail.vn`:** `1bfb8be34c650dab4b18f1a3c30fa498` (`ssl: full`, `always_use_https: off`)
- **Project mới `nekonail-web`:**
  - ID: `cd5330c3-ed27-4d22-b931-277f3c39c541`
  - Subdomain: `nekonail-web.pages.dev`
  - Git repo: `nguyenvuhiepboss-afk/nekonail2` (`repo_id: 1502628005`, `owner_id: 251720900`, nhánh production `main`)
  - Build config: `root_dir: apps/website`, `build_command: npm run build`, `destination_dir: dist`, `path_includes: ["apps/website/**"]`
  - Runtime/env: `NODE_VERSION=22` (`plain_text`), `compatibility_date: 2026-12-20`, `compatibility_flags: []` (thuần Web API, không cần `nodejs_compat`)
  - Deployment production (`canonical_deployment`): `ec405e40-2237-4a75-a590-4b0ca624497f` (commit `0ca5a81`, `uses_functions: true`, `status: success`)
  - Custom domain `nekonail.vn` (`domain_id: 2dbd31d8-955b-48ea-ba96-c6f89a6997c4`): `verification_data.status: active`, `validation_data.status: pending` (chứng chỉ Google HTTP validation đang hoàn tất sau cutover; HTTPS đã trả HTTP 200 từ `nekonail-web`)
- **Project cũ `nekonail` (giữ nguyên để rollback):**
  - ID: `c7fa85c9-5ee2-46fb-b016-f49372da0897`
  - Repo: `nguyenvuhiepboss-afk/nekonail` (commit `498f516`)
  - Đã gỡ custom domain `nekonail.vn`, chưa xóa project
- **Project quản trị `nekonail-admin` (không chạm):**
  - ID: `728f280b-bb27-4a99-be81-09037c7b634b` (`nekonail-admin.pages.dev`, Direct Upload, commit `bbce1c1`, `uses_functions: true`, chưa gắn custom domain `admin.nekonail.vn`)
- **DNS zone `nekonail.vn` (2 bản ghi):**
  - `CNAME nekonail.vn -> nekonail-web.pages.dev` (proxied, ID `341f9da35395fb07b4516a482c5f0ae1`)
  - `TXT nekonail.vn -> "google-site-verification=LTjg_ETEgXQjmAds_Oc_t6SQu58LufISrZJ4g8ctrWs"` (DNS only, ID `993e696515361ff6b37202dada8306f5`, giữ nguyên)
  - Chưa có bản ghi `www`

## Lưu ý về kết nối GitHub App

- Trên `GET /accounts/{id}/pages/connections`, kết nối `nguyenvuhiepboss-afk` (`installation 186709480`) đang báo `has_valid_oauth_token: false`, khiến `GET .../pages/connections/github/251720900/repos` trả HTTP 401 lỗi `8000011` và `.../186709480/repos` trả `[]`.
- Tuy nhiên, `POST /accounts/{id}/pages/projects` kèm `owner_id` và `repo_id` vẫn tạo project nối Git và clone/build thành công nhánh `main` qua GitHub App installation hiện có. Nếu sau này Cloudflare Dashboard không liệt kê được repo khi quản lý Git, chủ nhóm cần xác thực lại Cloudflare Workers & Pages GitHub App tại `https://github.com/settings/installations/186709480`.
- Lưu ý phụ: nhánh `preview/password-min-9` (commit `bbce1c1`) tự vào hàng chờ preview do `preview_deployment_setting: "all"`. Có thể giới hạn preview branch hoặc exclude nhánh không thuộc website nếu muốn giảm lượt build thừa.

## Kết quả xác minh live

Đã kiểm tra cả `https://nekonail-web.pages.dev` (trước cutover) và `https://nekonail.vn` (sau cutover):

- **Routes HTTP 200:** `/`, `/lam-nail-chua-boc/`, `/dao-tao-nail-ha-noi/`, `/lien-he/`, `/cam-nang/`, `/en/hanoi-nail-salon/`, `/en/nail-classes/`, `/ko/hanoi-nail-salon/`, `/ko/nail-classes/`, `/ja/hanoi-nail-salon/`, `/ja/nail-classes/`, `/robots.txt`, `/sitemap.xml`, `/.well-known/mcp.json`, `/.well-known/ai-catalog.json`, `/tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt`
- **URL chính sách cũ:** `/privacy-policy.html` và `/terms-of-service.html` trả HTTP 404 (chưa tạo `_redirects` để tránh `308 -> 404`)
- **Tệp xác minh TikTok:** khớp từng byte với `apps/website/public/tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt`
- **Liên kết TikTok & Google Maps:** `https://www.tiktok.com/@neko.nail` có trên 11/11 trang nội dung kiểm tra; iframe `https://www.google.com/maps/embed` có trên `/` và `/lien-he/`
- **Header bảo mật & CSP:** `Content-Security-Policy` có đủ 2 SHA-256 hash (`missing hashes: []`); có `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`
- **Endpoint `/mcp`:** `POST initialize` trả 200 (`nosniff`, `DENY`), `POST tools/list` trả 200 (9 tools), `POST tools/call list_articles` trả 200 (`snapshotAvailable: true`, `totalArticles: 3`), `GET /mcp` trả 405

## Quy trình rollback nhanh

Nếu cần quay lại project cũ `nekonail` (`498f516`):

1. Gỡ custom domain `nekonail.vn` khỏi project `nekonail-web` (`DELETE /accounts/{account_id}/pages/projects/nekonail-web/domains/nekonail.vn`).
2. Gắn lại `nekonail.vn` vào project `nekonail` (`POST /accounts/{account_id}/pages/projects/nekonail/domains` với `{ "name": "nekonail.vn" }`).
3. Cập nhật DNS record `341f9da35395fb07b4516a482c5f0ae1` (`CNAME nekonail.vn`) về `nekonail.pages.dev` (`proxied: true`).
4. Không chạm bản ghi TXT Google verification hay project `nekonail-admin`.

## Các mục còn mở cần xử lý tiếp

- **Dependency (`astro@5.18.2`, `sharp@0.34.5`):** `npm audit --omit=dev` còn 8 cảnh báo (1 critical, 3 high, 3 moderate, 1 low). Cần PR riêng đánh giá nâng cấp (npm gợi ý `astro@7.5.2`), chạy lại build, đối chiếu hash CSP và E2E.
- **WAF Cloudflare cho `/mcp`:** Chưa có custom Rate Limiting rule (hiện chỉ có 4 managed ruleset trên zone). Cần thêm Rate Limiting Rule cho đường dẫn chính xác `/mcp` theo IP (ngưỡng khởi đầu khoảng 60 yêu cầu/phút khớp `MCP_RATE_LIMIT_READ`) và bật `always_use_https` nếu cần chuyển hướng HTTP sang HTTPS ở tầng zone.
- **Search Console cho 2 URL chính sách cũ:** Chưa kiểm tra chỉ mục `https://nekonail.vn/privacy-policy.html` và `https://nekonail.vn/terms-of-service.html` bằng URL Inspection trong Google Search Console.
- **Kiểm tra hậu cutover:** Đợi `validation_data.status` của `nekonail.vn` trên `nekonail-web` chuyển hẳn từ `pending` sang `active`, cấu hình secret `MCP_ADMIN_TOKEN` nếu bật write tools, và chỉ xóa project cũ `nekonail` sau khi vận hành ổn định.
