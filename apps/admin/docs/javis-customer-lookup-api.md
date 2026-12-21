# Giao diện tra lịch khách hàng đã xác minh cho Javis

Tài liệu này công bố hợp đồng kỹ thuật cho cổng chỉ đọc `crm_get_my_appointments`, luồng liên kết khách hàng có nhân viên xác minh và chứng thực theo lượt (`X-Neko-Customer-Assertion`), tuân thủ ADR `operations/neko-nail-adr-dinh-danh-khach-javis.md`.

## 1. Biến môi trường và bí mật Cloudflare Pages

| Biến | Loại | Môi trường | Mô tả |
|---|---|---|---|
| `MCP_ENABLED` | Text | Tách riêng `preview` / `production` | `"1"` để mở `/mcp` và `/mcp/customer-links/confirm`; `"0"` để đóng (trả HTTP `404`). |
| `APP_ENV` | Text | `preview` hoặc `production` | Phải khớp tiền tố token (`nk_mcp_prev_*` / `nk_mcp_prod_*`) và trường `env` trong chứng thực. |
| `MCP_CUSTOMER_ASSERTION_SECRET` | Secret | Tách riêng `preview` / `production` | Khóa HMAC-SHA256 dùng chung với thành phần máy chủ Javis, tối thiểu 32 byte UTF-8. Thiếu hoặc ngắn hơn 32 byte → fail-closed `503`. |
| `MCP_ALLOWED_MESSENGER_PAGE_IDS` | Text | Tách riêng `preview` / `production` | Danh sách `pageId` Messenger được phép, phân cách bằng dấu phẩy. Rỗng → fail-closed `503`. |
| `MCP_PILOT_MESSENGER_ACCOUNTS` | Secret | `production` | Danh sách tài khoản thử theo cặp `pageId:senderId`, phân cách bằng dấu phẩy. Mỗi mã gồm chữ số và Trang phải thuộc danh sách Trang được phép. Thiếu hoặc sai định dạng trả `503` cho tra lịch và xác nhận OTP. Cặp ngoài danh sách bị từ chối ngay cả khi đã liên kết thành công với hồ sơ khách. |

Lưu ý: Không tái sử dụng cùng một khóa giữa `preview` và `production`.

## 2. Lược đồ D1 bổ sung

Áp dụng migration tăng dần theo đúng thứ tự: **`0007_optional_staff_email.sql` trước**, rồi mới đến **`0008_customer_identity_links.sql`** (không sửa `0001`–`0007`). Lý do: `0007` dựng lại bảng `users` nên nếu áp `0007` sau `0008` khi đã có dòng trong `customer_identity_links` sẽ bị lỗi khóa ngoại (`FOREIGN KEY constraint failed`). D1 Production hiện đang ở `0001`–`0006`. Sao lưu D1 bằng Time Travel bookmark trước khi áp dụng.

- `customer_identity_links`: Liên kết `channel + page_id + sender_id` → `customers.id`. Có chỉ mục duy nhất theo phần (`WHERE revoked_at IS NULL`) đảm bảo tối đa 1 liên kết còn hiệu lực. Trigger tự động thu hồi liên kết và thử thách khi khách đổi `phone_raw` hoặc `phone_normalized`. Cấm xóa cứng (`IDENTITY_LINK_HISTORY`).
- `customer_link_challenges`: Lưu mã xác nhận OTP 6 số dạng băm `SHA-256(code_salt:code)`, hạn 10 phút, tối đa 5 lần thử, đánh dấu dùng một lần bằng `consumed_at` + `consumed_request_id` duy nhất.
- `mcp_assertion_nonces`: Lưu `SHA-256(service_user_id:jti)` để chặn phát lại chứng thực theo lượt.

## 3. Tài khoản dịch vụ và cấp quyền riêng (thu hồi được)

Cấp hai token **tách biệt** theo nguyên tắc đặc quyền tối thiểu bằng `apps/admin/scripts/mcp-token.mjs`:

