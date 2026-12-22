# Neko Nail

Một kho mã cho hai ứng dụng. Chọn đúng dòng trước khi sửa hoặc mở PR.

[Hướng dẫn Website](apps/website/README.md) · [Hướng dẫn Admin](apps/admin/README.md)

| Việc cần làm | Thư mục | Đưa lên web |
| --- | --- | --- |
| **Website cho khách** · [nekonail.vn](https://nekonail.vn) | [`apps/website/`](apps/website/) · Astro | PR vào `main`. Cloudflare Pages `nekonail-web` tự build khi có thay đổi thuộc Website. |
| **Giao diện app quản lý** · [admin.nekonail.vn](https://admin.nekonail.vn) | [`apps/admin/`](https://github.com/nguyenvuhiepboss-afk/nekonail2/tree/admin-ui/apps/admin) · React, TypeScript, Vite, PWA | Tạo nhánh làm việc từ `admin-ui`. Mở PR từ chính repo này vào `admin-ui`. Khi merge, GitHub Actions kiểm tra phạm vi thay đổi, build, test và triển khai lên Pages `nekonail-admin`. |
| **API, đăng nhập, phân quyền, D1 hoặc ảnh bill** | [`apps/admin/functions/`](apps/admin/functions/), [`server/`](apps/admin/server/), [`migrations/`](apps/admin/migrations/) | Bản phát hành Admin riêng. Đối chiếu bản đang chạy và schema D1, thử trên Preview và kiểm tra tương thích trước khi đưa lên bản chính. |

## Mở file nào?

| Muốn sửa | Bắt đầu ở đây |
| --- | --- |
| Trang chủ, Bảng giá, Học nail, giao diện Website | [`apps/website/src/pages/`](apps/website/src/pages/), [`components/`](apps/website/src/components/), [`data/`](apps/website/src/data/), [`styles/`](apps/website/src/styles/) |
| Bài Cẩm nang và ảnh Website | [`src/content/articles/`](apps/website/src/content/articles/), [`src/assets/images/`](apps/website/src/assets/images/) |
| URL, SEO và tệp xác minh Website | [`src/pages/`](apps/website/src/pages/), [`public/`](apps/website/public/). Giữ liên kết cũ của trang chính sách và tệp xác minh TikTok. |
| Hôm nay, Lịch hẹn, Bill, Báo cáo và Cài đặt Admin | [`apps/admin/src/`](https://github.com/nguyenvuhiepboss-afk/nekonail2/tree/admin-ui/apps/admin/src), bắt đầu ở `Home.tsx`, `Calendar.tsx`, `Bills.tsx`, `Reports.tsx` hoặc `Settings.tsx`. Kiểu dùng chung ở `styles.css`. |
| Logo Admin, favicon và biểu tượng ghim lên điện thoại | [`apps/admin/public/`](https://github.com/nguyenvuhiepboss-afk/nekonail2/tree/admin-ui/apps/admin/public), xem `manifest.webmanifest`, `admin-icons/`, `favicon.ico`, `apple-touch-icon.png` và [`index.html`](https://github.com/nguyenvuhiepboss-afk/nekonail2/blob/admin-ui/apps/admin/index.html). |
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

- [Workflow Admin UI](https://github.com/nguyenvuhiepboss-afk/nekonail2/blob/admin-ui/.github/workflows/admin-ui-deploy.yml) chạy sau khi merge PR có thay đổi trong `apps/admin/`. Xem danh sách file cho phép và mốc `UI_BASELINE` trong workflow. Nếu thay đổi cần API, quyền, D1 hoặc file nằm ngoài danh sách, dùng quy trình phát hành riêng.
- Lưu Cloudflare API token có quyền `Cloudflare Pages: Edit` vào [GitHub Actions Secrets](https://github.com/nguyenvuhiepboss-afk/nekonail2/settings/secrets/actions/new) với tên `NEKO_ADMIN_CLOUDFLARE_TOKEN`. Giá trị token chỉ lưu ở GitHub Secrets. Sau lần merge đầu tiên, kiểm tra [GitHub Actions](https://github.com/nguyenvuhiepboss-afk/nekonail2/actions) và mở màn hình đã sửa trên Admin. Nếu workflow báo lệch bản đang chạy, đối chiếu mốc phát hành trước khi thử lại.
- Với backend hoặc D1, xem [quy trình thử trên Cloudflare](apps/admin/docs/cloudflare-preview.md) và [hướng dẫn D1](apps/admin/docs/d1.md). Nếu bản backend mới làm thay đổi mốc phát hành Admin, cập nhật nhánh `admin-ui` và các mốc kiểm tra trong workflow trước lần phát hành giao diện kế tiếp.

Kho mã công khai. Dùng dữ liệu giả khi chạy thử và giữ khóa API, dữ liệu khách hàng và ảnh bill thật trong hệ thống được phân quyền.
