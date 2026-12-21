# Nghiệm thu quyền nhân viên Neko Nail Admin v1

**Kết luận: chưa đạt nghiệm thu cho nhân viên.** Cả hai tài khoản thử đang hoạt động đều bị từ chối ngay khi đăng nhập. Tài khoản quản trị đạt các ca đối chiếu trên cùng bản thử.

## Môi trường và số liệu đối chiếu

Chạy bản dựng của worktree tại `fc379ba` cùng các thay đổi đang có, qua Chromium, Pages HTTPS cục bộ và D1 riêng với đủ 8 migration. Ba tài khoản và toàn bộ lịch, bill, tiền lương đều là dữ liệu giả. Chạy ba vòng với ngữ cảnh trình duyệt mới cho từng tài khoản, ở độ rộng 390 px và 1280 px.

| Tài khoản thử | Bill đã duyệt | Doanh thu và doanh số | Lương gốc | Hoa hồng | Phạt | Lương thực nhận |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nhân viên Linh | 1 | 410.000đ | 200.000đ | 51.250đ | 0đ | 251.250đ |
| Nhân viên Mai | 1 | 300.000đ | 300.000đ | 45.000đ | 10.000đ | 335.000đ |
| Tổng quản trị xem | 2 | 710.000đ | 500.000đ | 96.250đ | 10.000đ | 586.250đ |

Quản trị viên xác nhận các số trên qua API. Giao diện khớp doanh thu Hôm nay và Doanh số 710.000đ, tổng bill của từng nhân viên khi đổi bộ lọc, và tổng Lương 586.250đ với hai dòng nhân viên.

## Kết quả từng yêu cầu

| Yêu cầu | Hai nhân viên | Quản trị viên |
| --- | --- | --- |
| Đăng nhập | Mỗi tài khoản nhận HTTP `401` trong cả ba lần gửi biểu mẫu. Không có cookie phiên và `/api/me` trả `401`. Gọi API đăng nhập một lần mỗi tài khoản cũng trả `401 INVALID_CREDENTIALS`. | Cả ba lần nhận `303`, có cookie phiên và `/api/me` xác nhận vai trò `admin`. |
| Che điện thoại khách theo dạng `093xxx8907` | Bị chặn nghiệm thu qua phiên thật. Các ca máy chủ dùng vai trò thử xác nhận che số khi đọc lịch, bill và xuất bill. | Giao diện Lịch hẹn và báo cáo Khách hàng vẫn hiện số đầy đủ. API lịch, danh sách và chi tiết bill, danh sách khách và CSV khách giữ số đầy đủ. |
| Doanh thu chỉ của người đăng nhập | Bị chặn nghiệm thu qua phiên thật. Kiểm thử máy chủ xác nhận tổng và bill theo người xem. Ba vai trò trong bộ Playwright Doanh thu dùng phiên giả đều đạt. | Tổng ngày 710.000đ. API lọc đúng 410.000đ và 300.000đ, bộ lọc Bill trên giao diện khớp từng tổng. |
| Doanh số và lương chỉ của người đăng nhập | Bị chặn nghiệm thu qua phiên thật. Kiểm thử máy chủ đối chiếu tổng, từng dòng lương và bộ lọc khác nhân viên. Bộ Playwright Báo cáo với phiên giả đạt. | Doanh số 710.000đ, hai dòng lương cộng 586.250đ. API lương khớp tiền gốc, hoa hồng và phạt của từng người. |
| Ẩn và chặn báo cáo Khách hàng | Bị chặn nghiệm thu qua phiên thật. Kiểm thử máy chủ xác nhận chặn API danh sách, chi tiết và CSV khách hàng. Bộ Playwright phiên giả xác nhận ẩn tab và mở thẳng `/reports/customers` trở về Doanh số. | Mở thẳng `/reports/customers` vẫn xem được khách. API danh sách, chi tiết và CSV đều trả `200`. |
| Cài đặt chỉ cho đổi mật khẩu của chính mình | Bị chặn nghiệm thu qua phiên thật. Kiểm thử máy chủ với phiên thử xác nhận phải nhập mật khẩu hiện tại, không thể nhắm tài khoản khác và phiên cũ bị thu hồi. Bộ Playwright phiên giả xác nhận chỉ hiện nút Đặt lại mật khẩu và đường dẫn quản trị quay về `/settings`. | Vẫn xem thông tin cửa hàng, tài khoản, hoa hồng, mở được hộp thoại tạo tài khoản và thấy nút Đổi mật khẩu. Đã đổi địa chỉ cửa hàng mẫu qua API và đọc lại giá trị mới. |

`npm test` đạt 106/106 và `npm run build` thành công. Ba bộ Playwright dùng phiên giả đều đạt. Repo Admin chưa khai báo lệnh `lint`.

## Điều kiện chạy lại

`server/auth.ts` vẫn giới hạn truy vấn thông tin đăng nhập và tạo phiên ở vai trò `admin`. `server/api.ts` còn giới hạn phiên nhân viên ở đường dẫn đổi mật khẩu, và `src/adminApi.ts` còn yêu cầu vai trò `admin` khi tải hồ sơ phiên. Sau khi tích hợp quyền đăng nhập nhân viên, chạy lại từ biểu mẫu thật cho cả hai tài khoản và đối chiếu giao diện với API trong phiên của từng người. Cần xác nhận số đã che trong phản hồi, bộ lọc khác nhân viên không trả dữ liệu, API khách hàng trả `403`, và đổi mật khẩu thành công chỉ cho chính mình, với mật khẩu cũ bị từ chối, mật khẩu mới đăng nhập được và tài khoản còn lại vẫn giữ mật khẩu cũ.