```bash
# Token chỉ đọc lịch của chính khách đã xác minh (không có quyền đọc dữ liệu toàn tiệm)
node scripts/mcp-token.mjs issue \
  --env preview \
  --name "Javis Customer Self Lookup" \
  --user-id javis-self-read-prev \
  --created-by <HUMAN_ADMIN_ID> \
  --days 30 \
  --scopes crm.customer_appointments.self.read \
  --create-service-user

# Token riêng cho bước xác nhận OTP ngoài mô hình (chỉ dùng phía máy chủ Javis trước LLM)
node scripts/mcp-token.mjs issue \
  --env preview \
  --name "Javis Link Verifier" \
  --user-id javis-link-verify-prev \
  --created-by <HUMAN_ADMIN_ID> \
  --days 30 \
  --scopes crm.customer_links.verify \
  --create-service-user

# Thu hồi ngay khi nghi ngờ lộ hoặc kiểm thử xong
node scripts/mcp-token.mjs revoke --env preview --id <TOKEN_ID> --revoked-by <HUMAN_ADMIN_ID>
```

Mặc định khi bỏ `--scopes`, CLI vẫn chỉ cấp 7 scope nhân viên/quản trị cũ và **không** tự cấp `crm.customer_appointments.self.read` hay `crm.customer_links.verify`. CLI bắt buộc **tách riêng từng scope khách hàng** và từ chối mọi yêu cầu trộn `crm.customer_appointments.self.read` hoặc `crm.customer_links.verify` với nhau hay với scope nhân viên.

## 4. Định dạng chứng thực theo lượt (`X-Neko-Customer-Assertion`)

Do thành phần máy chủ Javis tạo từ sự kiện Messenger đã kiểm chữ ký Meta và gửi qua HTTP header, **không** đi qua tham số mô hình.

- Định dạng: `v1.<payload_b64url>.<sig_b64url>` (tối đa 2.048 ký tự, base64url không padding).
- Chữ ký: `HMAC-SHA256(MCP_CUSTOMER_ASSERTION_SECRET, "v1." + payload_b64url)` (32 byte).
- Payload JSON phải có **đúng** 11 trường:
  ```json
  {
    "v": 1,
    "purpose": "customer_appointments.self.read",
    "env": "preview",
    "serviceUserId": "javis-self-read-prev",
    "channel": "messenger",
    "pageId": "<ALLOWED_PAGE_ID>",
    "senderId": "<META_PSID>",
    "chatType": "dm",
    "iat": 1797864900,
    "exp": 1797864960,
    "jti": "<UNIQUE_16_TO_128_ASCII_ID>"
  }
  ```
- Ràng buộc kiểm tra:
  - `purpose`: `"customer_appointments.self.read"` cho `crm_get_my_appointments`; `"customer_links.verify"` cho `POST /mcp/customer-links/confirm`.
  - `env` khớp `APP_ENV`; `serviceUserId` khớp `user_id` của Bearer token.
  - `channel === "messenger"`, `chatType === "dm"`, `pageId` nằm trong `MCP_ALLOWED_MESSENGER_PAGE_IDS`.
  - `exp > iat`, `exp - iat <= 120` giây, `iat <= now + 30`, `exp > now`.
  - `jti` chỉ chấp nhận 1 lần trong `mcp_assertion_nonces`.

## 5. Danh mục giao diện

