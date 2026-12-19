# Nghiệm thu cục bộ đợt 3

Ngày 19/12/2026, nền 263711b và thay đổi nhóm chưa commit. Node 22.23.4, Chrome for Testing 160.0.8195.19 trên Linux. Chạy từ apps/admin theo e2e/README.md và docs/frontend-phase3.md. Với Vite preview tại cổng 4178, chạy thêm lần lượt node --experimental-strip-types cho e2e/frontend-phase2.mjs và e2e/frontend-phase3.mjs.

- Build đạt, npm test đạt 41/41, git diff --check sạch. Chưa có script lint.
- Ba bộ Playwright đạt ở 320/360/390/430 px. Đợt 3 đạt thêm 1280 px. Đã kiểm tra lịch, bill, thử lại ảnh, duyệt hai phiên, lịch sử hủy sau tải lại, doanh thu, lương, mốc hoa hồng và tài khoản với API thử.
- Bổ sung fixture tùy chọn trong server/admin-test-harness.mjs và ca tích hợp trong server/phase3.test.mjs. API Bill trả 2 bill tổng 800.000đ cả trước và sau duyệt, loại bill hủy 200.000đ. Doanh thu từ 1 bill 500.000đ lên 2 bill 800.000đ khi duyệt thêm 300.000đ. Kết quả đúng kỳ vọng. Ca lương riêng khớp 7.500.000 + 56.252 - 10.000 = 7.546.252đ. Xem docs/backend-phase3.md và docs/frontend-phase3.md để tra tệp và bộ dữ liệu tương ứng.

## Điều kiện đợt 4

Có thể rà mã độc lập ngay với dữ liệu giả. Kiểm tra lại ma trận chưa đăng nhập, bị khóa, Staff A/B và Admin cho ảnh, lương, duyệt, đổi phiên và xuất CSV (chưa thấy chức năng xuất). Giữ Staff tắt. Kiểm tra tranh chấp hủy lịch và tạo bill, đối chiếu giao diện, thử PWA, Android và bàn phím Safari iPhone thật ở ghi lịch, sửa lịch và ghi bill. Ghi thiết bị, phiên bản, commit cuối và kết quả từng ca.

Trước nghiệm thu thật cần Preview riêng với tên miền, Access, IdP/MFA, Admin thử và D1 cách ly. Kho R2 thử chưa chứng minh Drive. Chọn My Drive hoặc Workspace, người quản lý, quyền tích hợp tối thiểu, yêu cầu ảnh, dung lượng và hạn lưu. Kiểm tra ảnh qua API, gián đoạn sau khi Drive nhận nhưng D1 chưa ghi, khôi phục bản sao và mở đúng ảnh theo bill.

Cần xác nhận doanh thu theo ngày bill đã duyệt, lương tháng hay ngày công, phân bổ ngày, làm tròn từng bill, phạt và khóa kỳ. Chốt cọc trong tổng bill, vượt tổng, hoàn hoặc mất cọc, thanh toán hỗn hợp và sổ thực thu. Chốt khách thiếu hoặc chung số, số bill mỗi lịch, hủy và thay bill sau khóa kỳ, phạm vi lịch Staff và nhập dữ liệu cũ nếu có.

Chưa phát hành. Chỉ phát hành sau khi có phép, kiểm tra bản sao và diễn tập quay lại bản ứng dụng tương thích trước đó. Nếu phải phục hồi dữ liệu, dừng ghi, khôi phục vào môi trường riêng và đối chiếu giao dịch mới cùng liên kết ảnh trước khi chuyển lại.
