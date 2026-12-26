# Neko Nail

Một kho mã cho hai ứng dụng. Chọn đúng dòng trước khi sửa hoặc mở PR.

[Hướng dẫn Website](apps/website/README.md) · [Hướng dẫn Admin](apps/admin/README.md)

| Việc cần làm | Thư mục | Đưa lên web |
| --- | --- | --- |
| **Website cho khách** · [nekonail.vn](https://nekonail.vn) | [`apps/website/`](apps/website/) · Astro | PR vào `main`. Cloudflare Pages `nekonail-web` tự build khi có thay đổi thuộc Website. |
| **App quản lý (Admin)** · [admin.nekonail.vn](https://admin.nekonail.vn) | [`apps/admin/`](apps/admin/) · React, TypeScript, Vite, PWA, D1 | PR vào **`main`**. Merge vào `main` tự chạy Preview (`preview.nekonail-admin.pages.dev`). Test đạt rồi bấm `Run workflow` (`Deploy Neko Nail Admin Production`, nhập `DEPLOY_PRODUCTION`) để đẩy đúng commit đó lên `admin.nekonail.vn`. |
| **API, đăng nhập, phân quyền, D1 hoặc ảnh bill** | [`apps/admin/functions/`](apps/admin/functions/), [`server/`](apps/admin/server/), [`migrations/`](apps/admin/migrations/) | Đi cùng **`main`** qua đúng quy trình 1 chiều `Preview -> Production` ở trên. Workflow tự ghi Time Travel bookmark D1 thật trước khi chạy migration. |

## Mở file nào?

| Muốn sửa | Bắt đầu ở đây |
| --- | --- |
| Trang chủ, Bảng giá, Học nail, giao diện Website | [`apps/website/src/pages/`](apps/website/src/pages/), [`components/`](apps/website/src/components/), [`data/`](apps/website/src/data/), [`styles/`](apps/website/src/styles/) |
| Bài Cẩm nang và ảnh Website | [`src/content/articles/`](apps/website/src/content/articles/), [`src/assets/images/`](apps/website/src/assets/images/) |
| URL, SEO và tệp xác minh Website | [`src/pages/`](apps/website/src/pages/), [`public/`](apps/website/public/). Giữ liên kết cũ của trang chính sách và tệp xác minh TikTok. |
| Hôm nay, Lịch hẹn, Bill, Báo cáo và Cài đặt Admin | [`apps/admin/src/`](apps/admin/src/), bắt đầu ở `Home.tsx`, `Calendar.tsx`, `Bills.tsx`, `Reports.tsx` hoặc `Settings.tsx`. Kiểu dùng chung ở `styles.css`. |
| Logo Admin, favicon và biểu tượng ghim lên điện thoại | [`apps/admin/public/`](apps/admin/public/), xem `manifest.webmanifest`, `admin-icons/`, `favicon.ico`, `apple-touch-icon.png` và [`index.html`](apps/admin/index.html). |
| API, schema D1 và kiểm thử Admin | [`apps/admin/docs/api.md`](apps/admin/docs/api.md), [`d1.md`](apps/admin/docs/d1.md), [`e2e/README.md`](apps/admin/e2e/README.md) |

## Chạy thử trên máy

Dùng Node.js 22.13 trở lên. Mỗi ứng dụng có `package.json` và `package-lock.json` riêng.

```sh
# Trong apps/website
npm ci
npm run dev

# Trong apps/admin
npm ci
npm run dev
```

`npm run dev` của Admin mở chế độ demo. Trước khi gửi PR, chạy `npm run build` trong app đã sửa và kiểm tra màn hình hoặc URL liên quan. Website có thêm `npm run check` cho kiểm tra Astro. Admin có `npm test`.

## Phát hành Admin

- **Không còn dùng nhánh `admin-ui`.** Mọi thay đổi Admin đi qua một nhánh chuẩn duy nhất là **`main`**.
- **Preview tự động ([`admin-preview-deploy.yml`](.github/workflows/admin-preview-deploy.yml)):** Khi merge vào `main` có thay đổi trong `apps/admin/`, GitHub Actions tự chạy `npm ci && npm run build && npm test`, áp migration lên `nekonail-admin-preview`, deploy lên `https://preview.nekonail-admin.pages.dev` và kiểm tra HTTP.
- **Production duyệt tay 1 nút ([`admin-production-deploy.yml`](.github/workflows/admin-production-deploy.yml)):** Sau khi kiểm thử đạt trên Preview, vào tab Actions chạy tay `Deploy Neko Nail Admin Production`, gõ xác nhận `DEPLOY_PRODUCTION` (có thể khóa `commit_sha` đúng bản đã test Preview). Workflow tự ghi Time Travel bookmark D1 Production, áp migration còn thiếu, deploy lên `https://admin.nekonail.vn` và smoke check HTTP.
- Lưu Cloudflare API token có đủ quyền `Cloudflare Pages: Edit` và `D1: Edit` vào [GitHub Actions Secrets](https://github.com/nguyenvuhiepboss-afk/nekonail2/settings/secrets/actions/new) với tên `NEKO_ADMIN_CLOUDFLARE_TOKEN`.

Kho mã công khai. Dùng dữ liệu giả khi chạy thử và giữ khóa API, dữ liệu khách hàng và ảnh bill thật trong hệ thống được phân quyền.