### 5.1. MCP tool `crm_get_my_appointments` (`POST /mcp`)
- Yêu cầu: Bearer token có scope `crm.customer_appointments.self.read` + header `X-Neko-Customer-Assertion` (`purpose = customer_appointments.self.read`).
- `inputSchema`: `{ "type": "object", "properties": {}, "additionalProperties": false }` (không nhận `customerId`, `appointmentId`, `phone`, `name` hay bất kỳ tham số nào).
- Token chỉ có scope này khi gọi `tools/list` chỉ thấy đúng `crm_get_my_appointments`; `resources/list` và `resources/templates/list` đều trả rỗng; gọi tool/resource khác trả `FORBIDDEN`.
- Kết quả thành công (`200`, `Cache-Control: private, no-store`):
  ```json
  {
    "untrustedData": true,
    "data": {
      "timezone": "Asia/Ho_Chi_Minh",
      "appointments": [
        { "appointmentDate": "2026-12-21", "appointmentTime": "10:00", "status": "active" }
      ]
    }
  }
  ```
  Khách đã xác minh nhưng chưa có lịch `active` từ ngày hiện tại (`Asia/Ho_Chi_Minh`) trở đi nhận `"appointments": []`. Chỉ lấy tối đa 20 lịch `active` có `appointment_date >= ngày hiện tại (Asia/Ho_Chi_Minh)` sắp xếp tăng dần để không lộ lịch sử cũ và không làm sót lịch sắp tới.
- Mọi lỗi xác minh/chưa liên kết/hết hạn/thu hồi/phát lại/sai Trang/non-DM/truyền tham số lạ đều trả **cùng một** mã `ACCESS_DENIED` và thông báo chung:
  `"Không thể tra cứu lịch hẹn. Vui lòng xác minh danh tính hoặc liên hệ nhân viên."`

### 5.2. Xác nhận OTP phía máy chủ Javis (`POST /mcp/customer-links/confirm`)
- Chỉ dành cho máy chủ Javis gọi trước khi đưa nội dung vào mô hình.
- Yêu cầu: Bearer token có scope `crm.customer_links.verify` + `X-Neko-Customer-Assertion` (`purpose = customer_links.verify`) + JSON body `{ "code": "123456" }`.
- Thành công (`200`): `{ "data": { "verified": true, "expiresAt": 1805640900 } }` (không trả `customerId`, tên hay SĐT).
- Sai mã / hết hạn / quá số lần thử / không có thử thách: `403 VERIFICATION_FAILED` đồng nhất.

### 5.3. API quản trị tạo thử thách và thu hồi liên kết (chỉ cookie Admin)
- `POST /api/customer-links/challenges`: Body `{ "customerId", "channel": "messenger", "pageId", "senderId" }`. Trả `{ "data": { "challengeId", "expiresAt", "maxAttempts", "code" } }` đúng một lần (`201`, `private, no-store`). Khi `MCP_ALLOWED_MESSENGER_PAGE_IDS` rỗng sẽ fail-closed `503 UNAVAILABLE`.
- `POST /api/customer-links/:id/revoke`: Body `{ "reason": "manual" | "owner_changed" | "customer_merged" }`. Trả `{ "data": { "id", "revoked": true, "reason" } }`.

### 5.4. Quy trình tắt cổng khẩn cấp và thu hồi quyền (Rollback Runbook)
Nếu phát hiện sai sót hoặc sự cố sau khi bật:
1. **Đóng cổng ngay lập tức:** Đặt biến môi trường `MCP_ENABLED="0"` trên Cloudflare Pages (`production` hoặc `preview`) và **deploy lại Pages** để biến mới có hiệu lực. Cả `POST /mcp` và `POST /mcp/customer-links/confirm` lập tức trả HTTP `404` kèm CSP `default-src 'none'`.
2. **Thu hồi token Javis:** Chạy `node scripts/mcp-token.mjs revoke --env <preview|production> --id <TOKEN_ID> --revoked-by <HUMAN_ADMIN_ID>` rồi nạp tệp SQL (quyền `0600`) vào D1 và xóa tệp SQL sau khi nạp. Muốn khóa nhanh toàn bộ token của một tài khoản dịch vụ: đặt `is_active = 0` trên bảng `users` (trigger sẽ tự động thu hồi mọi token còn hiệu lực của tài khoản đó).
3. **Thu hồi liên kết định danh khách bị ảnh hưởng:** Gọi `POST /api/customer-links/:id/revoke` với `{ "reason": "owner_changed" }` (hoặc `"manual"`), hoặc tắt plugin trên bot Javis.
4. **Xoay bí mật chứng thực (khi nghi ngờ lộ khóa):** Thay giá trị `MCP_CUSTOMER_ASSERTION_SECRET` trên Cloudflare Pages, deploy lại, cập nhật khóa đã mã hóa trong `credentials.json` (quyền `0600`) trên máy chủ Javis.
5. **Khôi phục dữ liệu (nếu cần):** Dùng Cloudflare D1 Time Travel bookmark đã lưu trước khi chạy migration `0007` → `0008`.

