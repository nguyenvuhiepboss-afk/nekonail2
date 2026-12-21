# Mốc giao diện khung và ô nhập Neko Nail Admin

Đo bản `1844d4d` ở chế độ demo cục bộ, với dữ liệu giả và trình duyệt Chromium. Ba khung nhìn gồm điện thoại 320×640, điện thoại 390×844 và máy tính 1440×900. Gói ảnh trong vault tại `reports/neko-admin-moc-giao-dien-1844d4d.zip` chứa 54 ảnh PNG và kết quả đo `ket-qua.json`.

## Màn hình đã chụp

| Màn hình | Các khung, nhóm và ô cần đối chiếu |
| --- | --- |
| Hôm nay | Số liệu nhanh, nút thao tác và danh sách lịch. |
| Lịch hẹn | Tìm kiếm, nhóm theo ngày, thẻ lịch, form đặt và sửa lịch, hộp xác nhận hủy. |
| Bill | Bộ lọc, danh sách và chi tiết bill. Form Ghi bill gồm tổng tiền, thông tin khách từ lịch, ngày và thanh toán, nhân viên, ảnh. |
| Báo cáo | Cả ba thẻ Doanh số, Lương nhân viên và Khách hàng. Đối chiếu bộ lọc với kết quả, vùng tổng hợp và danh sách. |
| Cài đặt | Cửa hàng, hoa hồng theo từng nhân viên, tài khoản và phân quyền, form tạo tài khoản. |
| Đăng nhập | Nhãn tên đăng nhập và mật khẩu, trạng thái sai thông tin đăng nhập giả lập. |

## Hiện trạng trước thay đổi

- Khung Cửa hàng có viền 1 px màu `#e6d5ca`. Khoảng từ đáy khung đến tiêu đề Hoa hồng nhân viên là 25 px ở cả ba cỡ. Dùng ảnh `07-cai-dat` để đối chiếu độ đậm viền và mức phân tách giữa hai nhóm.
- Ô Giờ hẹn có viền 1 px màu `#c9b6a8` lúc nghỉ, thêm đường bao 3 px màu `#702f3d` khi nhận tiêu điểm bằng bàn phím. Đặt lịch đi qua Giờ hẹn, Tên khách, Số điện thoại, Nguồn, Tiền cọc đúng thứ tự. Tạo tài khoản đi qua Tên, Số điện thoại, Email, Vai trò. Trong Ghi bill, Chromium cần bốn lần Tab để đi hết các điểm dừng trong ô ngày rồi sang Thanh toán. Sau đó Tab sang Nhân viên và Ảnh.
- Đặt lịch chặn giờ `29:99` và số điện thoại `123`, đưa tiêu điểm về đúng ô. Cả hai dùng thông báo kiểm tra hợp lệ của trình duyệt, thiếu lỗi cố định cạnh ô. Sửa giờ và số điện thoại lưu được lịch mẫu.
- Lỗi email quản trị nằm dưới nhóm Quyền minh họa, cách đáy ô email 204-222 px. Lỗi tổng tiền bằng 0 nằm cách đáy ô Tổng tiền 510 px với tên khách dài. Lỗi định dạng ảnh cách ô 39 px. Các lỗi này chưa được liên kết riêng với ô bằng thuộc tính trợ năng. Sửa email, tổng tiền và thay ảnh hợp lệ đều đi tiếp được.
- Trang chính vừa bề rộng trong các ảnh đã chụp. Với tên dài chứa chuỗi không có khoảng trắng, phần tóm tắt lịch cắt tên bằng dấu ba chấm trên điện thoại. Riêng nội dung trong hộp thoại Hủy lịch, Ghi bill và Chi tiết bill rộng 507-526 px ở hai khung nhìn điện thoại. Ảnh `320-14-ghi-bill-loi-tien.png` cho thấy tên trong thẻ Khách từ lịch hẹn bị cắt ở mép phải.

## Ca nghiệm thu sau thay đổi

