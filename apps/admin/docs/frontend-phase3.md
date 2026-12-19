# Bàn giao frontend đợt 3

## Mở bản thử

Chạy `npm ci --prefix apps/admin` và `npm run dev --prefix apps/admin` để dùng bản mẫu Vite. Dữ liệu và thao tác mẫu lưu trong bộ nhớ của trang. Bản build dùng phiên Admin và các endpoint máy chủ. Mở API thử với `ADMIN_PHASE2_DEMO=1` theo [hướng dẫn backend](backend-phase3.md). Dùng D1 và tài khoản thử riêng.

## Các luồng

- `src/Reports.tsx` gọi API doanh thu và lương theo ngày hoặc tháng. Doanh thu dùng ngày nghiệp vụ và bill đã duyệt, phân tách tiền mặt và chuyển khoản. Bảng lương hiển thị từng người, tỷ lệ cuối kỳ và số liệu lương thử do máy chủ tính. Bản mẫu Vite tự tính từ dữ liệu giả riêng.
- `src/Reports.tsx` và `src/adminApi.ts` tìm khách theo tên hoặc số điện thoại, mở lịch sử theo ID khách và đọc ba con trỏ độc lập. Khách chỉ còn lịch hủy vẫn có hồ sơ. Chi tiết hiện riêng lịch đang giữ, bill còn hiệu lực và các mục hủy.
- `src/Settings.tsx`, `src/App.tsx` và `src/useAdminActions.ts` lấy thông tin cửa hàng và tài khoản. Admin có thể mời tài khoản nội bộ, đổi vai trò, khóa hoặc mở khóa và thêm mốc hoa hồng. Lời mời cần email được cấp quyền ở Access. Client gửi lại cùng khóa khi thử lại cùng nội dung và hiển thị lỗi xác thực hay lỗi nghiệp vụ từ máy chủ. Phạm vi Staff vẫn chờ chốt. Thông tin cửa hàng hiển thị theo bản mẫu đã duyệt.
- `src/Phase3Query.tsx` hủy truy vấn khi đổi bộ lọc, đóng màn hoặc mất phiên, hiển thị lỗi tải và cho thử lại. `src/AccessWorkspace.tsx` làm mới danh sách nhân viên dùng cho Bill sau thao tác ghi. `src/styles.css` bổ sung bố cục cho phần chỉnh quyền trong danh sách tài khoản. Bản xem cũ vẫn mở dữ liệu mà API cũ cung cấp. Ghi, thử lại và xem ảnh bill trong các phiên Admin tiếp tục dùng API máy chủ.

## Đối soát dữ liệu giả

Bài kiểm thử dùng SQLite với migration và fixture thử, giả lập API ở cùng nguồn với bản build, thu nhỏ mỗi trang API đợt 3 còn một mục để kiểm tra các con trỏ.

| Ca | Kết quả kỳ vọng |
| --- | --- |
| Doanh số ban đầu ngày 19/12/2026 | 1 bill đã duyệt, 410.000đ tiền mặt. Bill chờ 280.000đ và bill hủy 190.000đ chưa tính vào doanh thu. |
| Duyệt bill 10.003đ có ngày nghiệp vụ 20/12 | Doanh thu tháng 420.003đ, gồm 410.000đ tiền mặt và 10.003đ chuyển khoản. |
| Thu nhập thử của Linh khi tỷ lệ đổi từ 12,5% sang 50% ngày 20/12 | Hoa hồng 51.250đ ngày 19/12 và 5.002đ ngày 20/12. Với lương tháng 7.500.000đ và phạt 10.000đ, tổng tháng 7.546.252đ. Báo cáo ngày 20/12 hiện -4.998đ theo quy tắc thử. |
| Hai khách cùng tên | Tìm bằng số chuẩn hóa và mở theo ID. Sau khi hủy lịch đang giữ duy nhất và tải lại, khách thứ hai còn hai lịch hủy và một bill hủy. |
| Mất phản hồi tạo tài khoản | Thử lại bằng cùng khóa và máy chủ chỉ có một tài khoản. Đổi trạng thái khóa hiện trên danh sách. |

## Chạy lại

Cài phụ thuộc và Chromium theo [hướng dẫn E2E](../e2e/README.md). Từ gốc repo chạy:

```sh
npm run build --prefix apps/admin
npm test --prefix apps/admin
npm run preview --prefix apps/admin -- --host 127.0.0.1 --port 4178
```

Trong terminal riêng:

```sh
node --experimental-strip-types apps/admin/e2e/frontend-phase3.mjs
```

Đặt `CHROMIUM_PATH` nếu dùng Chromium đã cài và `API_URL` nếu đổi cổng. Build, 40 kiểm thử Node và E2E đợt 3 ở 320/360/390/430/1280 px đạt. Hai bộ E2E trước cũng đạt ở 320/360/390/430 px, gồm gián đoạn và thử lại ảnh qua API. Repo chưa có script lint. Đối chiếu HTML mẫu đã xác nhận tiêu đề năm màn hình, chưa đối chiếu tự động từng chi tiết hình ảnh.

## Còn chờ

- Chốt căn cứ doanh thu, lương tháng hay ngày công, làm tròn hoa hồng, phạt và khóa kỳ. D1 thử áp dụng hoa hồng có hiệu lực tại ngày bill và làm tròn từng bill tới đồng.
- Chốt cách ghi nhận cọc, hoàn hoặc mất cọc, thanh toán hỗn hợp, tiền thực thu, khách thiếu hoặc dùng chung SĐT, số bill mỗi lịch và cách hủy hoặc thay bill sau khóa kỳ.
- Chốt phạm vi lịch của Staff và cấp quyền kho Drive, gồm loại kho, tài khoản tích hợp, yêu cầu ảnh, giới hạn, hạn lưu và người quản lý.
- Nghiệm thu Cloudflare Preview, Access/IdP/MFA, D1 từ xa, Drive thật và bàn phím Safari trên iPhone thật.
