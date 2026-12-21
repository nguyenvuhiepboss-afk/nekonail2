# Kiểm tra mở tra lịch Neko Nail cho Javis

Ngày 21/12/2026. Quyết định giữ cổng tra lịch đóng. Bản chính chưa có kết quả kiểm thử qua Messenger thật.

| Ca | Pages và D1 cục bộ với dữ liệu giả | Javis bản chính qua Messenger |
| --- | --- | --- |
| Khách đã xác minh, có lịch | Đạt. Chỉ trả ngày, giờ và trạng thái lịch của chính khách. | Chưa chạy |
| Khách đã xác minh, chưa có lịch | Đạt. Trả danh sách rỗng. | Chưa chạy |
| Khách chưa xác minh | Đạt. Từ chối truy cập. | Chưa chạy |
| Yêu cầu xem lịch người khác | Đạt. Từ chối yêu cầu chỉ định khách khác. Token thử chỉ thấy một công cụ tra lịch của chính khách. | Chưa chạy |

## Kết quả đối chiếu

- Bản kê plugin đã cài `neko-appointments-production` có `enabled: false`. Yêu cầu `POST /mcp` trên tên miền bản chính trả `404 NOT_FOUND`. Không thay cấu hình hay cấp token mới trong lượt này.
- `POST /mcp/customer-links/confirm` trả `401` với thông báo đăng nhập dạng văn bản, phù hợp với lớp bảo vệ của Admin. `origin/main` tại `ffefe42` mới định tuyến `/mcp` và worktree có thêm tuyến xác nhận. Bản triển khai thực tế chưa được xác nhận theo mã phiên bản. Khi triển khai tuyến xác nhận mới, kiểm cả hai tuyến trả `404` khi tắt và tra lịch vẫn bị chặn nếu thiếu danh sách tài khoản thử.
- Bộ thử cục bộ cho cấu hình bản chính đạt 7/7 nhóm kiểm tra. Bộ thử tự dựng ngữ cảnh Messenger của công cụ. Kiểm trực tiếp hàm `turn_context.from_meta` trên Javis 0.782.2 với dữ liệu giả cho thấy ngữ cảnh sau `bind` giữ mã người gửi nhưng thiếu `verified_messenger_dm_page_id`, ngay cả khi đầu vào có trường này.
- Webhook trong `server/main.py` kiểm chữ ký với danh sách bí mật ứng dụng Messenger đã cấu hình rồi chuyển payload sang `messenger_bot.handle_webhook`. Bộ định tuyến chọn bot theo mã Trang. Luồng dựng ngữ cảnh của công cụ hiện chưa mang theo bằng chứng chữ ký thuộc đúng ứng dụng của Trang và đúng người gửi trong sự kiện. Công cụ từ chối khi thiếu dấu này. Công cụ cải tiến Javis xác nhận bản cài hiện tại không có quyền ghi kho nguồn Javis OS.

## Phần cần hoàn tất trước khi mở

1. Trong Javis OS, chỉ tạo bằng chứng nội bộ từ tin nhắn riêng hợp lệ sau khi kiểm chữ ký với bí mật ứng dụng của chính Trang nhận, đối chiếu mã Trang với mã người nhận và lấy người gửi từ cùng sự kiện. Chuyển bằng chứng tới `turn_context.bind` qua đường nội bộ, ngoài tham số công cụ, lịch sử trò chuyện và đầu vào API. Kiểm các đường không đủ điều kiện như nhóm, bình luận, kênh khác và tin phát lại.
2. Nghiệm thu trên bot thử bằng tin nhắn riêng thật. Sau đó triển khai CRM và luồng xác nhận trên bản chính, giữ danh sách cho phép theo cặp Trang và người gửi thử. Cấp quyền tra lịch chỉ đọc riêng với quyền xác nhận liên kết. Xác minh bằng cấu hình đang chạy cùng bản triển khai đã định tuyến cả hai cổng.
3. Chạy lại bốn ca trong bảng qua Javis bản chính với tài khoản thử. Ghi kết quả từng ca và mã yêu cầu phù hợp. Nếu ca nào không đạt, đóng cổng, thu hồi token thử và chạy lại sau khi sửa. Chỉ mở cho khách đã xác minh sau khi nghiệm thu đạt.
