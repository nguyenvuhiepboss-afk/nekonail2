# Nghiệm thu cục bộ đợt 1, 19/12/2026

Trên nhánh javis/d0e22cd1, chỉ thay đổi apps/admin. Dùng Node 22.23.4, chạy npm ci rồi npm run dev trong apps/admin để xem demo. Demo đặt lại khi tải trang. Bản build mặc định chỉ đọc qua API. Xem frontend.md, backend.md, d1.md và ../e2e/README.md để chạy lại.

Build và kiểm tra kiểu đạt, 18/18 kiểm thử đạt, chưa có script lint. Chromium giả lập chạm qua 5 màn hình ở 320/360/390/430 px và phiên 401. Ảnh lần chạy lại ở /tmp/neko-review-images chỉ lưu tạm. Chưa xác nhận toàn bộ hình ảnh desktop và điện thoại hay bàn phím Safari iPhone thật.

Cập nhật sau security-review.md tại server/access.ts, server/api.ts và server/d1.test.mjs. Trước sửa, lần liên kết đầu thiếu bằng chứng email trả 200 thay vì 403. Sau sửa chỉ liên kết nếu email_verified là boolean true, thiếu hoặc chuỗi bị từ chối và D1 vẫn chưa gắn danh tính. Tài khoản đã liên kết dùng issuer và subject. Cần thử token thực, MFA, đăng xuất, đổi và khóa tài khoản trên Pages giới hạn truy cập với D1 thử riêng. Chưa nghiệm thu Preview hoặc phát hành.

## Đợt 2 theo thứ tự phụ thuộc

1. Backend và frontend dùng api.md để chốt hợp đồng ghi, mã chống lưu lặp, phiên bản bản ghi và lỗi xung đột. Admin ghi, sửa, tìm tên hoặc số, hủy lịch có lịch sử. Tải lại vẫn đúng ngày, đúng khách, cột nhân viên trống đến khi có bill.
2. Tạo bill theo ID lịch. Kiểm tra nguyên tử khi hủy lịch đồng thời lập bill. Dùng dữ liệu giả thử giới hạn bill hiệu lực, cọc và hủy thay thế. Không áp dụng mặc định vào dữ liệu thật.
3. Backend dựng kho ảnh giả qua API máy chủ trước khi nối Drive. Kiểm quyền theo bill và ảnh trên mỗi yêu cầu. Thử ngắt sau ảnh đầu và sau khi kho nhận nhưng D1 chưa ghi. Thử lại và tải lại phải còn một bill đúng hai ảnh.
4. Frontend nối bộ lọc và tổng Bill, chi tiết, duyệt tuần tự và Hôm nay. Hai phiên cùng duyệt chỉ ghi một sự kiện, tính một lần. Đọc lại danh sách, tổng và hàng chờ sau thay đổi, kiểm tra giao ngày Việt Nam.
5. Rà quyền cả ảnh với khách chưa đăng nhập, Admin, tài khoản khóa và hai Staff. E2E chạy lại bốn độ rộng, hai phiên, tải lại và gián đoạn mạng. Giữ Staff tắt. Báo cáo, lương, khách hàng và cài đặt đầy đủ thuộc đợt 3.