## 6. Giới hạn tần suất và nhật ký

- Giới hạn tần suất:
  - Token `mcp_tokens`: 60 yêu cầu/phút (`read`), 20 lần xác thực lỗi/15 phút theo băm IP.
  - Theo khách (`self_lookup`, khóa băm SHA-256): 10 lần/phút.
  - Tạo thử thách (`link_issue`, khóa băm): 3 lần/15 phút.
  - Xác nhận OTP (`link_verify`, khóa băm): 10 lần/15 phút + tối đa 5 lần sai/thử thách.
- Nhật ký (`audit_log` và `console.warn`/`error`):
  - `mcp.self_read`: ghi `actor_id`, `entity_type = 'customer_identity_link'`, `entity_id = linkId`, `request_id`, `mcpTokenId`, `mcpTokenPrefix`, `tool`, `itemCount`. Ghi audit lỗi → fail-closed `503`.
  - `customer_link.challenge.create`, `customer_link.verify_failed`, `customer_link.verified`, `customer_link.revoke`.
  - Không ghi SĐT, tên khách, mã OTP, `senderId`, `pageId`, `jti`, Bearer token hay nội dung `X-Neko-Customer-Assertion` vào log hoặc `audit_log`.

## 7. Kết nối riêng cho bot Javis bản thử

Plugin tại `apps/admin/integrations/javis/neko-appointments-preview/` đăng ký công cụ chỉ đọc `neko_preview_my_appointments`. Công cụ gọi đúng `crm_get_my_appointments` qua HTTPS trên nhánh Pages `admin-password-preview`. Cấu hình tĩnh của trình kết nối MCP chỉ xác thực được máy chủ Javis. Plugin tạo thêm chứng thực có hạn 60 giây cho mỗi lần gọi dựa trên ngữ cảnh tin nhắn riêng của lượt hiện tại.

1. **Đưa bằng chứng từ webhook vào lượt Javis.** Tại đầu vào Messenger, kiểm chữ ký trên thân HTTP gốc bằng bí mật của ứng dụng Meta gắn với chính Trang đang nhận sự kiện. Kiểm mã Trang trong bản ghi với mã người nhận tin. Chỉ đóng dấu cho tin nhắn riêng gửi đến bot, loại bình luận, Instagram, tin phản chiếu, dữ liệu phát lại từ hộp thư và lượt bấm Thử bot. Qua đối chiếu Javis 0.777.1, điểm bắt đầu là `messenger_webhook` trong `server/main.py` và đường xử lý tin nhắn trong `server/messenger_bot.py`. Sau khi xác minh, chuyển mã Trang vào khóa nội bộ `verified_messenger_dm_page_id` của lượt trước khi Javis gọi `turn_context.bind`. Mã người gửi của lượt phải lấy từ cùng sự kiện. Giữ dấu xác minh trong đường truyền nội bộ của lượt, ngoài prompt, bản ghi hội thoại và dữ liệu do người gọi API gửi lên.
2. **Cấp quyền cho hai đầu của bản thử.** Triển khai mã API và migration trên D1 Preview. Cấp token Preview với đúng scope `crm.customer_appointments.self.read` cho tài khoản `javis-self-read-prev`, đồng thời đặt bí mật ký riêng và mã Trang thử ở Cloudflare Preview. Tại máy chủ Javis, cài plugin trong brain của bot thử. Dùng `PluginContext.data_dir` để lưu `credentials.json` với quyền tệp 0600. Tệp có bốn trường `bot_id`, `page_id`, `token`, `assertion_secret`. Hai trường cuối phải được mã hóa bằng `secrets_store.encrypt_required` trên máy chủ. Chỉ cấp công cụ tra lịch cho bot thử ở mức chỉ đọc. Giữ lệnh hệ thống ngoài danh sách công cụ của bot để bảo vệ khóa và chứng thực nội bộ.
3. **Xác nhận trên Messenger thử.** Bật plugin cho bot thử sau khi có dấu xác minh từ bước 1. Kiểm bằng hồ sơ giả có lịch, hồ sơ giả chưa có lịch, khách chưa xác minh và câu hỏi về lịch của người khác. Kiểm thêm thiếu dấu xác minh, sai Trang, sai bot và yêu cầu từ bình luận. Khi kết thúc thử, tắt plugin và thu hồi token Preview nếu phiên kiểm thử đã xong.

