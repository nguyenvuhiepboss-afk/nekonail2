# Neko Nail Admin V2, 19/12/2026

Tài liệu lưu lần nghiệm thu trước bản đăng nhập bằng mật khẩu. Dùng [kết quả Preview hiện tại](cloudflare-preview.md) để xét phát hành.

**Chưa phát hành.** Kiểm tra lại HTTPS tại https://admin-v2-preview.nekonail-admin.pages.dev trả 503. admin.nekonail.vn chưa phân giải DNS nên chưa xác minh được HTTPS. Website chính nekonail.vn trả HTTPS 200.

GitHub API xác nhận PR #1 đang mở, Draft, chưa merge. Javis báo không có CI. Preview chạy 6a47e8f, chưa có bản sửa thử lại khi đổi token Drive thất bại. Theo báo cáo bảo mật, 46/46 kiểm thử cục bộ đạt, build đạt và npm audit báo 0 lỗ hổng.

## Bằng chứng và giới hạn

- Theo cloudflare-preview.md và báo cáo E2E, 38/38 yêu cầu bị chặn khi thiếu Access. Chromium máy tính và điện thoại giả lập đều nhận 503. Chưa thử điện thoại thật.
- Theo cloudflare-d1-setup.md, hai D1 riêng đã chạy đủ 3 migration. Đã đọc ghi trực tiếp D1 Preview và thử phục hồi SQL vào SQLite cách ly. Production có 12 bảng nghiệp vụ trống. Preview còn dữ liệu giả, cần kiểm kê trước khi dọn. Hai bản ghi ảnh chỉ chứa metadata.
- Theo drive-access-check.md, Javis đọc được thư mục riêng tư neko nail/quan-ly-cua-hang. Preview đã đặt đúng thư mục nhưng ứng dụng chưa có OAuth.

## Điều kiện phát hành

1. Chủ tài khoản kích hoạt Cloudflare Zero Trust, xác định tài khoản thử được phép và cấp OAuth Google Drive cho ứng dụng để đọc ghi ảnh tại thư mục đích. Lưu thông tin xác thực trong Cloudflare Secrets, không gửi qua chat.
2. Bảo vệ cả hai địa chỉ Preview bằng Access, cấu hình issuer và audience, triển khai lại bản sửa Drive. Thử đăng nhập Admin, từ chối người thiếu quyền, lưu và đọc lại bill giả qua ứng dụng, tải và xem lại ảnh giả, kiểm tra truy cập sai bill và truy cập công khai đều bị từ chối.
3. Sau nghiệm thu, cấu hình Access và bí mật riêng cho Production, tắt chế độ demo, kiểm tra binding D1 Production trước khi gắn tên miền và xác minh HTTPS.

## Khôi phục

Hiện chưa có bản Production Admin để quay lại. Nếu lần phát hành đầu lỗi, chặn truy cập Admin bằng Access, tháo tên miền riêng của Admin và giữ nguyên website chính. Với các lần sau, quay về bản Pages Admin đã nghiệm thu nếu tương thích schema. Nếu lỗi dữ liệu, dừng ghi, sao lưu hiện trạng, phục hồi bản trước sự cố vào D1 cách ly và đối chiếu dữ liệu cùng tham chiếu ảnh trước khi chuyển binding. Kiểm tra lại quyền và đọc ghi trước khi mở truy cập.
