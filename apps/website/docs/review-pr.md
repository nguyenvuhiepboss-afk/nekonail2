# Review trước PR và bản nháp mô tả PR

Nhánh local: `javis/79008f91`, tách từ `origin/main` tại `eceeb06`. Chưa push, chưa tạo PR, chưa deploy.

## Phát hiện theo mức nghiêm trọng

### HIGH: Hai tool MCP bài viết không có dữ liệu trên bản build

Vị trí: `functions/_mcp/articles.ts:64-65`, `functions/_mcp/tools.ts:587`.

Đoạn liên quan: `env.ASSETS.fetch(new URL('/data/articles.json', requestUrl))`. Build hoàn tất 12 trang nhưng không tạo `dist/data/articles.json`. Với bản phát hành hiện tại, `list_articles` trả `snapshotAvailable: false`, còn `get_article` trả `SNAPSHOT_UNAVAILABLE`, dù ba bài đã xuất hiện trong website. Bộ test MCP dùng snapshot giả nên không phát hiện thiếu tệp thật. Cần sinh snapshot từ Content Collections trong build, chỉ gồm bài `status: published`, và kiểm tra hai tool trên artifact build.

### MEDIUM: Redirect chính sách trỏ đến trang không tồn tại

Vị trí: `public/_redirects:4-5`.

`/privacy-policy.html` chuyển sang `/privacy-policy`, `/terms-of-service.html` chuyển sang `/terms-of-service`, nhưng bản build không có hai trang đích. Người mở URL cũ nhận 404 sau redirect. Cần xác nhận trang đích hợp lệ hoặc bổ sung trang chính sách từ nội dung được duyệt. Dùng URL đích có dấu `/` cuối nếu đó là route dạng thư mục để giữ đúng một bước.

### LOW: Dấu gạch ngang dài và giờ cũ còn trong cây nguồn

Vị trí tiêu biểu: `src/data/business.ts:89`, `src/components/Hero.astro:23`, `docs/architecture.md:23`.

`hoursDisplay` dùng dấu en dash nên văn bản hiển thị vẫn chứa gạch ngang dài; nhiều bản dịch và chú thích cũng dùng dấu này. Tài liệu kiến trúc còn nhắc `09:00 - 20:30` như mô tả lỗi cũ. Nội dung vận hành hiện tại dùng giờ 09:00-19:30, nhưng yêu cầu không còn giờ cũ và gạch ngang dài trên cây nguồn chưa đạt. Đổi dấu trong nội dung hiển thị sang gạch nối ngắn và cập nhật ghi chú cũ.

## Kiểm chứng

- `git status`, `git diff --staged`, `git diff`, danh sách file mới: chỉ có thay đổi trong `apps/website/`; `apps/admin/` nguyên trạng.
- `npm run build`: đạt, 12 trang HTML. `npm run check`: 0 lỗi, 0 cảnh báo, 0 gợi ý. `git diff --check`: đạt.
- `node --test apps/website/functions/_mcp/mcp.test.mjs`: 16/16 đạt.
- Báo cáo hiệu năng: `docs/performance.md`, CSS gzip 4.409 B, HTML trang chủ gzip 7.296 B, chưa đo Core Web Vitals thực địa.
- Báo cáo bảo mật: `docs/security-audit.md`, không có phát hiện Critical/High; còn các mục Medium và Low được ghi tại đó.
- UI/UX: đối chiếu tĩnh đã báo đạt theo tin nhóm #4102, chưa có ảnh chụp xác nhận giao diện thực tế.
- E2E: đồng đội đang thực hiện; chưa có báo cáo cuối trong worktree tại thời điểm review.
- Không có tệp xác minh TikTok tự tạo. Trang học và bài blog ghi rõ học phí, lịch lớp chờ xác nhận. Trang liên hệ ghi rõ ảnh mặt tiền là hình minh họa.
- Tệp gốc `operations/` và `exports/` không hiện diện trong worktree. Đối chiếu dựa trên nội dung đặc tả được cung cấp trong việc nhóm và các báo cáo của thành viên.

## Review Summary

| Severity | Count | Status |
|----------|-------|--------|
| CRITICAL | 0 | pass |
| HIGH | 1 | warn |
| MEDIUM | 1 | info |
| LOW | 1 | note |

Verdict: WARNING. Cần sửa lỗi HIGH trước khi xin duyệt PR.

## Bản nháp mô tả PR

Tiêu đề: Triển khai website Neko Nail bản 1 trong `apps/website/`

Tóm tắt: Chuyển website Astro tĩnh sang giao diện Neko Nail theo đặc tả ngày 20/12/2026, thêm các trang dịch vụ, học nail, liên hệ, blog, ba landing page quốc tế, sitemap và dữ liệu SEO/GEO. Thêm Remote MCP Server với bảy tool đọc công khai và hai tool quản trị có Bearer token. Giữ nguyên `apps/admin/`.

Kiểm thử: build 12 trang, Astro check sạch, MCP test 16/16. Bổ sung kết quả E2E, ảnh chụp UI, kiểm tra redirect và MCP trên artifact sau khi sửa các phát hiện ở trên.

Dữ liệu chờ chủ tiệm cung cấp: ba ảnh lớp học thật, ảnh biển hiệu/mặt tiền thật, học phí và lịch học chính thức, nội dung tệp xác minh TikTok từ nguồn gốc. Chưa đưa các dữ liệu này lên website như thông tin đã xác nhận.
