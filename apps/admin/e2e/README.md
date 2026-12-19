# Kiểm thử trình duyệt

Từ gốc repo, chạy `npm ci --prefix apps/admin` và `npm ci --prefix apps/admin/e2e`, sau đó `npx --prefix apps/admin/e2e playwright install chromium`. Mở hai terminal: chạy `npm run dev --prefix apps/admin -- --host 127.0.0.1 --port 4180` và `npm run build --prefix apps/admin && npm run preview --prefix apps/admin -- --host 127.0.0.1 --port 4178`. Trong terminal thứ ba chạy `npm test --prefix apps/admin/e2e`. Có thể đặt biến `REFERENCE_HTML` trỏ tới HTML mẫu để so sánh tiêu đề và lưu ảnh từng màn hình; `E2E_ARTIFACTS` đổi thư mục ảnh (mặc định `/tmp/neko-e2e`). Có thể dùng `CHROMIUM_PATH` nếu cần trình duyệt đã cài.

Kiểm thử dùng dữ liệu giả, trình duyệt Chromium giả lập chạm ở bốn độ rộng; kiểm tra năm màn hình, tràn ngang trang, tạo và sửa lịch, nhập giờ và tiền, ghi bill và xem trước ảnh, trạng thái 401 giả lập. Khi có HTML mẫu, kiểm tra tiêu đề và lưu cặp ảnh để người xem đối chiếu; không tự động xác nhận mọi khác biệt hình ảnh. Xác minh đăng nhập thực bằng bộ kiểm thử Pages cục bộ bên dưới.

Chưa kiểm tra bàn phím Safari trên iPhone thật: cần kiểm tra riêng dòng ghi lịch (giờ, tên, SĐT, cọc), hộp thoại sửa lịch (giờ, cọc), và tổng tiền trong ghi bill khi bàn phím mở; ghi thiết bị, phiên bản iOS/Safari, mã commit và kết quả. Không thể suy ra kết quả này từ Chromium giả lập.

## Xác thực trên Pages cục bộ

Dùng [hướng dẫn chạy Pages và D1 cục bộ](../docs/backend.md#chạy-cục-bộ) với một vùng trạng thái Wrangler riêng. Cấp mật khẩu cho tài khoản Admin trong dữ liệu mẫu. Đặt `AUTH_E2E_USERNAME` là tên đăng nhập và `AUTH_E2E_PASSWORD_FILE` là đường dẫn tới tệp mật khẩu có quyền `0600` nằm ngoài repo. Chạy `node apps/admin/e2e/auth.mjs`. Có thể đặt `AUTH_E2E_URL` để đổi địa chỉ HTTPS cục bộ và `AXE_PATH` để chạy thêm axe-core.

Bộ kiểm thử dùng dữ liệu kiểm thử mới mỗi lần chạy. Nó đổi mật khẩu sang một giá trị ngẫu nhiên, thu hồi phiên và sử dụng hết hạn mức đăng nhập của tài khoản mẫu.
