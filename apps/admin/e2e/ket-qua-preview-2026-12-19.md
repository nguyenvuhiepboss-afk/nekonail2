# Kiểm thử E2E Cloudflare Preview, 19/12/2026

- Địa chỉ: https://admin-v2-preview.nekonail-admin.pages.dev/; bản triển khai theo báo cáo hạ tầng dùng commit `6a47e8f`.
- Playwright 1.58.2 với Chromium sẵn có: truy cập trực tiếp trên màn hình 1280 × 800 và giả lập cảm ứng 390 × 844 đều nhận HTTP 503, nội dung “Dịch vụ tạm thời không khả dụng.” Ảnh chụp tạm: `/tmp/neko-preview-desktop.png`, `/tmp/neko-preview-mobile.png`.
- Không thể kiểm thử đăng nhập, đăng xuất, phân quyền, tạo bill, lưu và tải lại từ D1, tải ảnh lên Drive, xem lại ảnh hoặc đánh giá giao diện ứng dụng: trang không mở được. Không coi 503 là xác thực thành công hay bằng chứng các luồng nghiệp vụ đạt.
- Chưa thử trên iPhone, Safari hoặc Android thật; Chromium giả lập không xác nhận trải nghiệm trên thiết bị thật.
- Theo báo cáo `../docs/cloudflare-preview.md`, Preview còn thiếu Cloudflare Zero Trust/Access và OAuth Drive cho ứng dụng; sửa Drive trong worktree chưa nằm trong deployment. Cần cấu hình hợp lệ, triển khai bản có sửa lỗi, cấp danh tính thử rồi chạy lại toàn bộ luồng, xác minh ảnh trong đúng thư mục và quyền riêng tư.

## Kiểm tra lại trước nghiệm thu tên miền

- Kiểm tra HTTPS bằng curl ngày 19/12/2026 UTC: `admin.nekonail.vn` không phân giải được DNS, nên chưa thể kiểm tra chứng chỉ hoặc truy cập ứng dụng trên tên miền này. Giá trị TLS khi DNS thất bại không chứng minh chứng chỉ hợp lệ.
- Preview vẫn trả HTTP 503; chứng chỉ TLS được curl xác minh thành công. Website chính `nekonail.vn` trả HTTPS 200 với xác minh TLS thành công. Đây là kiểm tra truy cập trang chủ, không phải kiểm tra toàn bộ chức năng website.
- Chưa thể nghiệm thu phiên đăng nhập, phân quyền, lưu dữ liệu, tải lên và xem lại ảnh bằng trình duyệt. Chưa phát sinh dữ liệu thử trong lần kiểm tra này.
- Chưa dọn fixture trong D1 Preview do nhóm tạo trước đó: chúng đang phục vụ nghiệm thu tiếp theo, và lần này chưa xác minh được đầy đủ danh tính cùng quan hệ của từng bản ghi để xóa có chọn lọc. Theo báo cáo D1, có dữ liệu giả và metadata ảnh giả trong Preview; chưa xác nhận xóa. Cần kiểm kê và dọn sau khi nghiệm thu, chỉ nhắm đúng dữ liệu thử, không động đến Production hoặc dữ liệu thật.
