# Neko Nail Remote MCP Server (`/mcp`)

Triển khai theo mục 9 của `operations/dac-ta-ky-thuat-website-neko-nail.md` và ADR-001 trong [architecture.md](./architecture.md).

## Kiến trúc

- **Entrypoint Cloudflare Pages Functions**: [functions/mcp.ts](../functions/mcp.ts) (`POST /mcp`, Streamable HTTP, JSON-RPC 2.0 stateless).
- **Module nội bộ**: `apps/website/functions/_mcp/` (tiền tố `_` để Cloudflare Pages không mở thành route công khai).
- **Một nguồn dữ liệu duy nhất (SSoT)**:
  - Import trực tiếp từ `src/data/{business,prices,gallery,courses,routes,types}.ts`.
  - Đọc snapshot bài viết đã xuất bản qua `env.ASSETS.fetch(new URL('/data/articles.json', request.url))` và lọc phòng thủ hai lớp (`status === 'published'`).
- **Tương thích runtime**: bundle sạch bằng `esbuild --platform=neutral` (không API Node-only, không import `astro:*`).

## Danh sách 9 tool

### Nhóm 1: Public read-only (không cần token, có rate limit HTTP 429)

| Tool | Tham số chính | Nguồn dữ liệu |
|---|---|---|
| `get_studio_info` | `locale?` | `STUDIO_INFO`, `SOCIAL_LINKS`, `ROUTES` |
| `list_services` | `category?`, `locale?` | `PRICE_GROUPS` (17 hạng mục VND / 4 nhóm) |
| `list_designs` | `style?`, `locale?` | `GALLERY_LOOKS` (6 mẫu đúng thứ tự 1..6) |
| `list_articles` | `category?`, `locale?` | `/data/articles.json` (chỉ `published`) |
| `get_article` | `slug`, `locale?` | `/data/articles.json` (chỉ `published`) |
| `get_course_overview` | `locale?` | `COURSE_OVERVIEW`, URL trang học theo ngôn ngữ, các mục lịch học còn chờ và kênh tư vấn |
| `get_booking_links` | `locale?`, `designId?` | `BOOKING_CHANNELS` (1. Facebook, 2. Instagram, 3. Threads) |

### Nhóm 2: Ghi & quản trị (bắt buộc Bearer token, fail-closed)

| Tool | Bảo vệ | Hành vi lưu trữ |
|---|---|---|
| `create_article_draft` | `Authorization: Bearer <MCP_ADMIN_TOKEN>` | Ép `status: "draft"`, escape YAML bằng `JSON.stringify`, khóa đường dẫn `apps/website/src/content/articles/<locale>/<slug>.md`. Ưu tiên `env.DB` (D1), tiếp theo `env.GITHUB_TOKEN` + `env.GITHUB_REPO` (timeout 10s), nếu chưa cấu hình thì trả `{ persisted: false, storageConfigured: false, markdown }`. |
| `update_studio_data` | `Authorization: Bearer <MCP_ADMIN_TOKEN>` | Kiểm tra `section`, chặn khóa `__proto__`/`constructor`/`prototype`, lưu đề xuất `pending_review` vào D1 nếu có binding `DB` (không ghi đè trực tiếp file tĩnh production). |

Trường `changes` của `update_studio_data` nhận các đề xuất sau.

- `course` nhận số nguyên dương cho `sessionCount`, `sessionDuration` (phút), `classSize`. `schedule`, `trialPolicy` và `deferralPolicy` dùng văn bản cho đủ `vi/en/ko/ja` (tối đa 500 ký tự mỗi bản).
- `note` nhận `text` (tối đa 1.000 ký tự) và `locale` tùy chọn trong bốn ngôn ngữ.
- `social` nhận URL HTTPS theo các khóa `facebook`, `instagram`, `threads` và `tiktok`.

## Cấu hình Cloudflare Secrets & Bindings

Thiết lập trên Cloudflare Pages -> **Settings** -> **Variables and Secrets** (KHÔNG ghi giá trị thật vào repo):

| Tên biến | Loại | Bắt buộc | Mô tả |
|---|---|---|---|
| `MCP_ADMIN_TOKEN` | Secret | Có (để mở tool ghi) | Token ngẫu nhiên >= 32 byte (`openssl rand -hex 32`). Thiếu/trống -> server trả **HTTP 503** (fail-closed). |
| `GITHUB_TOKEN` | Secret | Tùy chọn | Fine-grained PAT quyền ghi `contents` chỉ trên repo `nguyenvuhiepboss-afk/nekonail2` cho `create_article_draft`. |
| `GITHUB_REPO` | Env | Tùy chọn | `nguyenvuhiepboss-afk/nekonail2` (khớp regex `owner/repo`). |
| `GITHUB_BRANCH` | Env | Tùy chọn | Mặc định `main` (khuyến nghị dùng nhánh draft riêng rồi duyệt PR). |
| `DB` | D1 Binding | Giai đoạn sau | Dùng khi đấu nối `admin.nekonail.vn` (bảng `article_drafts`, `studio_data_proposals`). |
| `MCP_RATE_LIMIT_READ` | Env | Tùy chọn | Số request/60s/IP cho bucket đọc (mặc định `60`, giới hạn `5..1000`). |
| `MCP_RATE_LIMIT_WRITE` | Env | Tùy chọn | Số request/60s/IP cho bucket ghi/auth (mặc định `15`, giới hạn `1..200`). |

### Schema D1 tham khảo (giai đoạn sau)

```sql
CREATE TABLE IF NOT EXISTS article_drafts (
  slug TEXT NOT NULL,
  locale TEXT NOT NULL,
  intent_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  author TEXT NOT NULL,
  cover_alt TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  target_path TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status = 'draft'),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (locale, slug)
);

CREATE TABLE IF NOT EXISTS studio_data_proposals (
  id TEXT PRIMARY KEY,
  section TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_review', 'approved', 'rejected')),
  created_at TEXT NOT NULL
);
```

## Bảo mật & vận hành

- So sánh token constant-time trên SHA-256 digest (`timingSafeEqual`) để tránh rò rỉ độ dài và timing side-channel.
- Thiếu secret -> `503`; thiếu hoặc sai Bearer token -> `401` kèm `WWW-Authenticate: Bearer`.
- Giới hạn tần suất trả `429` kèm `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`. Bộ đếm in-memory trong isolate là lớp cơ bản; traffic production cao nên bật thêm Cloudflare Rate Limiting Rules hoặc Durable Object/KV.
- Giới hạn body `64 KB` (`413`), yêu cầu `Content-Type: application/json` (`415`), log audit có cấu trúc JSON và băm IP (không bao giờ log token/secret).
- Chạy kiểm thử tự động: `node --test apps/website/functions/_mcp/mcp.test.mjs`.

## Giai đoạn sau (chưa mở)

- `check_booking_slots`, `create_booking_request` sẽ chỉ được bổ sung khi D1 của `admin.nekonail.vn` sẵn sàng.
