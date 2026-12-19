# Kiểm tra tích hợp đợt 2

Đạt các luồng cục bộ đã kiểm tra. Chưa nghiệm thu toàn bộ mục 7. Chỉ bổ sung tài liệu trong lượt ghép này. Không phát hiện sai lệch hợp đồng cần sửa trong các luồng đã chạy.

## Bằng chứng và cách chạy lại

Từ apps/admin với Node 22.23.4, chạy npm run build (gồm hai bước kiểm tra kiểu), npm test (32/32 đạt). Không có script lint. git diff --check đạt. Dùng hướng dẫn e2e/README.md và docs/frontend-phase2.md để mở demo và bản build rồi chạy cả hai bộ. Đặt CHROMIUM_PATH tới Chromium cài sẵn nếu thiếu bản mặc định như lần chạy này.

- Chromium 320/360/390/430 px đạt cả hai bộ. Demo kiểm tra năm màn hình, nhập lịch, sửa, bill, ảnh mẫu, phiên 401 và tiêu đề theo HTML. Chưa đối chiếu tự động từng chi tiết hình ảnh.
- Bản build gọi trình xử lý API qua bộ thử SQLite và kho ảnh giả. Đạt ghi, tìm, sửa, hủy lịch, chống trùng khi mất phản hồi, cột NV, lọc tuần, duyệt tuần tự, hai phiên duyệt cùng bill, tổng Hôm nay và phục hồi hai ảnh sau gián đoạn và tải lại. Cần kiểm tra thêm toàn bộ tổ hợp bộ lọc và hai thiết bị thật.
- Chưa xác minh Preview giới hạn truy cập, Access/MFA, D1 từ xa, Drive thật và bàn phím Safari iPhone. Kho R2 thử chưa chứng minh quyền Drive. Cần kiểm tra quyền từng bill qua API máy chủ, ảnh riêng tư và phục hồi khi đổi thiết bị trước khi phát hành.

## Phụ thuộc đợt 3

1. Ưu tiên lịch sử khách. server/d1.ts chỉ liệt kê lịch active. src/adminApi.ts suy ra khách từ lịch và bill nên khách chỉ có lịch hủy có thể biến mất. src/Reports.tsx chỉ hiện lịch sử hủy ở demo. Bổ sung danh sách khách độc lập và lịch sử phân trang theo customerId cho Admin. Kiểm thử hủy lịch duy nhất rồi tải lại, dòng lịch phải mất nhưng khách, nhãn hủy và lịch sử vẫn còn.
2. Báo cáo theo kỳ và nhân viên cần truy vấn tổng phía máy chủ, cùng ngày nghiệp vụ với Hôm nay. Tạo bộ giả có tổng tính độc lập cho biên ngày, tuần, tháng, bill chờ, duyệt và hủy. Chốt căn cứ doanh thu, xử lý cọc, hoàn hoặc mất cọc, thanh toán hỗn hợp, số bill mỗi lịch, hủy và thay bill, khách thiếu hoặc trùng SĐT.
3. Lương và Cài đặt cần định danh nhân viên ổn định, lịch sử mức lương theo ngày hiệu lực và kiểm tra quyền tài khoản. Chốt lương tháng hoặc ngày, cơ sở và cách làm tròn hoa hồng, khóa kỳ và phạm vi Staff. Dùng giả định ghi rõ trong bộ thử khi chưa chốt.
4. Có thể làm ba phần trên bằng dữ liệu giả trong khi chờ xác nhận kho Drive, tài khoản tích hợp, quyền thư mục, yêu cầu số ảnh, giới hạn và hạn lưu. Giữ ảnh sau API máy chủ. Chưa phát hành production.
