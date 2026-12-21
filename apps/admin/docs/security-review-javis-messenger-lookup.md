# Rà soát dấu xác minh Messenger cho tra lịch Javis

Ngày 21/12/2026. Phạm vi: mã Neko Nail Admin trong worktree này và giao diện tích hợp plugin Javis. Chưa có mã nguồn webhook của Javis 0.777.1 trong worktree để xác nhận cách triển khai thực tế. Không thử cổng bản chính.

## Kết luận và vị trí

| Mức | Vị trí | Tác động | Cách khắc phục |
| --- | --- | --- | --- |
| Chặn mở bản chính | `integrations/javis/neko-appointments-preview/plugin.py:101-114`; `docs/javis-customer-lookup-api.md:141,145` | Plugin cần `verified_messenger_dm_page_id`, nhưng báo cáo tích hợp hiện tại xác nhận Javis 0.777.1 chưa chuyển dấu từ webhook vào ngữ cảnh công cụ. Lượt Messenger hợp lệ bị từ chối, nên bốn ca thật chưa thể nghiệm thu. Nếu cấp dấu từ đầu vào không tin cậy, người gọi có thể mạo nhận một cặp Trang và người gửi đã liên kết. | Tại webhook Messenger của Javis, xác thực chữ ký Meta trên thân HTTP gốc trước khi phân tích; kiểm `recipient.id` đúng Trang cấu hình và `sender.id` từ chính sự kiện đó. Chỉ cấp dấu cho tin nhắn riêng hợp lệ, rồi truyền cả mã Trang và mã người gửi qua ngữ cảnh nội bộ của cùng lượt trước `turn_context.bind`. Không nhận dấu từ tham số API, prompt, lịch sử chat, nội dung công cụ hay bản ghi phát lại. Kiểm thử lượt thật, lượt thiếu dấu, sai Trang, khác kênh và lượt phát lại ở ranh giới webhook đến công cụ. |
| Đang đóng an toàn | `integrations/javis/neko-appointments-production/plugin.yaml:5`; `functions/_middleware.ts:42`; `docs/javis-customer-lookup-api.md:9,145` | Plugin bản chính đang `enabled: false`; `MCP_ENABLED=0` khiến `/mcp` trả 404 theo trạng thái nhóm đã kiểm. Không có bằng chứng ca nào chạy qua Javis bản chính. | Giữ đóng cho đến khi có bằng chứng tích hợp webhook và chuẩn bị đủ điều kiện thử bản chính bên dưới. |

## Ranh giới đã có trong mã CRM

- Plugin chỉ gọi khi `kenh=messenger`, `chat_type=private`, `chat_id=sender_id`, có dấu Trang hợp lệ, đúng `bot_id` và Trang cấu hình; tham số công cụ phải là `{}` (`plugin.py:101-114,145-155`). Chứng thực gửi sang CRM là HMAC theo lượt, có hạn 60 giây (`plugin.py:33-51,120-137`). Bí mật nằm trong tệp dữ liệu quyền 0600, giá trị mã hóa (`plugin.py:79-99`).
- CRM kiểm chữ ký, mục đích, môi trường, dịch vụ, Trang cho phép, danh sách tài khoản thử bản chính và thời hạn (`server/customer-links.ts:195-283`); nonce chỉ dùng một lần (`server/customer-links.ts:285-305,401-411`). Sau đó chỉ truy vấn liên kết còn hạn theo chính `channel + page_id + sender_id` và chỉ trả ngày, giờ, trạng thái của lịch còn hiệu lực thuộc khách đã liên kết (`server/customer-links.ts:432-466`).
- Bộ kiểm thử cục bộ `server/customer-links.test.mjs` đạt 9/9 ngày 21/12/2026, gồm bốn ca quyền chuẩn và các trường hợp chữ ký, thời hạn, phát lại, Trang sai, môi trường sai và tài khoản ngoài danh sách thử. Bộ E2E dùng `e2e/javis-plugin-runner.py:30-35,96-100` để tự dựng `turn_context`; nó chưa kiểm chứng đường truyền thật từ webhook Javis.

## Điều kiện chạy lại bốn ca trên bản chính

1. Có bản Javis đã gắn dấu từ webhook ký hợp lệ vào đúng lượt, bằng chứng kiểm thử trên bot thử chứng minh dấu không xuất hiện ở lượt thiếu chữ ký, sai Trang, nhóm/bình luận, kênh khác, hộp thư phát lại và lượt thử bot.
2. Triển khai API và migration liên kết khách trên D1 bản chính; cấu hình bí mật ký riêng, Trang cho phép, danh sách chính xác các cặp Trang/người gửi thử và token ngắn hạn chỉ có `crm.customer_appointments.self.read`. Token xác minh OTP dùng quyền riêng, ngoài công cụ của mô hình. Cấu hình plugin bản chính đúng bot, Trang, token và bí mật trong kho bí mật máy chủ.
3. Chỉ trong phiên thử có kiểm soát, bật cổng và plugin cho bot thử. Kiểm qua Messenger thật: đã xác minh có lịch chỉ trả ngày, giờ, trạng thái của chính mình; đã xác minh chưa có lịch trả mảng trống; chưa xác minh bị từ chối; yêu cầu lịch người khác bị từ chối. Kiểm thêm tài khoản đã liên kết nhưng ngoài danh sách thử và các lượt thiếu dấu/sai Trang. Ghi kết quả và mã yêu cầu không chứa dữ liệu cá nhân hay bí mật. Nếu ca sai quyền không bị chặn, đóng cổng và thu hồi token theo quy trình ở `docs/javis-customer-lookup-api.md:119-123`.

Trạng thái hiện tại: điều kiện 1 chưa được xác nhận; cổng và plugin bản chính đang đóng. Vì vậy chưa được tính là bốn ca đã đạt trên bản chính.
