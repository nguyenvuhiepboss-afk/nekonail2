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

Xem [quy trình vận hành kho ảnh bill](docs/bill-image-archive.md) để cấu hình R2, Google Drive và lịch chuyển ảnh.

## Trạng thái vận hành & các luồng hiện tại (cập nhật 26/12/2026)

- **Bản đang chạy trên Production (`https://admin.nekonail.vn`):** đã phát hành đến gói **PR #37** (`822e903`, deploy ngày 26/12/2026). Chuỗi migration D1 hiện tại là `0001` đến `0010` (`migrations/`).
- **Xác thực & mật khẩu (`functions/_middleware.ts`, `server/auth.ts`, `server/api.ts`):**
  - Đăng nhập bằng **tên đăng nhập + mật khẩu**, phiên dùng cookie `HttpOnly`. Đổi mật khẩu hoặc được Admin đặt lại mật khẩu sẽ thu hồi toàn bộ phiên cũ.
  - Ngưỡng mật khẩu tối thiểu là **15 ký tự** trên Production (Preview hỗ trợ `PASSWORD_MIN_LENGTH >= 9` khi `APP_ENV = 'preview'`).
  - Mật khẩu ban đầu và mật khẩu khi đặt lại cho nhân viên lấy từ Cloudflare Pages Secret `DEFAULT_STAFF_PASSWORD` (cấu hình riêng ở cả Preview và Production; thiếu hoặc ngắn hơn ngưỡng tối thiểu sẽ chặn tạo/đặt lại với mã `503`).

### Các màn hình & luồng chính (5 tab)

1. **Hôm nay (`src/Home.tsx`):**
   - Thống kê doanh thu hôm nay, số lịch hẹn hôm nay (bấm vào mở thẳng tab **Lịch hẹn** ở ngày hôm nay) và số bill chờ duyệt (bấm vào mở danh sách bill chờ duyệt).
   - Thao tác nhanh: cả Admin và Nhân viên đều có **Thêm lịch hẹn** và **Ghi bill mới**.
2. **Lịch hẹn (`src/Calendar.tsx`):**
   - Admin xem tất cả ngày, tìm kiếm theo tên/SĐT, thêm ngày hẹn, tạo lịch nhanh, sửa lịch, hủy lịch và bấm **Ghi bill / Xem bill**.
   - Nhân viên thêm được lịch hẹn và khách mới (tạo lịch nhanh, thêm ngày hẹn), xem được lịch từ **ngày mai về quá khứ** (theo giờ `Asia/Ho_Chi_Minh`) cùng lịch tương lai do chính mình tạo, SĐT khách bị che dạng `093xxx8907` (và chặn dò theo số điện thoại), ẩn nút sửa/hủy lịch và bấm được **Ghi bill** (với lịch `<= ngày mai`) hoặc **Xem bill**.
3. **Bill (`src/Bills.tsx`):**
   - Lọc theo ngày/tuần/tháng/tất cả, theo trạng thái (`Tất cả`, `Chờ duyệt`, `Đã duyệt`, **`Bill đã hủy`**) và theo nhân viên (chỉ Admin).
   - **Ghi bill:** gắn vào lịch hẹn đang hoạt động, đính kèm tối đa 5 ảnh (`JPEG`/`WebP`/`PNG`, nén phía trình duyệt tối đa 1600px). Nhân viên ghi được bill cho chính mình trên lịch `<= ngày mai`. Admin và nhân viên phụ trách có thể thêm hoặc tải lại ảnh trong chi tiết bill `pending`.
   - **Duyệt & hủy bill (chỉ Admin):** Admin duyệt bill `pending` (khi mọi ảnh đã `ready`) hoặc hủy cả bill `pending` lẫn `approved` (lý do hủy không bắt buộc; để trống lưu `'Không ghi lý do'`). Cả Admin và Nhân viên (với bill của mình) đều xem lại được trong mục lọc **Bill đã hủy** kèm lý do và thời điểm hủy; hủy bill đã duyệt sẽ loại khỏi doanh thu/lương và mở lại lịch hẹn tương ứng.
4. **Báo cáo (`src/Reports.tsx`):**
   - **Admin:** xem 3 tab **Doanh số**, **Lương** (tính theo mốc hoa hồng hiệu lực tại ngày bill) và **Khách hàng** (phân trang **10 khách/trang**, bấm vào xem lịch sử hẹn/bill/hủy).
   - **Nhân viên:** chỉ xem **Doanh số** và **Lương** của chính mình; tab và API **Khách hàng** bị ẩn và chặn (`403`).
5. **Cài đặt (`src/Settings.tsx`):**
   - **Admin:** xem Nhật ký chỉnh sửa (`src/AuditHistory.tsx`), quản lý **Tài khoản & phân quyền** (tạo Admin bằng email; tạo Nhân viên bằng **tên đăng nhập** do Admin đặt + `DEFAULT_STAFF_PASSWORD`; đổi vai trò/khóa mở; nút **Đặt lại mật khẩu** về mật khẩu mặc định và đặt tên đăng nhập 1 lần cho tài khoản cũ chưa có credential), **Hoa hồng nhân viên**, bảng **Quyền theo vai trò**, **Đổi mật khẩu** và **Đăng xuất** (mục **Cửa hàng** đã bỏ khỏi giao diện).
   - **Nhân viên:** tab **Cài đặt** chỉ hiện 2 nút **Đổi mật khẩu** và **Đăng xuất**.
