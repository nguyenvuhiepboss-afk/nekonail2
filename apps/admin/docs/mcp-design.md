# Thiết kế kỹ thuật tích hợp MCP cho Neko Nail CRM (Admin)

Ngày lập: 20/12/2026. Cập nhật hoàn thiện (sau rà soát bảo mật và lập ma trận kiểm thử E2E): 20/12/2026.
Trạng thái: **Đề xuất đã rà soát thiết kế (chưa triển khai mã nguồn, chưa thay đổi Preview hay Production)**.

Tài liệu này là nguồn thiết kế kỹ thuật chi tiết duy nhất cho lớp MCP (Model Context Protocol) của `apps/admin`, đi kèm phụ lục đặc tả `operations/dac-ta-ky-thuat-mcp-neko-nail.md` (bổ sung cho đặc tả V2 `operations/dac-ta-ky-thuat-app-quan-ly-neko-nail.md`). Phạm vi hiện tại chỉ cập nhật tài liệu kiến trúc và ADR, không sửa mã chạy, không redeploy Preview và không đụng Production.

> **Lưu ý về nguồn rà soát:** Nội dung cập nhật này xử lý đầy đủ các phát hiện bảo mật mức Cao/Trung bình/Thấp và ma trận kiểm thử 5 nhóm dựa trên đối chiếu trực tiếp mã nguồn `apps/admin` tại commit `eceeb06` (`0001_admin_foundation.sql`, `0004_admin_password_auth.sql`, `d1.ts`, `mutations.ts`, `api.ts`, `http.ts`, `phase2.ts`, `phase3.ts`, `auth.ts`, `payroll.ts`, `functions/_middleware.ts`, `server/admin-test-harness.mjs`).

## 1. Hiện trạng theo bằng chứng rà soát mã nguồn

