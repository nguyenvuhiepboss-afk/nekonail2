# Kết quả hồi quy E2E cục bộ

Ngày 19/12/2026, worktree nhánh javis/d0e22cd1, gồm thay đổi chưa commit. Build TypeScript và Vite đạt. Chạy một lượt bốn bộ Playwright trên Chromium đã cài, dữ liệu giả và API cục bộ hoặc giả lập.

- 320, 360, 390, 430 px: đạt năm màn hình, chạm, tràn ngang, tạo và sửa lịch, nhập giờ và cọc, ghi bill và ảnh giả.
- Bốn độ rộng: đạt luồng lịch, mất phản hồi và tải lại, khôi phục hai ảnh, hai phiên duyệt và đồng bộ Hôm nay.
- Bốn độ rộng và 1280 px: đạt lịch sử khách, doanh thu, lương, hoa hồng và tài khoản.
- 390 px: đạt trường hợp ghi thành công nhưng tải lại lỗi, tạo bill và tải ảnh một lần, thử lại ảnh từ chi tiết bill. Ca riêng này chưa chạy ở ba độ rộng còn lại.
- Phiên 401 giả lập và liên kết đăng nhập đạt. Tiêu đề năm màn hình khớp HTML mẫu; ảnh lưu tại /tmp/neko-e2e, chưa đối chiếu tự động toàn bộ hình ảnh.

Không phát hiện lỗi trong các ca đã chạy. Log UNAVAILABLE ở bộ đợt 2 thuộc ca giả lập mất phản hồi, bộ kiểm thử hoàn tất thành công. Đây là một lượt chạy nên chưa đo được tỷ lệ bất ổn. Chưa kiểm thử Cloudflare Access/IdP/MFA, Preview D1, Google Drive thật, thiết bị Android thật và PWA. Chưa kiểm tra bàn phím Safari trên iPhone thật; cần ghi thiết bị, iOS/Safari, commit và kết quả các trường lịch, sửa lịch và tổng tiền bill khi bàn phím mở. Các quyết định nghiệp vụ về lương, cọc và hủy bill còn chờ xác nhận.

Cách chạy theo README.md; môi trường lần này cần đặt CHROMIUM_PATH=/home/javis/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome vì bản Chromium mặc định của Playwright không có trong cache.