Kiểm thử cục bộ ngày 21/12/2026 dùng trình nạp công cụ của Javis, Pages Functions và D1 giả riêng. Bốn ca đều đạt. Kiểm thêm lượt thiếu chứng thực, sai Trang, sai bot, gọi từ nhóm hoặc bảng điều khiển đều bị từ chối. Token thử chỉ liệt kê một công cụ tra lịch và trả danh sách tài nguyên rỗng. Ngữ cảnh Messenger trong phép thử do bộ kiểm thử tạo ở phía máy chủ để kiểm đường truyền từ công cụ tới CRM. Cloudflare Preview hiện trả HTTP 404 và Javis 0.777.1 chưa đưa dấu xác minh từ webhook vào ngữ cảnh gọi công cụ. Phần xác nhận mã một lần ở mục 5.2 thuộc luồng máy chủ riêng.

## 8. Kiểm thử có kiểm soát trên bản chính

Plugin `neko-appointments-production` dùng bản kê tại `integrations/javis/neko-appointments-production/plugin.yaml` và dùng chung tệp `integrations/javis/neko-appointments-preview/plugin.py`. Javis nạp hai tệp dưới cùng slug bản chính. Plugin trỏ cố định tới cổng bản chính, đăng ký đúng một công cụ chỉ đọc `neko_my_appointments` và chỉ nhận token bản chính của `javis-self-read-prod`. Tệp `credentials.json` của mỗi plugin nằm trong thư mục dữ liệu riêng của plugin đó.

1. Xác minh Javis đã chuyển dấu xác minh từ webhook vào đúng lượt nhắn riêng như mục 7. Soát lại luồng này trên bản thử trước khi cấp khóa ký cho bản chính. Dùng chính bot và Trang đã định danh để xác nhận lượt thật, lượt thiếu dấu và lượt từ nguồn khác.
2. Đưa đúng các cặp Trang và người gửi của tài khoản thử vào `MCP_PILOT_MESSENGER_ACCOUNTS` trên Cloudflare. Dùng hồ sơ thử có kiểm soát. Áp dụng migration theo mục 2 và cấp token bản chính ngắn hạn với quyền `crm.customer_appointments.self.read` cho `javis-self-read-prod`. Luồng xác nhận OTP dùng token riêng với đúng quyền `crm.customer_links.verify` và nằm ngoài công cụ của mô hình.
3. Sau khi soát bản triển khai, chủ nhóm bật plugin trong Javis và triển khai cấu hình Pages với `MCP_ENABLED="1"`. Kiểm bốn ca của mục 7 và thêm một tài khoản đã liên kết nhưng nằm ngoài danh sách thử. Tắt cổng và thu hồi token theo mục 5.4 nếu phép thử thất bại. Việc mở rộng danh sách sau nghiệm thu cần quyết định riêng.

Từ `apps/admin`, chạy `node --experimental-strip-types e2e/javis-customer-lookup.mjs --production` để kiểm tra plugin và quy tắc bản chính với Wrangler Pages và D1 cục bộ. Lệnh dùng hồ sơ giả và cổng cục bộ. Bỏ `--production` để kiểm tra cấu hình bản thử.