Rà soát chỉ đọc trên kho `apps/admin` (nhánh `javis/d0e22cd1-r4`, tách từ `origin/main` commit `eceeb06`, PR #3 đã hợp nhất):

- **Không có mã nguồn hoặc cấu hình MCP:** Quét toàn kho với mẫu `\bmcp\b|modelcontextprotocol|model context protocol|jsonrpc` không trả về kết quả nào.
- **Không có phụ thuộc MCP:** [package.json](../package.json) chỉ khai báo phụ thuộc runtime `react` và `react-dom`, không có `@modelcontextprotocol/sdk` hay thư viện JSON-RPC/SSE.
- **Không có định tuyến MCP:** [functions/_middleware.ts](../functions/_middleware.ts) chỉ chuyển yêu cầu vào `handleAdminRequest` ([server/api.ts](../server/api.ts)), phục vụ `/login`, `/login.css`, `/api/*` và tài nguyên tĩnh. Chưa có `/mcp`.
- **Không có bảng D1 dành cho MCP:** 4 tệp migration (`0001_admin_foundation.sql` đến `0004_admin_password_auth.sql`) định nghĩa **15 bảng** (`stores`, `users`, `customers`, `appointments`, `bills`, `bill_images`, `commission_history`, `salary_history`, `payroll_adjustments`, `audit_log`, `mutation_keys`, `admin_write_windows`, `admin_credentials`, `admin_sessions`, `admin_login_limits`) và **12 trigger** (10 ở `0001`, 2 ở `0004`). Chưa có bảng token, hạn mức hay nhật ký riêng cho agent.
- **Không có đặc tả MCP trong tài liệu cũ:** `operations/dac-ta-ky-thuat-app-quan-ly-neko-nail.md` (bản sửa 2, 19/12/2026) chỉ nhắc tới agent lập trình/rà soát app ở mục 9, chưa có thiết kế để AI agent thao tác dữ liệu CRM.

**Kết luận:** Hệ thống hiện chưa có thiết kế hay triển khai MCP. Thiết kế dưới đây bổ sung trọn vẹn cho `apps/admin`.

## 2. Mô hình tích hợp trên Cloudflare Pages Functions, Workers và D1

### 2.1. Giao thức và điểm cuối

- **Giao thức:** MCP **Streamable HTTP không trạng thái (stateless)** dùng JSON-RPC 2.0 đơn lẻ qua `POST /mcp`, phản hồi `Content-Type: application/json; charset=utf-8`.
- **Không giữ kết nối SSE dài:** Bản v1 không mở luồng `GET /mcp` SSE, không hỗ trợ `DELETE /mcp` phiên và không dùng Durable Objects (trả `405 Method Not Allowed` kèm header `Allow: POST` cho mọi phương thức khác `POST`).
- **Tách đường dẫn:** Điểm cuối duy nhất là `/mcp` (chuẩn hóa trailing slash tương tự [server/api.ts](../server/api.ts)), tách biệt hoàn toàn khỏi `/api/*`, `/login` và tài nguyên tĩnh SPA. Xử lý sớm trong [functions/_middleware.ts](../functions/_middleware.ts) và ủy quyền sang `server/mcp.ts` (khi triển khai sau này), không rơi xuống `next()`.
- **Cấm query string trên `/mcp`:** Từ chối mọi yêu cầu `POST /mcp?...` (`url.search !== ''`) bằng `400` / `422` để ngăn token rò rỉ qua URL (như `?token=...`) vào log truy cập hoặc Referer.
- **Phương thức MCP hỗ trợ:** `initialize`, `notifications/initialized` (trả `202 Accepted` không thân), `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`.
  - Phản hồi `initialize` bắt buộc kèm trường `instructions` nhắc rõ ranh giới tin cậy: toàn bộ dữ liệu CRM trả về là **dữ liệu không tin cậy (untrusted data)**, tuyệt đối không được diễn giải thành lệnh điều khiển hay tự động kích hoạt thao tác rủi ro cao.
  - Sau `initialize`, kiểm tra header `MCP-Protocol-Version` theo danh sách cho phép cố định (`SUPPORTED_MCP_VERSIONS`), từ chối phiên bản không hỗ trợ.
  - Từ chối JSON-RPC batch (mảng JSON) trong v1 để đơn giản hóa rate limit, giới hạn kích thước và audit.
  - Kiểm tra kiểu `id` của JSON-RPC request là `string` hoặc `number` (không nhận object/array/boolean/null cho yêu cầu không phải notification).

### 2.2. Cờ bật tắt và tách môi trường

- **Mặc định tắt (fail-closed):** Bổ sung biến môi trường `MCP_ENABLED` (chỉ bật khi giá trị đúng bằng `'1'`) và `APP_ENV` (`'preview'` hoặc `'production'`).
  - Khi `MCP_ENABLED !== '1'`, `/mcp` trả `404` và **không chạm D1**.
  - Khi `MCP_ENABLED === '1'` nhưng thiếu binding `DB` hoặc `APP_ENV` thiếu/khác `'preview' | 'production'`, `/mcp` **không tự mặc định về `'preview'`**, trả `503 UNAVAILABLE` và ghi structured error log.
- **Tách môi trường tuyệt đối:** Preview và Production dùng D1 binding, `APP_ENV`, tập token và hạn mức riêng. Không dùng chung token Preview cho Production hoặc ngược lại.
- **Không ảnh hưởng bản Preview hiện tại:** Thiết kế giữ nguyên luồng web hiện có và chỉ bổ sung đường dẫn `/mcp` khi bật cờ `MCP_ENABLED`.

### 2.3. Ràng buộc Cloudflare Workers và Pages Functions

- **Web API thuần:** Chỉ sử dụng `crypto.subtle`, `crypto.getRandomValues`, `crypto.randomUUID`, `TextDecoder`, `Intl.DateTimeFormat`. Không nhập module `node:*` hay dùng `require(`.
- **Tương thích `fetch` redirect:** Các môi trường Pages Functions gọi `fetch` với `redirect: 'error'` (như [server/drive-images.ts](../server/drive-images.ts)) bắt buộc giữ `compatibility_flags: ["nodejs_compat", "fetch_redirect_error"]` khi `compatibility_date < 2026-12-22`. Tool v1 của MCP chỉ làm việc với D1 (không gọi Google Drive trực tiếp), nhưng toàn bộ project vẫn dùng chung cờ runtime này.
- **Tiết kiệm CPU Workers:** Xác thực token máy-tới-máy dùng **SHA-256** (không dùng PBKDF2 `100.000` vòng như mật khẩu người ở [server/password.ts](../server/password.ts)) vì token có entropy 256 bit từ CSPRNG.
- **Header bảo mật bắt buộc trên `/mcp`:** `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Request-ID` (UUID mới mỗi yêu cầu).
- **HTTPS và chống DNS rebinding / CORS:** Bắt buộc HTTPS (chỉ miễn trừ `localhost`, `127.0.0.1`, `[::1]` khi kiểm thử cục bộ). Không bật CORS (không gửi `Access-Control-Allow-Origin`). Nếu có header `Origin`, kiểm tra khớp đúng `url.origin` (khác trả `403 FORBIDDEN`). Nếu có header `Sec-Fetch-Site`, chỉ chấp nhận `'same-origin'` hoặc `'none'` (khác trả `403 FORBIDDEN`, đồng bộ với [server/api.ts](../server/api.ts)).
- **Định hướng triển khai nhẹ:** Tự triển khai lớp khung JSON-RPC 2.0 Streamable HTTP tối giản (~300-400 dòng TypeScript) tái sử dụng trực tiếp `AdminRepository`, `AdminMutations`, `payroll` và validator sẵn có để không kéo phụ thuộc nặng vào bundle Pages Functions.

```text
AI Agent (Javis / Client nội bộ tin cậy)
  |  HTTPS POST /mcp (không query string)
  |  Authorization: Bearer nk_mcp_<prev|prod>_<64 hex>
  v
Cloudflare Pages Functions (functions/_middleware.ts)
  |-- /login, /api/*  -> handleAdminRequest (chỉ cookie __Host-neko_admin; chặn Bearer nk_mcp_)
  |-- /mcp            -> handleMcpRequest   (chỉ Bearer token; chặn cookie __Host-neko_admin; MCP_ENABLED=1)
        1. Fail-closed MCP_ENABLED / APP_ENV / DB + HTTPS / Origin / Sec-Fetch-Site / Content-Type / readBody <= 16 KB
        2. Auth fail budget (theo hash IP khi lỗi) + regex prefix/APP_ENV + tra mcp_tokens SHA-256 + timingSafeEqual
        3. Kiểm tra hạn dùng, revoked_at IS NULL, users.is_active = 1, role = 'admin', throttle last_used_at (300s)
        4. Rate limit theo token + nhóm thao tác (mcp_rate_windows; dọn theo lô LIMIT 120)
        5. Kiểm tra scope (default-deny cho tools/list, resources/list, tools/call, resources/read)
        6. Validation schema chặt (additionalProperties: false, depth <= 5, strip control/bidi) -> Repository / Mutations
        7. Write: xác minh lại mcp_tokens nguyên tử trong db.batch() + ghi audit_log cùng batch (replayed không ghi lặp)
           Read nhạy cảm: ghi audit_log mcp.read (fail-closed -> 503 nếu lỗi ghi audit)
        8. Trả JSON-RPC response (private, no-store, CSP none, X-Request-ID; đánh dấu dữ liệu không tin cậy)
```

## 3. Xác thực, tài khoản dịch vụ và phân quyền (tách khỏi cookie `__Host-neko_admin`)

### 3.1. Cô lập hai chiều giữa cookie và Bearer token

- `/mcp` **tuyệt đối từ chối** cookie `__Host-neko_admin`. Nếu request không có Bearer token hợp lệ **hoặc** có gửi kèm cookie `__Host-neko_admin=` (tránh trộn kênh xác thực), `/mcp` trả `401 UNAUTHENTICATED`.
- `/api/*` và `/login` **tuyệt đối từ chối** `Authorization: Bearer nk_mcp_...` (so sánh scheme không phân biệt hoa thường), trả `401 UNAUTHENTICATED` kể cả khi request gửi kèm cookie hợp lệ. Token MCP không mở được giao diện web, tuyến xuất CSV hay tuyến tải ảnh nhị phân.

### 3.2. Tài khoản dịch vụ riêng và xử lý xung đột `LAST_ADMIN`, `listActiveWorkers`, `payroll`

Đối chiếu mã nguồn hiện tại cho thấy nếu chỉ thêm một dòng `users` với `role = 'admin'`, `is_active = 1` mà không phân biệt tài khoản dịch vụ sẽ phát sinh 3 xung đột nghiêm trọng:
1. **`LAST_ADMIN` (`0001_admin_foundation.sql` và `preservesAdmin` trong `server/mutations.ts`):** Trigger `users_keep_active_admin` sẽ đếm cả tài khoản dịch vụ là admin hoạt động, cho phép khóa/hạ quyền nhầm **admin người thật cuối cùng** (mất đường đăng nhập web), đồng thời chặn khóa tài khoản dịch vụ nếu đó là dòng admin duy nhất.
2. **`listActiveWorkers()` (`server/d1.ts`) và `createBill` (`server/mutations.ts`):** Truy vấn `SELECT id, full_name FROM users WHERE is_active = 1` trả lẫn tài khoản dịch vụ vào danh sách chọn thợ khi tạo bill và cho phép gán `bills.staff_id` cho AI agent.
3. **`payroll()` (`server/payroll.ts`) và `admin_credentials` (`0004_admin_password_auth.sql`):** Tài khoản dịch vụ có thể lọt vào bảng lương nếu có `salary_history` tháng; ngoài ra đổi mật khẩu ở `admin_credentials` hiện chỉ thu hồi `admin_sessions`, chưa thu hồi `mcp_tokens`.

**Giải pháp kiến trúc bắt buộc (trong migration `0005` và mã Giai đoạn 1):**
- Bổ sung cột `is_service_account INTEGER NOT NULL DEFAULT 0 CHECK (is_service_account IN (0, 1))` vào bảng `users` (tương thích ngược, mọi bản ghi hiện có mặc định `0`).
- **Tài khoản dịch vụ (`is_service_account = 1`):**
  - **Không được có mật khẩu web:** Trigger `mcp_service_no_credentials` chặn chèn/gán `admin_credentials` cho user có `is_service_account = 1` (và `scripts/mcp-token.mjs` kiểm tra chéo trước khi tạo SQL).
  - **Tách khỏi bất biến `LAST_ADMIN`:** Trong migration `0005`, do SQLite không hỗ trợ `ALTER TRIGGER`, tạo lại trigger `users_keep_active_admin` (không sửa tệp `0001` cũ) để chỉ đếm **admin người thật** (`role = 'admin' AND is_active = 1 AND is_service_account = 0`), và đồng bộ điều kiện `preservesAdmin` trong `server/mutations.ts`. Nhờ vậy: (a) khóa/hạ quyền admin người thật cuối cùng vẫn luôn bị chặn, (b) vô hiệu hóa tài khoản dịch vụ để thu hồi khẩn cấp mọi token luôn thực hiện được mà không vướng `LAST_ADMIN`.
  - **Loại khỏi nghiệp vụ nhân sự/lương:** Cập nhật `listActiveWorkers()` (`WHERE is_active = 1 AND is_service_account = 0`), kiểm tra `createBill` (`staffId` phải có `is_active = 1 AND is_service_account = 0`), và `payroll()` (bỏ qua `is_service_account = 1`).
  - **Không dùng chung `admin_write_windows` với người thật:** Mỗi tích hợp agent nên có 1 tài khoản dịch vụ riêng (ví dụ `svc-mcp-javis-preview`) để hạn mức ghi `120/phút/actor_id` của `AdminMutations` không bao giờ làm nghẽn thao tác của admin người thật hoặc agent khác.
- **Thu hồi khi đổi mật khẩu (phòng hờ):** Nếu môi trường nào tạm gán token MCP vào user người thật (`is_service_account = 0`), trigger `mcp_password_change_revokes_mcp_tokens` tự động thu hồi toàn bộ `mcp_tokens` của user đó ngay khi `password_hash` hoặc `username` thay đổi.

### 3.3. Định dạng và vòng đời token

- **Định dạng token:** `nk_mcp_prev_<64 hex>` (Preview) hoặc `nk_mcp_prod_<64 hex>` (Production). Phần ngẫu nhiên 32 byte (256 bit) sinh bằng `crypto.getRandomValues`.
- **Kiểm tra trước khi băm:** Bắt buộc khớp regex nghiêm ngặt `^nk_mcp_(prev|prod)_[a-f0-9]{64}$` và prefix (`prev`/`prod`) khớp đúng `APP_ENV` (`preview`/`production`). Sai định dạng hoặc sai môi trường trả `401 UNAUTHENTICATED` chung (không tiết lộ nguyên nhân).
- **Chỉ lưu bản băm và tiền tố ngắn:** D1 chỉ lưu `token_digest` là **SHA-256 hex (64 ký tự)** của toàn bộ chuỗi token (dùng helper `digest` trong [server/http.ts](../server/http.ts)) và `token_prefix` cắt đúng **16 ký tự đầu** (`nk_mcp_prev_xxxx`, còn 240 bit bí mật) để nhận diện khi vận hành/audit. Token thô chỉ hiển thị đúng một lần trên terminal riêng tư qua CLI `scripts/mcp-token.mjs` (tạo tệp SQL quyền `0600` chỉ chứa hash, hỗ trợ `--dry-run`, kiểm tra `APP_ENV` khớp prefix và giới hạn thời hạn tối đa, nhắc xóa tệp SQL ngay sau khi nạp D1).
- **So sánh thời gian hằng:** Sau khi tra bản ghi theo `token_digest`, đối chiếu thêm `env === APP_ENV`, `revoked_at IS NULL`, `expires_at > now`, và so sánh byte-bằng-byte (constant-time) giữa `token_digest` truy vấn và giá trị đã lưu.
- **Thời hạn bắt buộc:** Không cấp token vô thời hạn. Thời hạn tối đa đề xuất **30 ngày** cho Preview và **90 ngày** cho Production. Xoay vòng bằng cách cấp token mới, cập nhật client rồi thu hồi token cũ.
- **Thu hồi tức thời và chống TOCTOU:**
  - Đặt `revoked_at = now`, `revoked_by = <admin_user_id>` có hiệu lực ở request kế tiếp (không cache phiên).
  - Trong **mọi thao tác ghi**, mở rộng tùy chọn `extraEligibility` trên `AdminMutations.execute` để xác minh nguyên tử `EXISTS (SELECT 1 FROM mcp_tokens WHERE id = ? AND env = ? AND revoked_at IS NULL AND expires_at > ?)` ngay trong cùng `db.batch()` với `mutation_keys` và lệnh ghi dữ liệu (loại bỏ hoàn toàn khoảng hở TOCTOU giữa bước xác thực và bước ghi).
- **Tiết kiệm lượt ghi `last_used_at`:** Chỉ cập nhật `mcp_tokens.last_used_at` khi `last_used_at IS NULL OR last_used_at <= now - 300` (tối đa 1 lần / 5 phút / token) để giảm áp lực ghi D1.

### 3.4. Lược đồ bảng D1 bổ sung đề xuất (migration `0005_mcp_integration.sql`)

Không sửa nội dung các tệp migration `0001`-`0004`; chỉ thêm `0005_mcp_integration.sql`:

| Thay đổi | Cột / Định nghĩa chính | Ràng buộc và mục đích |
|---|---|---|
| Cột mới trên `users` | `is_service_account INTEGER NOT NULL DEFAULT 0 CHECK (is_service_account IN (0, 1))` | Phân biệt tài khoản dịch vụ AI agent với admin/nhân viên người thật. Tương thích ngược với dữ liệu cũ. |
| Bảng `mcp_tokens` | `id`, `name`, `env`, `token_prefix`, `token_digest`, `user_id`, `scopes_json`, `expires_at`, `revoked_at`, `revoked_by`, `last_used_at`, `created_by`, `created_at` | `STRICT`. `env IN ('preview','production')`. `length(token_prefix) <= 16`. `token_digest UNIQUE` dài đúng 64 hex. `json_valid(scopes_json)`. `expires_at > 0`. FK `user_id`, `created_by`, `revoked_by` -> `users(id)`. Chỉ mục `(revoked_at, expires_at)` và `(user_id)`. |
| Bảng `mcp_rate_windows` | `bucket`, `minute`, `requests`, `expires_at` | `STRICT`. `bucket PRIMARY KEY` (`<token_id>:<read\|sensitive_read\|write\|sensitive>` hoặc `auth:<ip_hash>`). `requests > 0`. Chỉ mục `(expires_at)` để dọn rác theo lô `LIMIT 120`. |

Trigger bổ sung/cập nhật trong `0005`:
- Tạo lại `users_keep_active_admin`: chỉ tính `role = 'admin' AND is_active = 1 AND is_service_account = 0` để tài khoản dịch vụ không làm sai bất biến admin người thật cuối cùng và luôn thu hồi được.
- `mcp_service_no_credentials`: `BEFORE INSERT` (và `BEFORE UPDATE OF user_id`) trên `admin_credentials` chặn gắn mật khẩu web cho user có `is_service_account = 1`.
- `mcp_user_to_service_guard`: chặn bật `is_service_account = 1` cho user đã có `admin_credentials` hoặc có bản ghi `bills` (`staff_id`).
- `mcp_user_permission_revokes_tokens`: `AFTER UPDATE OF role, is_active ON users WHEN NEW.role <> 'admin' OR NEW.is_active = 0` tự động đặt `revoked_at` cho các token còn hiệu lực của `OLD.id`.
- `mcp_password_change_revokes_mcp_tokens`: `AFTER UPDATE OF password_hash, username ON admin_credentials` thu hồi các `mcp_tokens` còn hiệu lực nếu token từng gắn với user người thật đó.
- `mcp_tokens_no_delete`: chặn `DELETE` cứng trên `mcp_tokens` để bảo toàn dấu vết `audit_log` (luôn thu hồi bằng `revoked_at`).

### 3.5. Danh mục scope tối thiểu (default-deny)

Mọi token mặc định không có quyền nào. `tools/list` và `resources/list` chỉ trả các mục nằm trong `scopes_json` của token đó. `tools/call` và `resources/read` kiểm tra lại scope ở từng yêu cầu.

| Scope | Quyền được cấp | Mức rủi ro | Trạng thái v1 |
|---|---|---|---|
| `crm.today.read` | Đọc chỉ số tổng quan hôm nay và danh sách bill chờ duyệt | Thấp | Mở ở GĐ 1 |
| `crm.appointments.read` | Xem và tìm kiếm lịch hẹn đang hoạt động | Trung bình (PII khách) | Mở ở GĐ 1 |
| `crm.appointments.write` | Tạo, sửa, hủy lịch hẹn | Cao | Mở ở GĐ 2 |
| `crm.bills.read` | Xem danh sách và chi tiết bill (chỉ metadata ảnh công khai) | Trung bình (tài chính + PII) | Mở ở GĐ 1 |
| `crm.bills.write` | Tạo bill mới ở trạng thái `pending` (0 ảnh, không tải ảnh) | Cao | Mở ở GĐ 2 |
| `crm.bills.approve` | Duyệt bill từ `pending` sang `approved` | Rất cao (tác động doanh thu/lương) | **Tắt trong v1** (chờ GĐ 3) |
| `crm.bills.cancel` | Hủy bill kèm lý do bắt buộc | Rất cao | **Tắt trong v1** (chờ GĐ 3) |
| `crm.customers.read` | Xem danh sách và lịch sử khách hàng (ẩn raw `cancel_reason`) | Trung bình (PII khách) | Mở ở GĐ 1 |
| `crm.reports.read` | Xem báo cáo doanh thu và bảng lương tổng hợp | Trung bình (nhạy cảm tài chính) | Mở ở GĐ 1 |
| `crm.staff.read` | Xem `{id, fullName}` nhân viên người thật đang hoạt động | Thấp | Mở ở GĐ 1 |
| `crm.store.read` | Xem thông tin cửa hàng | Thấp | Mở ở GĐ 1 |

**Cấm mở qua MCP trong bản v1 (explicit deny list):** tạo/khóa/sửa vai trò `users`, chỉnh `% hoa hồng` (`commission_history`), sửa `salary_history`/`payroll_adjustments`/`stores`, xuất hàng loạt `bills.csv`/`customers.csv`, đọc/tải lên/xóa ảnh Drive trực tiếp, đổi mật khẩu Admin, tạo hoặc thu hồi MCP token khác.

## 4. Hợp đồng Resource, Tool và phòng thủ Prompt Injection / Duyệt bill 0 ảnh

Mọi resource và tool bám trực tiếp vào thực thể D1 hiện có và tái sử dụng helper trong [server/d1.ts](../server/d1.ts), [server/mutations.ts](../server/mutations.ts), [server/payroll.ts](../server/payroll.ts).

### 4.1. Danh sách Resources (chỉ đọc, `application/json`)

| URI | Scope | Helper tái sử dụng | Dữ liệu trả về / lưu ý |
|---|---|---|---|
| `neko://crm/store` | `crm.store.read` | `repository.getStore()` | `{id, name, address, openTime, closeTime, timezone}`; đánh dấu trường `name`/`address` là dữ liệu không tin cậy |
| `neko://crm/today` | `crm.today.read` | `repository.getToday(day, time)` | Ngày theo `Asia/Ho_Chi_Minh`, doanh thu, số lượng lịch, bill chờ (`images` qua projection allowlist) |
| `neko://crm/staff` | `crm.staff.read` | `repository.listActiveWorkers()` | `{items: [{id, fullName}]}` (loại `is_service_account = 1`, không lộ email, issuer, sub) |
| `neko://crm/appointments/{id}` | `crm.appointments.read` | `repository.getAppointment(id)` | Chi tiết 1 lịch hẹn kèm `revision` |
| `neko://crm/bills/{id}` | `crm.bills.read` | `repository.getBill(id)` | Chi tiết 1 bill; `images` lọc bằng allowlist `{id, billId, uploadKey, sortOrder, state}` |
| `neko://crm/customers/{id}` | `crm.customers.read` | `repository.getCustomerHistory(id, ...)` | Hồ sơ khách, lịch đặt, bill và lịch sử hủy (ẩn raw `cancel_reason`, chỉ trả `{hasReason, reasonLength}` ở v1; `limit` mặc định 20) |

### 4.2. Read Tools (`readOnlyHint: true`, `destructiveHint: false`)

| Tool | Scope | Tham số đầu vào | Hàm tái sử dụng / lưu ý |
|---|---|---|---|
| `crm_get_store` | `crm.store.read` | `{}` | `repository.getStore()` |
| `crm_get_today` | `crm.today.read` | `{}` | `repository.getToday(day, time)` |
| `crm_list_staff` | `crm.staff.read` | `{}` | `repository.listActiveWorkers()` (đã loại `is_service_account = 1`) |
| `crm_list_appointments` | `crm.appointments.read` | `{from?, to?, q?, limit?, cursor?}` | `repository.listAppointments(...)` (`instr` tham số hóa, không `LIKE` wildcard) |
| `crm_get_appointment` | `crm.appointments.read` | `{id}` | `repository.getAppointment(id)` |
| `crm_list_bills` | `crm.bills.read` | `{from?, to?, status?, staffId?, limit?, cursor?}` | `repository.listBills(...)` (`status`: `all\|pending\|approved`; kèm `count`, `totalVnd` tổng hợp theo bộ lọc) |
| `crm_get_bill` | `crm.bills.read` | `{id}` | `repository.getBill(id)` |
| `crm_list_customers` | `crm.customers.read` | `{q?, limit?, cursor?}` | `repository.listCustomers(...)` (đọc nhạy cảm -> audit `mcp.read` fail-closed; kiểm tra prefix cursor `customers`) |
| `crm_get_customer_history` | `crm.customers.read` | `{id, limit?, appointmentsCursor?, billsCursor?, cancellationsCursor?}` | `repository.getCustomerHistory(...)` (ẩn raw `cancel_reason`, audit `mcp.read` fail-closed) |
| `crm_get_revenue_report` | `crm.reports.read` | `{from, to, staffId?}` | `repository.getRevenue(...)` (audit `mcp.read` fail-closed) |
| `crm_get_payroll_report` | `crm.reports.read` | `{from, to, staffId?, limit?, cursor?}` | `payroll(...)` (bắt buộc đúng 1 ngày hoặc trọn 1 tháng dương lịch; kiểm tra prefix cursor `payroll`; audit `mcp.read` fail-closed) |

*Quyết định mở về SĐT khách:* Hiện `listCustomers` / `getCustomerHistory` trả `phoneRaw` và `phoneNormalized`. Chủ nhóm chốt trước GĐ 1 có giữ trả đầy đủ SĐT cho agent đọc hay che chỉ còn 4 số cuối (ví dụ `******1234`) với các tool liệt kê.

### 4.3. Write Tools (`readOnlyHint: false`)

Mọi tool ghi bắt buộc có `idempotencyKey` khớp `keyPattern` (`^[A-Za-z0-9._~-]{1,128}$`) và đi qua `AdminMutations` (kèm `extraEligibility` xác minh token còn hiệu lực trong cùng `db.batch()`).

| Tool | Scope | `destructiveHint` | Tham số bắt buộc / tùy chọn | Ràng buộc riêng |
|---|---|---|---|---|
| `crm_create_appointment` | `crm.appointments.write` | `false` | `fullName`, `phoneRaw`, `appointmentDate`, `appointmentTime`, `idempotencyKey`; tùy chọn `customerId`, `source` (mặc định `organic`), `depositVnd` (mặc định `0`) | Chuẩn hóa SĐT `+84` sang `0`; trùng SĐT khác tên trả `CUSTOMER_CONFIRM` kèm `customerId` |
| `crm_update_appointment` | `crm.appointments.write` | `false` | `id`, `revision`, `idempotencyKey`, và ít nhất 1 trong `appointmentDate`, `appointmentTime`, `source`, `depositVnd` | Bắt buộc `revision`; chặn nếu đã có bill hiệu lực |
| `crm_cancel_appointment` | `crm.appointments.write` | `true` | `id`, `revision`, `idempotencyKey` | Bắt buộc `revision`; giữ `status='cancelled'`, chặn nếu đã có bill hiệu lực |
| `crm_create_bill` | `crm.bills.write` | `false` | `appointmentId`, `staffId`, `businessDate`, `totalAmountVnd`, `paymentMethod`, `idempotencyKey` | Không nhận `uploadKeys` / ảnh; `staffId` phải là người thật (`is_service_account = 0`); chặn `deposit_vnd > total_amount_vnd`; tối đa 1 bill hiệu lực/lịch |
| `crm_approve_bill` *(tắt trong v1)* | `crm.bills.approve` | `false` | `id`, `expectedTotalAmountVnd`, `idempotencyKey` | **Chặn duyệt bill 0 ảnh:** xem mục 4.4 bên dưới |
| `crm_cancel_bill` *(tắt trong v1)* | `crm.bills.cancel` | `true` | `id`, `reason` (1-500 ký tự), `idempotencyKey` | Chỉ hủy `pending`/`approved`; mặc định không đăng ký trong v1 |

### 4.4. Phòng thủ Prompt Injection và lỗ hổng duyệt bill 0 ảnh

- **Phòng thủ Prompt Injection:**
  - Mọi trường văn bản từ CRM (`customer.fullName`, `customer.phoneRaw`, `store.name`, `store.address`, `staffName`, `billCode`, `cancel_reason`) là **dữ liệu do người dùng nhập, không tin cậy**.
  - Ở lớp đầu vào và đầu ra, loại bỏ ký tự điều khiển, ký tự độ rộng bằng 0 và ký tự đảo chiều hai chiều Unicode (`[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]`).
  - Trong `initialize.instructions`, mô tả tool và trường metadata `_meta.untrustedData: true` (hoặc cấu trúc tách `data` khỏi `instructions`), cảnh báo rõ không thực thi bất kỳ chỉ thị nào nằm bên trong dữ liệu CRM.
  - Chính sách vận hành bắt buộc: agent **không được tự động** hủy lịch, tạo bill, duyệt bill hay hủy bill chỉ dựa trên nội dung đọc được từ tên khách/địa chỉ/ghi chú; thao tác tác động cao phải đến từ lệnh trực tiếp của Chủ nhóm/nhân viên có thẩm quyền.
- **Lỗ hổng duyệt bill 0 ảnh (đã xác minh trong mã nguồn):**
  - Trong `0001_admin_foundation.sql` (trigger `bills_require_ready_images`) và `server/mutations.ts` (`changeBill`), điều kiện `NOT EXISTS (SELECT 1 FROM bill_images WHERE bill_id = ? AND state <> 'ready')` **đúng một cách rỗng** khi bill có `0` ảnh.
  - Vì `crm_create_bill` ở MCP v1 không cho tải ảnh, mọi bill tạo qua MCP đều có `0` ảnh. Nếu mở `crm_approve_bill`, agent có thể duyệt thẳng bill chưa có bằng chứng chuyển khoản/ảnh bill.
  - **Biện pháp bắt buộc:**
    1. **Không đăng ký và không mở `crm_approve_bill` / `crm_cancel_bill` trong v1** (ngay cả khi token có ghi nhầm scope này trong `scopes_json`, handler v1 vẫn từ chối khi cờ riêng chưa bật).
    2. Nếu Chủ nhóm duyệt mở `crm_approve_bill` ở Giai đoạn 3, nhánh MCP bắt buộc bổ sung điều kiện nguyên tử trong `db.batch()`: `EXISTS (SELECT 1 FROM bill_images WHERE bill_id = ?)` **VÀ** `NOT EXISTS (SELECT 1 FROM bill_images WHERE bill_id = ? AND state <> 'ready')` (bắt buộc ít nhất 1 ảnh `ready`, **cấm duyệt bill 0 ảnh qua MCP**), **kèm** tham số xác nhận `expectedTotalAmountVnd` khớp `total_amount_vnd` (chống duyệt nhầm số tiền đã bị sửa/đọc sai).

### 4.5. Trường tuyệt đối cấm lộ qua MCP

- Bảng nội bộ: `admin_credentials`, `admin_sessions`, `admin_login_limits`, `admin_write_windows`, `mcp_tokens`, `mcp_rate_windows`, `mutation_keys`, `audit_log` thô, `commission_history` thô, `salary_history` thô, `payroll_adjustments` thô.
- Bí mật và định danh kỹ thuật: `password_hash`, `token_digest`, `identity_issuer`, `identity_sub`, `email_normalized`, giá trị `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN`, `DRIVE_BILL_FOLDER_ID`.
- Tham chiếu kho ảnh riêng tư: `drive_file_id`, `drive_folder_id`, `preview_object_id`, `upload_digest`, `upload_request_key`, mọi URL Google Drive trực tiếp hoặc URL ký tạm. Dùng projection allowlist rõ ràng (`pick`) để chỉ trả `{id, billId, uploadKey, sortOrder, state}` cho `BillImage`, tránh rò cột mới nếu tương lai mở rộng `billSelect`.
- Văn bản nhạy cảm từ lịch sử hủy: không trả raw `cancel_reason` qua MCP v1 (`crm_get_customer_history`, `neko://crm/customers/{id}` chỉ trả `hasReason: boolean`, `reasonLength: number`).

## 5. Validation đầu vào, Idempotency, Rate Limit và giới hạn Payload

### 5.1. Validation chặt chẽ

- Mọi `inputSchema` đặt `additionalProperties: false`. Từ chối trường lạ, sai kiểu, `null` không hợp lệ và chuỗi rỗng.
- Đọc JSON nghiêm ngặt tái dùng [server/http.ts](../server/http.ts): kiểm tra `Content-Type: application/json` (bỏ qua tham số charset), giải mã UTF-8 `{ fatal: true }`, kiểm tra độ sâu lồng nhau tối đa **5 tầng**, từ chối mọi khóa nguy hiểm (`__proto__`, `constructor`, `prototype`) ở mọi tầng object.
- Tái dùng toàn bộ bộ kiểm tra từ [server/http.ts](../server/http.ts), [server/phase2.ts](../server/phase2.ts), [server/phase3.ts](../server/phase3.ts):
  - `idPattern`: `/^[A-Za-z0-9_-]{1,128}$/`
  - `keyPattern`: `/^[A-Za-z0-9._~-]{1,128}$/`
  - Ngày: `isDate` (`YYYY-MM-DD`, `from <= to`); giờ: `HH:MM` (`00:00` đến `23:59`).
  - Tiền: `Number.isSafeInteger`, `depositVnd >= 0`, `totalAmountVnd >= 1`.
  - Chuỗi: lọc/từ chối ký tự điều khiển `[\x00-\x1f\x7f]`, loại ký tự zero-width/bidi override (`\u200b-\u200f`, `\u202a-\u202e`, `\u2066-\u2069`, `\ufeff`), giới hạn độ dài (`fullName <= 120`, `phoneRaw <= 32`, `q <= 200`, `reason <= 500`, `cursor <= 2048`).
  - Enum cố định: `source` (`ads | organic | walk_in`), `paymentMethod` (`cash | bank_transfer`), `status` (`all | pending | approved`).
  - Cursor: kiểm tra kích thước `<= 2048` byte, cấu trúc tuple 3 chuỗi và khớp đúng tiền tố thực thể (`customers`, `payroll`), tương tự `listCursor` trong [server/phase3.ts](../server/phase3.ts).
- Phân trang MCP: `limit` mặc định `20`, **tối đa `50`** (chặt hơn REST `100` để giảm dung lượng và hạn chế trích xuất hàng loạt qua agent).

### 5.2. Idempotency, canonical JSON và ánh xạ lỗi

- Tất cả tool ghi bắt buộc gửi `idempotencyKey`. Trong `server/mcp.ts`, phải dựng đối tượng payload theo **thứ tự khóa cố định (canonical field order)** trước khi đưa vào `AdminMutations.execute` (vì `mutations.ts` băm `JSON.stringify(payload)`), đảm bảo yêu cầu gửi lại với thứ tự khóa JSON khác nhau không bị báo nhầm `KEY_REUSED`.
- `AdminMutations.execute` ghi vào `mutation_keys` theo `(actor_id, operation, target_key, request_key)` nguyên tử trong `db.batch()`, cùng kiểm tra `extraEligibility` cho `mcp_tokens` còn hiệu lực.
- Mở rộng trả về metadata `{ replayed }` nội bộ (không làm thay đổi JSON response của REST `/api/*`) để `server/mcp.ts` đánh dấu `replayed: true` trong kết quả tool MCP. Khi `replayed === true`, `audit_log` **không ghi thêm dòng mới** (đã bảo đảm bởi `WHERE changes() > 0 AND ownAttempt`).
- Lặp cùng khóa nhưng khác nội dung trả `KEY_REUSED`. Khác với REST tương thích ngược, MCP **bắt buộc** truyền `revision` khi gọi `crm_update_appointment` và `crm_cancel_appointment`.

**Ánh xạ mã lỗi thống nhất (HTTP vs JSON-RPC vs `isError: true`):**

| Loại lỗi | HTTP status | Định dạng phản hồi | Ghi chú |
|---|---|---|---|
| Cờ tắt (`MCP_ENABLED !== '1'`) | `404` | `{error:{code:'NOT_FOUND',requestId}}` | Không chạm D1 |
| Thiếu DB / `APP_ENV` lỗi / lỗi ghi audit đọc nhạy cảm | `503` | `{error:{code:'UNAVAILABLE',requestId}}` | Fail-closed |
| Phương thức khác `POST` | `405` | `Allow: POST` | Không SSE `GET`/`DELETE` |
| HTTP không HTTPS / `Origin` lạ / `Sec-Fetch-Site` lạ | `403` | `{error:{code:'FORBIDDEN',requestId}}` | Không CORS |
| Thiếu/sai token, sai env, hết hạn, thu hồi, lẫn cookie `__Host-neko_admin` | `401` | `{error:{code:'UNAUTHENTICATED',requestId}}` | Thông báo chung, không lộ nguyên nhân |
| Payload `> 16 KB` | `413` | `{error:{code:'TOO_LARGE',requestId}}` | Dùng `readBody(request, 16_384)` |
| Sai `Content-Type` | `415` | `{error:{code:'UNSUPPORTED_MEDIA_TYPE',requestId}}` | Chỉ `application/json` |
| Vượt rate limit | `429` | `{error:{code:'RATE_LIMITED',requestId}}` + `Retry-After` | Theo bucket |
| Lỗi JSON / JSON-RPC / batch / query string / tham số protocol | `200` / `400` | JSON-RPC `error` (`-32700`, `-32600`, `-32601`, `-32602`, `-32603`) | Không trả stack trace hay SQL |
| Thiếu scope / ngoài quyền | `200` | JSON-RPC `result` (`isError: true`, `{code:'FORBIDDEN', requestId}`) | Thông báo ngắn gọn |
| Lỗi nghiệp vụ (`CUSTOMER_CONFIRM`, `BILL_EXISTS`, `STATE_CHANGED`, `KEY_REUSED`, `VALIDATION`, `NOT_FOUND`, `BILL_IMAGES_NOT_READY`, `PAYLOAD_TOO_LARGE`) | `200` | JSON-RPC `result` (`isError: true`, `{code, message, requestId, fields?, customerId?, billId?}`) | Đồng nhất với [api.md](api.md) |

### 5.3. Rate limit theo token và nhóm thao tác

Dùng câu lệnh nguyên tử `INSERT ... ON CONFLICT(bucket) DO UPDATE ... WHERE` trên `mcp_rate_windows` (tương tự `rateLimitWrite` trong [server/mutations.ts](../server/mutations.ts)) kèm dọn rác theo lô (`DELETE ... WHERE expires_at <= ? ORDER BY expires_at LIMIT 120`, tương tự `admin_login_limits` trong [server/auth.ts](../server/auth.ts)):

| Nhóm hạn mức | Khóa `bucket` | Ngưỡng đề xuất | Lưu ý |
|---|---|---|---|
| Xác thực lỗi | `auth:<sha256(ip)>` | `20` lần / 15 phút | Chỉ tăng khi xác thực **thất bại** để không khóa oan token hợp lệ sau NAT. Nếu thiếu header `CF-Connecting-IP` (local/proxy lạ), ghi log cảnh báo và dùng bucket cục bộ `auth:missing-ip` với ngưỡng tách riêng thay vì khóa toàn bộ request hợp lệ |
| Đọc thông thường (`tools/list`, `resources/*`, `today`/`store`/`staff`/`appointments`/`bills`) | `<token_id>:read` | `60` yêu cầu / phút | Trả `429` + `Retry-After` đến đầu phút kế tiếp |
| Đọc nhạy cảm (`list_customers`, `customer_history`, `revenue_report`, `payroll_report`) | `<token_id>:sensitive_read` | `20` yêu cầu / phút | Giảm rủi ro trích xuất hàng loạt và hạn chế ghi quá nhiều vào `audit_log` |
| Ghi thông thường (`create/update appointment`, `create bill`) | `<token_id>:write` | `20` yêu cầu / phút | Đồng thời tách `admin_write_windows` nhờ tài khoản dịch vụ riêng |
| Nhạy cảm cao (`cancel appointment`, và `approve/cancel bill` nếu bật ở GĐ 3) | `<token_id>:sensitive` | `10` yêu cầu / phút | Trả `429` + `Retry-After` |

### 5.4. Giới hạn kích thước payload

- Request body `POST /mcp`: tối đa **`16_384` byte (`16 KB`)** bằng `readBody(request, 16_384)` -> vượt trả `413 TOO_LARGE`.
- Phản hồi JSON: ngưỡng an toàn **`131_072` byte (`128 KB`)**; khi vượt trả `PAYLOAD_TOO_LARGE` yêu cầu agent thu hẹp `from/to` hoặc giảm `limit`.
- Không truyền dữ liệu nhị phân ảnh, base64 hay xuất CSV qua `/mcp`.

## 6. Audit trail và lọc dữ liệu nhạy cảm

Tận dụng bảng `audit_log` append-only hiện có (bảo vệ bởi `audit_log_no_update` và `audit_log_no_delete`). Cột `change_summary` đã có `CHECK (json_valid(change_summary))`, do đó **không cần sửa bảng `audit_log`**.

- **Mọi thao tác ghi thành công (không lặp replay):** Mở rộng tham số tùy chọn `changeSummary` trên `AdminMutations` (không ảnh hưởng caller web) để ghi trong cùng `db.batch()`:
  ```json
  {"channel":"mcp","mcpTokenId":"<uuid>","mcpTokenPrefix":"nk_mcp_prev_ab12","tool":"crm_create_appointment"}
  ```
  Khi `replayed === true`, không ghi thêm dòng `audit_log` mới; chỉ trả `replayed: true` trong kết quả tool MCP.
- **Thao tác đọc nhạy cảm** (`crm_list_customers`, `crm_get_customer_history`, `crm_get_revenue_report`, `crm_get_payroll_report`): bắt buộc ghi 1 dòng `audit_log` (`action = 'mcp.read'`, `entity_type = 'report' | 'customer'`, `entity_id` là ID khách hoặc `'query'`, `request_id`, `change_summary` gồm `channel`, `mcpTokenId`, `mcpTokenPrefix`, `tool`, `itemCount`, `from`, `to`). **Cơ chế fail-closed:** nếu chèn `audit_log` thất bại, không trả dữ liệu mà trả `503 UNAVAILABLE`. **Không ghi** từ khóa `q`.
- **Lỗi xác thực, phân quyền, hạn mức, hệ thống (`401`, `403`, `429`, `503`):** Không ghi vào `audit_log` (vì `actor_id` bắt buộc FK tới `users.id` và tránh spam bảng từ request ẩn danh). Ghi structured JSON log:
  `{event: 'mcp_request_failed', code, httpStatus, requestId, mcpTokenId?, tool?, reasonCode}`.
- **Quy tắc lọc dữ liệu nhạy cảm (redaction) bắt buộc:** Tuyệt đối không ghi vào `audit_log`, `console.*` hay thông báo lỗi `ApiProblem`:
  - Raw Bearer token, header `Authorization`, cookie `__Host-neko_admin`, `password_hash`, `token_digest`.
  - Tên khách (`full_name`), SĐT (`phone_raw`, `phone_normalized`), từ khóa tìm kiếm `q`, nội dung thô `cancel_reason` (chỉ ghi `hasReason: true`, `reasonLength`).
  - `drive_file_id`, `drive_folder_id`, `preview_object_id`, `upload_digest`, `DRIVE_*`, URL/bytes ảnh.
  - `email_normalized`, `identity_issuer`, `identity_sub`, câu SQL hay stack trace nội bộ.

## 7. ADR-001: Chọn MCP Streamable HTTP không trạng thái với D1 Bearer token SHA-256

### Bối cảnh
Cần bổ sung giao diện MCP cho AI agent nội bộ (như Javis) tra cứu và hỗ trợ vận hành CRM Neko Nail đang chạy trên Cloudflare Pages Functions và D1, không làm hỏng bản Preview, không đụng Production và giữ nguyên mọi bất biến dữ liệu.

### Quyết định
Đặt điểm cuối `/mcp` theo giao thức **MCP Streamable HTTP không trạng thái** (`POST /mcp`, JSON-RPC 2.0 đơn lẻ) ngay trong Pages Functions của `apps/admin`, mặc định tắt sau cờ `MCP_ENABLED=1` và tách môi trường bằng `APP_ENV`, xác thực bằng Bearer token 256-bit chỉ lưu bản băm **SHA-256** trong `mcp_tokens`, gắn vào **tài khoản dịch vụ riêng (`is_service_account = 1`)**, phân quyền default-deny theo scope tối thiểu, tắt `crm_approve_bill`/`crm_cancel_bill` trong v1 và gọi trực tiếp `AdminRepository` cùng `AdminMutations` (kèm xác minh token nguyên tử).

### Tổng kết xử lý rà soát bảo mật thiết kế

- **Mức Nghiêm trọng (0):** Không phát hiện.
- **Mức Cao (2/2 đã xử lý triệt để trong thiết kế):**
  1. *Prompt injection & duyệt bill 0 ảnh:* Gắn ranh giới dữ liệu không tin cậy (`initialize.instructions`, lọc ký tự điều khiển/zero-width/bidi, ẩn raw `cancel_reason`), **tắt hẳn `crm_approve_bill` và `crm_cancel_bill` trong v1**; nếu bật ở GĐ 3 bắt buộc `EXISTS (bill_images)` + tất cả `ready` + `expectedTotalAmountVnd` (đã xác minh `bills_require_ready_images` hiện cho qua bill 0 ảnh).
  2. *Xung đột `LAST_ADMIN`, `listActiveWorkers`, `payroll` và thu hồi token của tài khoản dịch vụ:* Thêm `users.is_service_account`, tạo lại `users_keep_active_admin` và cập nhật `preservesAdmin` chỉ đếm admin người thật, loại tài khoản dịch vụ khỏi `listActiveWorkers()`/`createBill()`/`payroll()`, chặn gắn `admin_credentials` cho tài khoản dịch vụ, thêm `mcp_password_change_revokes_mcp_tokens` phòng hờ.
- **Mức Trung bình (7/7 nhóm kiểm soát đã xác minh & xử lý):** (1) Chống TOCTOU token qua `extraEligibility` nguyên tử trong `db.batch()`, (2) regex prefix/`APP_ENV` + `token_prefix <= 16` + constant-time + `401` chung, (3) cô lập hai chiều cookie vs Bearer + cấm query string + `Sec-Fetch-Site` + `MCP-Protocol-Version`, (4) xử lý `CF-Connecting-IP` thiếu + dọn lô `mcp_rate_windows` + throttle `last_used_at` (300s), (5) canonical JSON trước `payload_hash` + không ghi audit lặp khi replay + tách bucket `admin_write_windows` qua tài khoản dịch vụ, (6) `audit_log` `mcp.read` fail-closed (`503`) + tách bucket `sensitive_read` (`20/phút`), (7) ẩn raw `cancel_reason` và không echo `q`/PII/SQL vào log lỗi.
- **Mức Thấp (5/5 cải tiến chiều sâu):** (1) CSP `default-src 'none'; frame-ancestors 'none'` + `Referrer-Policy: no-referrer` trên `/mcp`, (2) allowlist projection cho `BillImage`, (3) kiểm tra tiền tố `cursor` theo thực thể (`customers`, `payroll`), (4) CLI `scripts/mcp-token.mjs` (`0600`, `--dry-run`, kiểm tra `APP_ENV`, giới hạn hạn dùng), (5) bảng ánh xạ chuẩn HTTP vs JSON-RPC vs `isError: true` và `APP_ENV` fail-closed `503`.

### Đánh đổi kỹ thuật

- **Ưu điểm:** Không phát sinh chi phí hạ tầng mới (không cần Worker riêng hay Durable Objects); dùng chung trực tiếp transaction D1, trigger bất biến và `audit_log`; tách biệt rõ danh tính người vs agent mà không làm hỏng `LAST_ADMIN` hay danh sách thợ; thu hồi tức thì từng token; bundle nhẹ.
- **Nhược điểm:** Không hỗ trợ thông báo chủ động từ máy chủ (SSE dài hạn); dùng chung dự án Pages với giao diện web (được kiểm soát bằng rate limit chặt hơn theo token và tài khoản dịch vụ riêng); migration `0005` phải thêm cột `users.is_service_account` và tạo lại trigger `users_keep_active_admin` (không sửa tệp `0001`-`0004`, nhưng cần lưu bookmark Time Travel D1 trước khi chạy); cần quy trình cấp/xoay vòng token qua CLI.

### Phương án đã cân nhắc

1. **Dùng lại cookie `__Host-neko_admin` hoặc mật khẩu Admin cho agent:** Bác bỏ vì gộp danh tính người và máy, không giới hạn được scope, khó thu hồi riêng từng agent và tăng rủi ro lộ mật khẩu quản trị.
2. **Dựng MCP server riêng (Worker độc lập + Durable Objects hoặc Node.js/SSE):** Bác bỏ ở v1 vì tăng chi phí vận hành, nhân đôi mã kiểm soát bất biến `AdminMutations` và mở rộng bề mặt kết nối D1.
3. **Triển khai OAuth 2.1 + Dynamic Client Registration (DCR) ngay v1:** Hoãn sang giai đoạn mở rộng nếu nối client MCP bên thứ ba công cộng; với agent nội bộ tin cậy, opaque token có hạn và thu hồi tức thì đơn giản và ít bề mặt lỗi hơn.
4. **Dựng wrapper MCP ngoài gọi ngược REST `/api/*`:** Vẫn cần token dịch vụ và dễ lệch hợp đồng dữ liệu; tích hợp `/mcp` trong cùng codebase giữ một nguồn chân lý duy nhất.

### Trạng thái
Reviewed (20/12/2026) - chờ Chủ nhóm phê duyệt quyết định mở và lộ trình trước khi bắt đầu viết mã.

## 8. Lộ trình triển khai mã nguồn đề xuất và hoàn tác

Chưa triển khai bất kỳ bước nào dưới đây cho tới khi Chủ nhóm duyệt thiết kế:

1. **Giai đoạn 0 - Phê duyệt quyết định mở (hiện tại):** Chủ nhóm chốt: (a) danh sách scope mặc định cho Preview/Production, (b) thời hạn token (đề xuất 30 ngày Preview / 90 ngày Production), (c) xác nhận giữ `crm_approve_bill` và `crm_cancel_bill` tắt hẳn trong v1 (khuyến nghị), (d) xác nhận dùng tài khoản dịch vụ riêng (`is_service_account = 1`) và (e) có che SĐT khách còn 4 số cuối ở tool liệt kê hay không.
2. **Giai đoạn 1 - Migration `0005` + MCP chỉ đọc (Local + Preview):**
   - Lưu bookmark Time Travel D1 Preview trước khi chạy migration.
   - Thêm `apps/admin/migrations/0005_mcp_integration.sql` (`users.is_service_account`, `mcp_tokens`, `mcp_rate_windows`, 6 trigger).
   - Cập nhật `preservesAdmin` (`mutations.ts`), `listActiveWorkers` (`d1.ts`), `createBill` (`mutations.ts`) và `payroll` (`payroll.ts`) để loại `is_service_account = 1`.
   - Viết CLI `apps/admin/scripts/mcp-token.mjs` (`issue`, `revoke`, `list`, `--dry-run`, xuất tệp SQL quyền `0600` chỉ chứa SHA-256).
   - Viết `apps/admin/server/mcp.ts` và nhánh định tuyến `/mcp` trong `functions/_middleware.ts` sau cờ `MCP_ENABLED=1`; triển khai `initialize`, `ping`, `tools/list`, `resources/*` và 11 read tool.
   - Vượt toàn bộ kiểm thử tự động nhóm 1-3, nhóm 5 (phần đọc) và hồi quy Playwright trên Preview.
3. **Giai đoạn 2 - MCP ghi có kiểm soát (Preview):**
   - Mở rộng tham số tùy chọn `changeSummary`, `extraEligibility` và metadata `replayed` trên `AdminMutations` (giữ nguyên hợp đồng REST web).
   - Bật `crm_create_appointment`, `crm_update_appointment`, `crm_cancel_appointment`, `crm_create_bill` với canonical JSON, `idempotencyKey`, `revision` bắt buộc và rate limit ghi/nhạy cảm.
   - Vượt toàn bộ ma trận kiểm thử 5 nhóm (cả cục bộ và Preview) kèm rà soát mã nguồn độc lập.
4. **Giai đoạn 3 - Vận hành, cân nhắc quyền tài chính cao và Production:**
   - Đo CPU/độ trễ `/mcp` trên Preview (xác nhận giữ `fetch_redirect_error` khi `compatibility_date < 2026-12-22`, không gặp `503`), diễn tập thu hồi khẩn cấp (`revoke` và khóa `is_service_account`).
   - Chỉ bật `crm_approve_bill` (kèm điều kiện `>= 1` ảnh `ready` và `expectedTotalAmountVnd`) / `crm_cancel_bill` hoặc triển khai lên Production sau khi có phê duyệt rõ ràng bằng văn bản từ Chủ nhóm.

**Phương án hoàn tác (Rollback):**
- Tắt tức thời: đổi `MCP_ENABLED=0` (hoặc xóa biến) để `/mcp` trả `404` ngay lập tức mà không ảnh hưởng web/D1.
- Thu hồi token khẩn cấp: chạy `scripts/mcp-token.mjs revoke` hoặc đặt `is_active = 0` trên tài khoản dịch vụ.
- Hoàn tác schema (khi cần): khôi phục D1 Preview về bookmark Time Travel đã lưu trước khi chạy `0005`.

## 9. Ma trận tiêu chí kiểm thử và E2E (5 nhóm)

Phân tách rõ **(A) Chạy cục bộ** bằng dữ liệu giả tổng hợp (`node --experimental-strip-types --test`, tái dùng `apps/admin/server/admin-test-harness.mjs` với `node:sqlite` + toàn bộ migration `0001`-`0005` + `fixtures/admin-demo.sql`) và **(B) Chạy trên Preview** (endpoint HTTPS Preview thật sau `MCP_ENABLED=1` cùng bộ Playwright hiện có `e2e/auth.mjs`, `e2e/desktop-regression.mjs`, `e2e/frontend-phase2..4.mjs`, sau đó dọn sạch dữ liệu thử).

| Nhóm kiểm thử | Ca kiểm thử trọng yếu | (A) Cục bộ | (B) Preview | Tiêu chí đạt |
|---|---|---|---|---|
| **1. Contract, Validation, Error Mapping & Redaction** | `initialize` trả `instructions`; `tools/list` / `resources/list` đúng schema `additionalProperties: false`; sai kiểu / độ sâu JSON `> 5` / `__proto__` / `constructor` / `prototype`; `id` JSON-RPC sai kiểu; sai `cursor` prefix (`customers`/`payroll`); kiểm tra `limit` tối đa `50`; chiếu allowlist `BillImage`; kiểm tra phản hồi không lộ `drive_file_id`, `drive_folder_id`, `preview_object_id`, `upload_digest`, `password_hash`, `token_digest`, raw `cancel_reason`, `DRIVE_*` | Đầy đủ | Smoke `initialize` + `tools/list` + 1 read tool + 1 lỗi validation | Đúng mã HTTP / JSON-RPC / `isError: true`; 0 trường cấm rò rỉ |
| **2. Cô lập Auth & Vòng đời Token** | `MCP_ENABLED` tắt trả `404` (0 query D1); `MCP_ENABLED=1` thiếu/sai `APP_ENV` trả `503`; `GET`/`DELETE /mcp` trả `405`; cookie `__Host-neko_admin` hợp lệ bị từ chối `401` trên `/mcp` (cả khi gửi kèm Bearer hợp lệ); Bearer `nk_mcp_*` bị từ chối `401` trên `/api/*` và `/login` (cả khi kèm cookie); token `prev` trên `APP_ENV=production` và ngược lại bị `401`; sai định dạng, hết hạn, thu hồi trả `401` chung; `is_service_account=1` không thể nhận `admin_credentials`, không che được `LAST_ADMIN`, bị ẩn khỏi `listActiveWorkers`/`payroll` và chặn gán `staffId` khi `createBill`; đổi mật khẩu user người thật thu hồi token gắn kèm; thu hồi token ngay trước `db.batch()` (TOCTOU) chặn thao tác ghi | Đầy đủ (gồm race giả lập) | Kiểm `404` khi tắt, cô lập cookie vs Bearer hai chiều, token `prod` giả bị `401`, `revoke` hiệu lực tức thì | 100% chặn đúng kênh; 0 xung đột `LAST_ADMIN` hay danh sách thợ |
| **3. Phân quyền Scope tối thiểu** | Token rỗng scope chỉ nhận `tools/list: []`, `resources/list: []`; token chỉ có `crm.today.read` bị `FORBIDDEN` khi gọi `crm_create_appointment` hoặc `neko://crm/bills/{id}`; mọi mục trong deny list (`users`, hoa hồng, CSV, Drive, tạo/thu hồi token) không tồn tại; `crm_approve_bill` và `crm_cancel_bill` không xuất hiện ở v1; ca kiểm tra riêng ở GĐ 3 xác nhận `crm_approve_bill` chặn bill `0` ảnh và bill sai `expectedTotalAmountVnd` | Đầy đủ | Xác nhận 1 token read-only bị ẩn/chặn tool ghi | Default-deny tuyệt đối; chặn duyệt bill 0 ảnh |
| **4. Idempotency, Rate Limit, Payload & Prompt Injection** | Gửi lặp cùng `idempotencyKey` khác thứ tự khóa JSON vẫn trả `replayed: true` (1 bản ghi, 1 dòng audit); cùng khóa khác nội dung trả `KEY_REUSED`; trùng SĐT khác tên trả `CUSTOMER_CONFIRM`; xung đột `revision` giữa REST web và MCP; chặn sửa/hủy lịch đã có bill hiệu lực; payload `> 16 KB` trả `413`; JSON-RPC batch (mảng) bị từ chối; query string `/mcp?token=...` bị từ chối; `Origin` lạ / `Sec-Fetch-Site: cross-site` trả `403`, không có header CORS; CSP `default-src 'none'`; vượt cả 5 bucket (`auth` khi lỗi + trường hợp thiếu `CF-Connecting-IP`, `read` `60`, `sensitive_read` `20`, `write` `20`, `sensitive` `10`) trả `429` kèm `Retry-After`; `last_used_at` chỉ cập nhật cách nhau `>= 300s`; payload prompt injection + ký tự zero-width/bidi trong `fullName`/`address` bị lọc sạch | Đầy đủ | Kiểm payload `413`, `Origin` lạ `403`, 1 ca `idempotency` + `replayed`, 1 ca vượt `read` (hoặc `auth` fail) rồi dọn | Bất biến D1 nguyên vẹn; không khóa nhầm token hợp lệ |
| **5. Audit Trail & Hồi quy Preview/Playwright** | Thao tác ghi MCP lưu `channel: "mcp"`, `mcpTokenId`, `mcpTokenPrefix`, `tool` trong `audit_log`; đọc nhạy cảm ghi `mcp.read` (fail-closed -> `503` nếu lỗi ghi audit); không có từ khóa `q`, raw token, `Authorization`, SĐT, tên khách, `cancel_reason` thô trong `audit_log` và `console.*`; `DELETE` trên `mcp_tokens` bị trigger chặn; hồi quy `npm run build`, `npm test` (tối thiểu 58/58 hiện có + bộ test MCP mới) và Playwright `390x844` / `1280x900` qua 5 màn hình (`0` lỗi JS/5xx, `fetch_redirect_error` giữ nguyên) | Đầy đủ `npm test` + `npm run build` | E2E Playwright 5 màn hình, kiểm `audit_log` Preview, dọn dữ liệu thử & kiểm lại trạng thái D1/Drive sạch | 0 hồi quy web/Preview; 0 rò PII/bí mật trong audit & log |
