# Neko Nail Admin

App quản lý nội bộ tại [admin.nekonail.vn](https://admin.nekonail.vn). React, TypeScript và Vite dựng giao diện PWA. Cloudflare Pages Functions xử lý phiên, API và nghiệp vụ, còn D1 lưu dữ liệu vận hành. [Xem bản đồ repo](../../README.md)

## Cấu trúc và vai trò

| Muốn sửa | Điểm bắt đầu | Vai trò |
| --- | --- | --- |
| Hôm nay, Lịch hẹn, Bill, Báo cáo và Cài đặt | [`src/App.tsx`](src/App.tsx), [`src/`](src/) | `App.tsx` điều phối màn hình. Mở `Home.tsx`, `Calendar.tsx`, `Bills.tsx`, `Reports.tsx` hoặc `Settings.tsx` theo thao tác cần sửa. |
| Bố cục, nhập liệu và thành phần dùng chung | [`styles.css`](src/styles.css), [`ui.tsx`](src/ui.tsx) | Kiểu hiển thị mobile-first và các thành phần tái sử dụng. |
| Gọi API và trạng thái giao diện | [`main.tsx`](src/main.tsx), [`adminApi.ts`](src/adminApi.ts), [`useAdminActions.ts`](src/useAdminActions.ts) | Nạp phiên, chuyển thao tác giao diện thành yêu cầu API và cập nhật dữ liệu trả về. |
| Logo, favicon và icon ghim điện thoại | [`index.html`](index.html), [`public/`](public/) | HTML, manifest và ảnh biểu tượng. Kiểm cả favicon, Apple touch icon và icon trong manifest. |
| API, phiên và quyền truy cập | [`functions/_middleware.ts`](functions/_middleware.ts), [`server/api.ts`](server/api.ts), [`server/auth.ts`](server/auth.ts) | Điểm vào trên Pages, định tuyến API, xác thực phiên và thực thi quyền ở máy chủ. |
| Nghiệp vụ, ảnh bill và D1 | [`server/mutations.ts`](server/mutations.ts), [`server/d1.ts`](server/d1.ts), [`server/images.ts`](server/images.ts), [`migrations/`](migrations/) | Xử lý ghi dữ liệu, truy vấn/báo cáo, giao tiếp kho ảnh và thay đổi schema. |
| Dữ liệu và kiểm thử | [`fixtures/`](fixtures/), [`e2e/`](e2e/) | SQL thử nghiệm và kịch bản kiểm thử luồng. Unit test đặt cạnh mã trong `server/` và `src/`. |

## Chạy thử

Chạy từ `apps/admin/` bằng Node.js 22.13 trở lên.

```sh
npm ci
npm run dev
npm run build
npm test
```

`npm run dev` mở giao diện demo dùng dữ liệu mẫu. Để kiểm tra phiên, API và D1, dùng [môi trường cục bộ](docs/d1.md) hoặc [Cloudflare Preview](docs/cloudflare-preview.md) với dữ liệu giả.

## Quy trình phát hành (1 nhánh chuẩn: `main`)

- **Preview tự động:** Mở PR vào `main`. Khi merge có thay đổi trong `apps/admin/`, [workflow Preview](../../.github/workflows/admin-preview-deploy.yml) tự chạy `npm ci && npm run build && npm test`, áp migration lên `nekonail-admin-preview`, deploy lên `https://preview.nekonail-admin.pages.dev` và smoke check HTTP.
- **Production duyệt tay 1 nút:** Sau khi kiểm thử đạt trên Preview, chạy tay [workflow Production](../../.github/workflows/admin-production-deploy.yml) trên tab Actions (gõ `DEPLOY_PRODUCTION`, có thể khóa `commit_sha` đã test trên Preview). Workflow tự ghi Time Travel bookmark D1 thật, áp migration, deploy lên `https://admin.nekonail.vn` và smoke check HTTP.
- **Không còn dùng nhánh `admin-ui`.** Xem [README ở gốc repo](../../README.md) để tra tên secret GitHub Actions.
