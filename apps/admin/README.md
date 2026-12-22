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

## Luồng nghiệp vụ và quyền

- **Phiên và quyền.** Trình duyệt đăng nhập rồi gửi yêu cầu qua Pages middleware. Máy chủ xác thực phiên và thực thi quyền trước khi xử lý nghiệp vụ. `admin` là vai trò quản trị. `staff` là vai trò nhân viên trong mô hình dữ liệu, đồng thời nhân viên có thể được gắn với bill. Để xác định nhân viên đăng nhập được và dùng thao tác nào, đọc `server/auth.ts` và `server/api.ts` của đúng nhánh. Nhánh `admin-ui` đang dùng luồng đăng nhập chỉ dành cho quản trị.
- **Lịch hẹn đến bill.** Lịch gắn với khách. Thao tác ghi bill từ lịch tạo bill `pending` và có thể gắn nhân viên, phương thức thanh toán và ảnh. Duyệt chuyển bill sang `approved`. Hủy được ghi nhận bằng trạng thái `cancelled`. Kiểm tra cả thao tác giao diện lẫn quy tắc ghi ở máy chủ khi sửa luồng.
- **Doanh thu và ảnh.** Doanh thu lấy bill đã duyệt theo ngày nghiệp vụ. Khi chỉnh bộ lọc hoặc số tổng, đối chiếu truy vấn và kết quả API. Dữ liệu hồ sơ ảnh ở D1, còn tệp ảnh đi qua lớp lưu ảnh ở máy chủ. Giữ kiểm tra quyền trước khi trả ảnh. [Hợp đồng API](docs/api.md) · [Tài liệu D1](docs/d1.md)

## Chạy thử

Chạy từ `apps/admin/` bằng Node.js 22.13 trở lên.

```sh
npm ci
npm run dev
npm run build
npm test
```

`npm run dev` mở giao diện demo dùng dữ liệu mẫu. Kiểm tra các thao tác di động trên đúng màn hình đã sửa. Để kiểm tra phiên, API và D1, dùng [môi trường cục bộ](docs/d1.md) hoặc [Cloudflare Preview](docs/cloudflare-preview.md) với dữ liệu giả. [Kiểm thử đầu cuối](e2e/README.md)

## Chọn nhánh làm việc

| Loại thay đổi | Quy trình |
| --- | --- |
| Chữ, bố cục, CSS, favicon và icon | Bắt đầu từ [`admin-ui`](https://github.com/nguyenvuhiepboss-afk/nekonail2/tree/admin-ui/apps/admin). PR cùng repo vào `admin-ui` để [workflow](https://github.com/nguyenvuhiepboss-afk/nekonail2/blob/admin-ui/.github/workflows/admin-ui-deploy.yml) kiểm phạm vi, build, test và triển khai khi các điều kiện đạt. |
| API, đăng nhập, phân quyền, dependency và migration | Đối chiếu mã trên `main` với commit đang chạy, kiểm tra migration và dùng quy trình phát hành Admin riêng. Khi phát hành backend mới, đối chiếu lại mốc của nhánh `admin-ui` trước lần phát hành giao diện tiếp theo. |

Các liên kết tương đối trong file này mở mã và tài liệu trên `main`. Khi sửa giao diện, chuyển sang `admin-ui` trước khi sửa vì đây là nhánh bám mốc phát hành giao diện. Xem [README ở gốc repo](../../README.md) để tra điều kiện triển khai và tên secret GitHub Actions.