| Ca | Thao tác | Đạt khi |
| --- | --- | --- |
| KT01 · Phân biệt nhóm | Mở năm mục điều hướng và cả ba thẻ Báo cáo. Tại Cài đặt cuộn từ Cửa hàng qua hai khung hoa hồng, danh sách tài khoản và Quyền theo vai trò. Tại Ghi bill nhìn lần lượt Tổng tiền, thông tin khách, ngày và thanh toán, nhân viên, ảnh. | Nhìn viền, khoảng cách và tiêu đề để nhận ra từng nhóm. Nhãn nằm cùng ô tương ứng, hai card nhân viên liền kề tách rõ và nút lưu gắn với đúng người. |
| KT02 · Tab và Shift+Tab | Dùng bàn phím trên máy tính và bàn phím ngoài với khung điện thoại. Qua chuỗi ô Đặt lịch, Ghi bill và Tạo tài khoản theo thứ tự đã ghi, rồi quay ngược bằng Shift+Tab. Thử đi tới nút lưu, đóng hộp thoại và kiểm tra vị trí tiêu điểm. | Tiêu điểm luôn dễ thấy và theo thứ tự đọc. Ô ngày có thể có nhiều điểm dừng nội bộ. Tiêu điểm trong hộp thoại luôn nhìn thấy được và khi đóng trở về vị trí hợp lý. |
| KT03 · Đặt lịch sai rồi sửa | Nhập giờ `29:99`, số điện thoại `123`, lưu. Sửa giờ thành `10:30`, lưu để xem lỗi số điện thoại. Nhập số giả 10 chữ số và lưu. Lặp lại lỗi giờ trong Sửa lịch. | Từng lỗi nằm cạnh và liên kết với đúng ô. Ô lỗi nhận tiêu điểm sau lần lưu thất bại, giá trị các ô khác được giữ. Lỗi đã sửa biến mất và lịch lưu đúng một lần khi mọi giá trị hợp lệ. |
| KT04 · Ghi bill sai rồi sửa | Chọn nhân viên, lưu với tổng tiền `0`. Gõ `650` để ô hiển thị `650,000`, chọn một tệp văn bản, sau đó thay bằng ảnh mẫu hợp lệ và lưu. | Lỗi tổng tiền nằm cạnh ô tiền, lỗi tệp nằm cạnh ô ảnh, người dùng xác định được ô cần sửa. Ngày, thanh toán và nhân viên giữ nguyên khi sửa. Ảnh hợp lệ hiện xem trước và chỉ tạo một bill có tổng 650.000 đồng. |
| KT05 · Cài đặt sai rồi sửa | Tạo quản trị viên với email thiếu ký tự `@` rồi nhập lại địa chỉ `example.test` hợp lệ. Với dữ liệu giả, thử hai mức hoa hồng cho hai nhân viên liền kề và sửa mức ngoài khoảng hợp lệ. | Lỗi email cạnh ô email. Lỗi hoa hồng thuộc đúng ô và đúng hàng nhân viên. Tên, vai trò và các giá trị hợp lệ được giữ. Thay đổi chỉ áp dụng cho tài khoản hoặc nhân viên đã chọn. |
| KT06 · Nội dung dài và màn hẹp | Dùng tên khách có dấu kèm chuỗi liền dài, thêm nội dung ghi chú dài. Mở lịch, sửa lịch, xác nhận hủy, Ghi bill và Chi tiết bill ở 320 px và 390 px. Lặp ở 1440 px và máy tính phóng to 200%. | Trang và hộp thoại đều vừa ngang. Đọc được tên đầy đủ trong vùng chi tiết, nhãn, lỗi và nút thao tác. Cuộn dọc tới được nút cuối và nút đóng. |
| KT07 · Các màn phụ | Thử tìm khách và lọc bill với dữ liệu giả dài, mở hồ sơ khách. Thử lỗi đăng nhập và các form đổi mật khẩu với phiên mẫu cục bộ của quản trị viên và nhân viên. | Nhãn và nút lọc rõ, lỗi hiển thị sát ô, nội dung dài đọc được. Các khung dùng cùng quy tắc trình bày như ba luồng ưu tiên. |

## Chạy lại phép đo

Mở Admin demo theo [hướng dẫn E2E](README.md), cài Chromium cho Playwright và chạy từ gốc repo với Node.js 22.

```sh
E2E_ARTIFACTS=/tmp/neko-admin-form-baseline \
  node --experimental-strip-types apps/admin/e2e/admin-form-visual-baseline.mjs
```

`DEMO_URL` chọn cổng của máy chủ demo cục bộ. `ADMIN_UI_SOURCE` trỏ tới thư mục `apps/admin` của bản đang được phục vụ, nếu chạy từ bản chụp mã nguồn riêng. `CHROMIUM_PATH` chọn Chromium đã cài. Chương trình chụp ảnh, đo và ghi nhận các vấn đề hiện có. Đánh giá tiêu chí nghiệm thu bằng ca kiểm tra và ảnh đối chiếu. Thiết bị thật, Safari, đăng nhập thật và các form chỉ có ở chế độ có phiên vẫn cần đối chiếu khi nghiệm thu.
