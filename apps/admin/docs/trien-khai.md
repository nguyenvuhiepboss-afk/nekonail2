# Triển khai Neko Nail Admin

Ứng dụng quản trị nằm trong `apps/admin/`. Khung React, TypeScript và Vite đã có sẵn. Giữ website Astro ở `apps/website/` tách biệt. Cloudflare Pages dùng `apps/admin/` làm thư mục gốc và `dist/` làm thư mục đầu ra.

## Tài liệu và phạm vi

Đặc tả nghiệp vụ V2 và bản mẫu HTML đã duyệt nằm trong **Tài liệu của nhóm Lập trình** trên Javis. Đặc tả quy định luồng, cách nhập liệu và tiêu chí nghiệm thu. Bản mẫu dùng để đối chiếu giao diện trước khi viết tính năng.

Kho mã này công khai. Chỉ dùng dữ liệu giả trong mã, kiểm thử và bản xem thử. Giữ dữ liệu khách, ảnh giao dịch, chi tiết đối soát và cấu hình có bí mật trong khu vực được cấp quyền.

## Các đợt triển khai

1. Dựng khung năm màn hình từ mã hiện có. Chuẩn bị cấu hình thử, xác thực, quyền Admin và migration Cloudflare D1.
2. Triển khai Lịch hẹn, Hôm nay và Bill. Kiểm tra tạo, sửa, hủy, duyệt và tải ảnh có thể thử lại. API máy chủ kiểm quyền trước khi đọc hoặc ghi dữ liệu và ảnh.
3. Triển khai Báo cáo, Khách hàng và Cài đặt theo quy tắc đã chốt trong đặc tả nội bộ. Kiểm tra số liệu bằng dữ liệu giả có kết quả kỳ vọng.
4. Kiểm tra quyền, chạy kiểm thử đầu cuối, thử phục hồi và kiểm tra thật trên điện thoại. Dùng môi trường thử trước khi chuẩn bị bàn giao.

## Nghiệm thu

- Chạy `npm run build` trong `apps/admin/` và ghi rõ các kiểm thử đã chạy.
- Đối chiếu giao diện ở 320, 360, 390 và 430 px. Kiểm tra riêng bàn phím Safari trên iPhone thật đối với Lịch hẹn, Sửa lịch và Ghi bill.
- Kiểm tra thao tác lặp lại, hai người dùng duyệt cùng lúc và lỗi tải ảnh. Dùng tài khoản thử để xác nhận quyền xem bill và ảnh.
- Bàn giao theo từng đợt, nêu tệp đã đổi, kết quả kiểm thử, phần chưa xác minh và quyết định còn cần chủ cửa hàng chốt.
