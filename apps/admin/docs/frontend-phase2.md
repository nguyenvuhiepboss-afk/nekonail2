# Bàn giao frontend đợt 2

- Chạy `npm ci --prefix apps/admin` và `npm run dev --prefix apps/admin` để mở demo theo HTML đã duyệt. Dữ liệu demo Vite đặt lại khi tải trang.
- Chạy `npm run build --prefix apps/admin` để tạo `apps/admin/dist/`. Trên Cloudflare Pages Preview, dùng phiên Admin thử, D1 thử và kho ảnh thử theo [hướng dẫn backend](backend-phase2.md). Frontend mở thao tác ghi khi `GET /api/staff` của đợt 2 khả dụng. Phiên đợt 1 tiếp tục đọc lịch và bill.

## Phạm vi giao diện

- `src/Calendar.tsx` và `src/App.tsx` nối luồng ghi, tìm theo tên hoặc SĐT, xác nhận khách đã có hồ sơ, sửa và hủy lịch. Sửa và hủy gửi phiên bản bản ghi. Khi có xung đột, danh sách tải lại và người dùng mở lại lịch để xem kết quả.
- `src/Bills.tsx` và `src/billPhoto.ts` giữ ô tổng tiền ở đầu. Sau khi nén về JPEG sRGB, cạnh dài tối đa 1600 px và bỏ siêu dữ liệu, mỗi ảnh đi qua API bill theo ID. Lưu bill một lần, sau đó tải từng ảnh. Nếu gián đoạn, mở chi tiết bill để thử lại ảnh chưa hoàn tất. Sau khi tải lại trang, chọn lại đúng tệp nguồn và thử lại. Máy chủ kiểm tra nội dung của lần thử trước. Kết quả nén có thể khác khi đổi trình duyệt hoặc thiết bị. Cần kiểm tra riêng trường hợp đó trước khi nghiệm thu phục hồi đa thiết bị.
- `src/Home.tsx` dùng số liệu `GET /api/today` khi khả dụng. Chi tiết bill lấy riêng, danh sách và tổng được làm mới sau thao tác ghi. Bộ lọc Bill áp dụng trên toàn bộ trang dữ liệu đã tải. Hàng duyệt theo bộ lọc đang mở hoặc toàn bộ bill chờ khi đi từ Hôm nay. Nếu Admin khác vừa duyệt, frontend tải lại và giữ nguyên lần duyệt đã ghi.
- `src/adminApi.ts`, `src/AccessWorkspace.tsx`, `src/useAdminActions.ts` và `src/useFormAction.ts` xử lý phiên, phiên bản, khóa chống lưu lặp, trạng thái đang ghi và lỗi. Khóa thử lại của biểu mẫu và ảnh chuẩn bị giữ trong bộ nhớ phiên giao diện. Máy chủ giữ bill và trạng thái ảnh. Trang kiểm tra lại tài khoản khi quay lại thẻ và xóa dữ liệu giao diện khi đăng xuất hoặc rời trang.
- `src/ui.tsx`, `src/styles.css` và `src/model.ts` bổ sung trạng thái đang xử lý, ảnh chờ và phiên bản lịch khi API cung cấp. Màn hình hủy hoặc thay bill chưa mở trong giao diện vì quy tắc nghiệp vụ còn chờ chốt.

## Chạy kiểm thử

Từ gốc repo, cài phụ thuộc E2E theo [hướng dẫn E2E](../e2e/README.md). Mở bản build ở cổng 4178, sau đó chạy kiểm thử.

```sh
npm run preview --prefix apps/admin -- --host 127.0.0.1 --port 4178
```

```sh
node --experimental-strip-types apps/admin/e2e/frontend-phase2.mjs
```

Có thể đặt `API_URL` nếu đổi cổng hoặc `CHROMIUM_PATH` nếu dùng Chromium đã cài. Bài kiểm thử đưa yêu cầu từ Chromium tới chính bộ xử lý API, dùng SQLite với migration của D1 và kho ảnh giả trong bộ nhớ. Bài kiểm thử giả lập mất phản hồi ghi lịch, ngắt trước khi lưu ảnh thứ hai và ngắt sau khi kho nhận ảnh thứ hai, hai Admin duyệt cùng lúc, tải lại để lấy đúng hai ảnh, ghi/sửa/tìm/hủy lịch, cột NV, điều hướng Trước/Tiếp, bộ lọc tuần và tổng Hôm nay.

Build và 32 ca kiểm thử Node đạt. Chromium qua 320/360/390/430 px với dữ liệu giả. Bộ E2E demo hiện có cũng đạt ở bốn độ rộng, khớp tiêu đề năm màn hình với HTML đã duyệt. Repo chưa có lệnh lint. Chưa nghiệm thu Pages Preview, đăng nhập Access/IdP/MFA, D1 và Google Drive thật, hay bàn phím Safari trên iPhone thật.

## Quyết định còn mở

Chờ chốt doanh thu, lương và khóa kỳ, cọc và hoàn/mất cọc, thanh toán nhiều phương thức, khách thiếu hoặc dùng chung SĐT, số bill và quy tắc hủy/thay bill, phạm vi xem lịch của Staff, loại kho và quyền Drive, ảnh bắt buộc hay tùy chọn, giới hạn và hạn lưu. Phần nghiệp vụ thử dùng dữ liệu giả.
