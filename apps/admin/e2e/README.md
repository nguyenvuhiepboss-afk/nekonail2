# Kiểm thử trình duyệt

Từ gốc repo, chạy `npm ci --prefix apps/admin` và `npm ci --prefix apps/admin/e2e`, sau đó `npx --prefix apps/admin/e2e playwright install chromium`. Mở hai terminal: chạy `npm run dev --prefix apps/admin -- --host 127.0.0.1 --port 4180` và `npm run build --prefix apps/admin && npm run preview --prefix apps/admin -- --host 127.0.0.1 --port 4178`. Trong terminal thứ ba chạy `npm test --prefix apps/admin/e2e`. Có thể đặt biến `REFERENCE_HTML` trỏ tới HTML mẫu để so sánh tiêu đề và lưu ảnh từng màn hình; `E2E_ARTIFACTS` đổi thư mục ảnh (mặc định `/tmp/neko-e2e`). Có thể dùng `CHROMIUM_PATH` nếu cần trình duyệt đã cài.

Kiểm thử dùng dữ liệu giả, trình duyệt Chromium giả lập chạm ở bốn độ rộng; kiểm tra năm màn hình, tràn ngang trang, tạo và sửa lịch, nhập giờ và tiền, ghi bill và xem trước ảnh, trạng thái 401 giả lập. Khi có HTML mẫu, kiểm tra tiêu đề và lưu cặp ảnh để người xem đối chiếu; không tự động xác nhận mọi khác biệt hình ảnh. Vite preview chỉ phục vụ bản tĩnh và API 401 được giả lập, không chứng minh đăng nhập thực hay quyền Cloudflare Access.

Chưa kiểm tra bàn phím Safari trên iPhone thật: cần kiểm tra riêng dòng ghi lịch (giờ, tên, SĐT, cọc), hộp thoại sửa lịch (giờ, cọc), và tổng tiền trong ghi bill khi bàn phím mở; ghi thiết bị, phiên bản iOS/Safari, mã commit và kết quả. Không thể suy ra kết quả này từ Chromium giả lập.
