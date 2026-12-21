# Rà soát phân quyền máy chủ cho nhân viên Neko Nail Admin

Chưa đạt nghiệm thu qua đăng nhập nhân viên. Đã chạy 36/36 ca đạt trên bản sao cục bộ chỉ đọc, chặn mạng, dùng SQLite trong bộ nhớ và dữ liệu giả. Kết quả gồm 35 ca có sẵn và một ca kiểm tra 13 đường dẫn đọc trực tiếp với hai phiên nhân viên tạo sẵn và một phiên quản trị. Cả 13 đường dẫn trả 200 cho quản trị viên và 403 cho từng nhân viên trong trạng thái hiện tại.

## Phần đã kiểm

- `server/d1.ts:289-320` che điện thoại trước khi trả dữ liệu. `server/d1.ts:440-499` ràng buộc danh sách, số lượng, tổng tiền, chi tiết và hàng xuất bill theo nhân viên. Các ca ở `server/phone-mask.test.mjs` và `server/revenue-scope.test.mjs` xác nhận số dạng `093xxx8907`, số liệu của từng nhân viên và việc từ chối mở rộng phạm vi bằng bộ lọc.
- `server/phase3.ts:77-115` chặn danh sách và chi tiết khách hàng cùng các API cửa hàng, tài khoản, hoa hồng. Báo cáo doanh số và lương lấy phạm vi từ phiên. Các ca ở `server/reports-scope.test.mjs` gọi trực tiếp bộ xử lý để kiểm tra hai nhân viên và quản trị viên.
- `server/api.ts:103-110` và `server/auth.ts:172-213` ràng buộc đổi mật khẩu với phiên và mật khẩu hiện tại. Ca ở `server/auth.test.mjs:179` xác nhận yêu cầu nhắm sang tài khoản khác bị từ chối, tài khoản còn lại giữ nguyên mật khẩu và các phiên cũ của người đổi bị thu hồi.
- `server/exports.ts:21` chặn CSV khách hàng cho nhân viên. Qua API, cả hai CSV hiện trả 403 cho nhân viên và trả tệp cho quản trị viên. Kiểm thử tệp xuất và ảnh dùng dữ liệu giả ở `server/phase4.test.mjs`. `server/d1.ts:646-655` hiện giữ quyền xem ảnh bill cho quản trị viên và ràng buộc ảnh với bill tương ứng. `functions/_middleware.ts:22-28` lấy bí mật Drive từ môi trường máy chủ.

## Phần cần xác nhận sau tích hợp

1. `server/auth.ts:137,155` chỉ đăng nhập và cấp phiên cho quản trị viên. `server/api.ts:97` chặn nhân viên ở mọi đường dẫn ngoài đổi mật khẩu, kể cả Doanh thu và Báo cáo. Mở theo danh sách đường dẫn và phương thức được phép cho nhân viên. Giữ kiểm tra quyền với thao tác ghi, ảnh bill và liên kết danh tính khách hàng khi thay lớp chặn chung.
2. `server/exports.ts:50-55` chỉ ghi nhật ký xuất cho quản trị viên. Nếu bước tích hợp mở CSV bill cho nhân viên, quyền tạo bản xuất và ghi nhật ký cần áp dụng theo loại CSV. Kiểm tra nội dung tệp thật chỉ có bill của người đăng nhập và số điện thoại đã che. CSV khách hàng phải tiếp tục trả 403.
3. `src/adminApi.ts:126-129` hiện chỉ nhận vai trò quản trị. Sau tích hợp, đăng nhập bằng hai tài khoản nhân viên thử có số liệu khác nhau và một quản trị viên. Đối chiếu API trực tiếp và giao diện cho số điện thoại, tổng và chi tiết bill, doanh số, lương, báo cáo khách hàng, Cài đặt và CSV.

Phạm vi lần này là rà mã và kiểm thử cục bộ cho phân quyền. Chưa kiểm thử bản triển khai hoặc nghiệm thu giao diện bằng luồng đăng nhập thực.
