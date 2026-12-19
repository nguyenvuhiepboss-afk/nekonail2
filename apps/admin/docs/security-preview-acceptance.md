# Nghiệm thu bảo mật Preview xác thực Admin, 19/12/2026

Pages Admin đang chạy bằng phiên D1. Kiểm tra HTTPS, truy cập chưa đăng nhập, vai trò Staff, phiên hết hạn, đăng xuất, truy cập ảnh sai bill và ghi dữ liệu giả đạt. Các ca có phiên Admin trên Preview dùng phiên tạm trong D1 thử và phiên này đã được thu hồi.

Đăng nhập và đổi mật khẩu qua HTTPS còn trả 503 trên Cloudflare. Drive chưa có OAuth dành cho ứng dụng nên chưa nghiệm thu tải, đọc và đối chiếu ảnh trên Preview. Hai mục này chặn phát hành. [Deployment, mã đối chiếu và điều kiện nghiệm thu](cloudflare-preview.md)

Sửa phát hiện về hạn mức toàn môi trường bằng cách giữ hạn mức độc lập theo tên đăng nhập và theo IP. Kiểm thử hồi quy đạt trên D1 cách ly và ca 429 có `Retry-After: 900` đạt trên Pages Preview. [Quy trình cấp tài khoản và rollback](backend.md)
