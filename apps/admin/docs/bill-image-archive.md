# Lưu ảnh bill ở R2 và Google Drive

Ảnh mới được lưu vào R2 khi Pages có binding `PREVIEW_BILL_IMAGES` và `BILL_IMAGE_BACKEND=r2`. API giữ ảnh riêng tư và chọn kho theo từng bản ghi D1. Ảnh Drive từ trước vẫn được đọc qua cấu hình Drive của môi trường. Ảnh thu nhỏ JPEG tối đa 320 px và 50 KB lưu cùng bucket với tiền tố `thumbnail/`. Nếu thiếu ảnh thu nhỏ, API lấy ảnh đầy đủ.

Worker Production chạy một lượt mỗi ngày lúc 02:00 giờ Việt Nam. Mỗi lượt chuyển tối đa 4 ảnh và dọn tối đa 4 ảnh đã chuyển ở các lượt trước. Khi bật lịch trên Preview, Worker Preview chạy mỗi 5 phút từ 02:00 đến 06:55 giờ Việt Nam. Worker chỉ xét ảnh đã tải thành công đủ 60 ngày, tính từ `uploaded_at`. Thư mục Drive dành riêng cho ảnh bill có các thư mục con theo năm và tháng của bill, với tên tệp như `NK-0004-01.jpg`.

Worker lưu trước ID đích trong D1, đối chiếu SHA-256 và kích thước, rồi mới đổi kho đọc sang Drive. Trong thời gian chờ dọn, API còn có thể đọc bản R2 nếu Drive lỗi. Lượt dọn kiểm lại tệp Drive trước khi xóa đúng đối tượng ảnh gốc trên R2. Mất phản hồi sau khi Drive đã nhận tệp sẽ dùng lại cùng ID ở lần thử tiếp theo. Ảnh thu nhỏ được giữ trên R2.

## Cấu hình và phát hành

1. Bật R2 trên tài khoản Cloudflare. Tạo hai bucket Standard riêng tư `nekonail-bill-images-preview` và `nekonail-bill-images`. Dùng bucket Preview với Pages và Worker Preview. Dùng bucket Production với Pages và Worker Production. Không đặt quy tắc xóa tự động theo tuổi cho bucket này.
2. Áp migration `0012_bill_image_archive.sql` và deploy Pages qua workflow Admin tương ứng. Để bật tải ảnh mới vào R2, gắn bucket đúng môi trường vào `PREVIEW_BILL_IMAGES` và đặt `BILL_IMAGE_BACKEND=r2` trong cấu hình Pages. Chỉ đổi Production sau khi đã thử trên Preview.
3. Cấp bốn secret `DRIVE_BILL_FOLDER_ID`, `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` cho Worker. Dùng cùng bộ OAuth và cùng thư mục gốc đã xác minh của Pages trong **chính môi trường đó**. Tách thư mục thử và thư mục thật. Token của workflow cần quyền triển khai Workers và đọc Pages. Kiểm tra kết nối bằng dữ liệu giả trên Preview trước khi bật lịch Production.
4. Chạy workflow **Deploy Neko Nail Bill Image Archive** với môi trường và SHA đã chạy trên Pages. Worker dùng cùng D1, cùng bucket và không có URL công khai.
5. Trên Preview, tạo hai ảnh giả. Cho một ảnh vượt mốc 60 ngày trong D1 Preview và để ảnh kia ở dưới mốc. Kiểm tra ảnh cũ xuất hiện trong đúng thư mục, API vẫn trả đúng ảnh, bản đầy đủ trên R2 được dọn sau lượt xác minh thứ hai và ảnh thu nhỏ còn mở được. Thử thêm lỗi Drive để xác nhận bản R2 được giữ.

Cloudflare Worker Logs có sự kiện `bill_image_archive_result`, `bill_image_archive_failed` và số lần thử theo ảnh. Lượt 02:00 ghi `bill_image_r2_usage_high` khi dung lượng ảnh ước tính từ D1 đạt 8 GB. So chiếu phần sử dụng thực tế ở R2 Dashboard, gồm cả dữ liệu ngoài ứng dụng.

Khi cần tạm dừng chuyển kho, tắt Cron Trigger của Worker. Giữ cấu hình đọc hai kho của Pages để tiếp tục mở ảnh đã chuyển.
