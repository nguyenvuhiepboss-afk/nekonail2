# Yêu cầu bảo mật và kiểm thử an toàn: giữ đăng nhập Neko Nail Admin

Áp dụng cho bản cập nhật gộp hai việc: "Giữ đăng nhập Neko Nail Admin" và "Áp dụng giữ đăng nhập cho mọi tài khoản Neko Nail Admin". Dựa trên mã thực tế tại `apps/admin` (bao gồm các chỉnh sửa đang thực hiện ở `server/auth.ts` và `server/api.ts`).

## 1. Hợp đồng cookie phiên

- Tên và phạm vi: dùng tiền tố `__Host-neko_admin`, `Path=/`, không đặt `Domain` (host-only, chỉ gửi cho `admin.nekonail.vn`). Từ chối khi request mang nhiều hơn một cookie cùng tên (`server/auth.ts:36-43`).
- Kênh truyền và bảo vệ phía trình duyệt: bắt buộc `Secure` (chỉ HTTPS; `server/api.ts:53-55` chặn HTTP ngoài localhost), `HttpOnly` (JavaScript không đọc được), và tuyệt đối không lưu mật khẩu hay mã phiên vào `localStorage`/`sessionStorage`.
- `SameSite`: chấp nhận `SameSite=Lax` (chỉnh sửa hiện tại trong `server/auth.ts:29`) để giữ đăng nhập khi mở lại hoặc bấm liên kết từ ứng dụng ngoài (Zalo, email), với điều kiện bắt buộc giữ nguyên toàn bộ lớp chống CSRF phía máy chủ: mọi thao tác ghi đều dùng POST/PATCH/PUT và kiểm tra `Origin === url.origin` cùng `Sec-Fetch-Site === 'same-origin'` (`server/api.ts:56-61,97`), còn xuất CSV (`/api/bills.csv`, `/api/customers.csv`) kiểm tra `Sec-Fetch-Site` thuộc `{same-origin, none}` và `Origin` (`server/api.ts:115-119`). Nếu không cần mở liên kết từ app ngoài, `SameSite=Strict` vẫn chặt hơn.
- Nội dung cookie: chỉ chứa mã phiên ngẫu nhiên 256-bit dạng 64 ký tự hex (`server/auth.ts:14,146`), không chứa tên đăng nhập, `user_id`, vai trò, hạn dùng, mật khẩu hay dữ liệu cá nhân. D1 bảng `admin_sessions` chỉ lưu `SHA-256(token)` vào cột `token_digest` (`server/auth.ts:147`, `migrations/0004_admin_password_auth.sql:11-15`).
- Thời hạn `Max-Age`: luôn dương cho phiên mới và bằng `0` khi xóa phiên (`sessionCleared()` tại `server/auth.ts:32-34`, giữ khớp tên, `Path=/`, `Secure`, `HttpOnly`, `SameSite`). Hiện `lifetime = 8 * 60 * 60` (28.800 giây = 8 giờ) tại `server/auth.ts:12`: đóng rồi mở lại trình duyệt vẫn giữ đăng nhập trong 8 giờ; nếu chủ nhóm muốn giữ nhiều ngày cần chốt số ngày rõ ràng và cập nhật `docs/api-auth.openapi.yaml:36`.

## 2. Kiểm tra phía máy chủ và giữ nguyên hạn phiên đang dùng

- Mọi yêu cầu cần đăng nhập (`/`, tài nguyên riêng tư, `/api/*`, ảnh bill, xuất CSV) phải gọi `readSession()` trước khi xử lý nghiệp vụ (`server/api.ts:87-97`), kèm `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `CSP frame-ancestors 'none'` (`server/api.ts:186-195`).
- `readSession()` bắt buộc đối chiếu `s.token_digest = ? AND s.expires_at > ? AND u.is_service_account = 0` theo giây nguyên (`server/auth.ts:54-60`) và từ chối ngay (401/303) khi phiên đã hết hạn, không tồn tại hoặc đã bị xóa/thu hồi; từ chối 403 khi `user.role !== 'admin' || !user.isActive` (`server/api.ts:95`).
- Giữ nguyên hạn phiên đang dùng: không tự động gia hạn (sliding window) `admin_sessions.expires_at` trên yêu cầu đọc/ghi. Khi phát lại cookie (`refreshCookie`) trên `GET`/`HEAD` document shell hoặc `/api/me` (`server/api.ts:99,174-185`), `Max-Age` bị chặn bởi `Math.min(lifetime, Math.floor(row.expiresAt - now))` (`server/auth.ts:68`) để không bao giờ vượt quá hạn gốc trên máy chủ. Một yêu cầu `GET` hoàn tất muộn sau `POST /api/auth/logout` không khôi phục dòng D1 đã xóa; nó chỉ ghi lại cookie đã chết và yêu cầu kế tiếp vẫn nhận 401/303.
- Cách ly và thu hồi mặc định cho mọi tài khoản:
  - `login()` tạo phiên mới và chỉ xóa đúng cookie cũ (`previous`) của cùng trình duyệt trong một `db.batch` (`server/auth.ts:151-161`), không đụng phiên của tài khoản hay trình duyệt khác.
  - `POST /api/auth/logout` chỉ xóa `token_digest` của phiên đang gọi (`server/auth.ts:75-78`) và phát `sessionCleared()` (`Max-Age=0`, khớp tên, `Path=/`, `Secure`, `HttpOnly`, `SameSite=Lax`).
  - Trigger `admin_password_change_revokes_sessions` và `admin_permission_change_revokes_sessions` (`migrations/0004_admin_password_auth.sql:28-40`) thu hồi toàn bộ phiên của đúng `user_id` bị đổi mật khẩu/username, hạ quyền hoặc khóa (`is_active = 0`).
  - `AccessWorkspace.tsx:119-151` xóa state khi `pagehide`, tải lại khi `pageshow` (`persisted`), và làm mới toàn bộ workspace khi `visibilitychange` phát hiện `user.id` thay đổi; `ReadyWorkspace` mount theo `key={status.user.id}`.
  - Giữ chặn `Authorization: Bearer nk_mcp_*` trên `/api/*` và `/login` (`server/api.ts:62-64`), và ràng buộc `viewer.role = 'admin' AND viewer.is_active = 1` ở `findBillImage()` (`server/d1.ts:525-536`).

## 3. Kết quả rà soát trước khi xuất bản (nhánh `javis/d0e22cd1-r7`)

- Đạt về bảo mật cho bản cập nhật giữ đăng nhập (không phát hiện lỗ hổng CRITICAL/HIGH mới):
  - Cookie và lưu trữ trình duyệt: chỉ mã phiên ngẫu nhiên 256-bit nằm trong `__Host-neko_admin` (`Path=/; Secure; HttpOnly; SameSite=Lax`, không `Domain`); D1 chỉ giữ SHA-256 (`token_digest`). Quét `apps/admin/src`, `server`, `functions`, `public`, `index.html` không có `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `innerHTML`, `dangerouslySetInnerHTML`, `eval(`, `new Function`.
  - Không vượt hạn máy chủ: `readSession()` chỉ `SELECT`, `refreshCookie` chỉ gắn trên `2xx`/`304` `GET`/`HEAD` HTML shell và `GET /api/me`, bỏ qua `3xx`/`4xx`/`5xx`, tài nguyên tĩnh, CSV export và API khác; luôn kèm `Cache-Control: private, no-store`.
  - Phòng thủ nhiều lớp `is_service_account = 0`: đã bổ sung đầy đủ ở cả 5 truy vấn SQL trong `server/auth.ts:59,137,155,189,205` và có ca kiểm thử trực tiếp khi bỏ qua trigger (`server/auth.test.mjs:502-561`).
  - Đồng bộ tài liệu: `docs/api-auth.openapi.yaml:36` và `docs/backend.md:6` đã khớp `SameSite=Lax`, `Path=/`, `Max-Age=28800` và cơ chế phát lại theo thời gian còn lại.
  - Kiểm tra tự động trên worktree hiện tại: `npm --prefix apps/admin test` đạt **76/76**, `tsc -p apps/admin/tsconfig.json --noEmit` và `tsc -p apps/admin/tsconfig.d1.json --noEmit` đạt, `npm --prefix apps/admin audit --audit-level=high` báo **0 lỗ hổng**.
- Lưu ý chặn trước khi triển khai chung:
  - Worktree hiện đang trộn thêm thay đổi frontend chưa commit của việc riêng "Bỏ yêu cầu email khi tạo tài khoản nhân viên" (`src/App.tsx`, `src/Settings.tsx`, `src/adminApi.ts`, `src/adminApi.test.mjs`, `src/model.ts`, `src/useAdminActions.ts`, `src/useDemo.ts`), trong khi `server/phase3.ts:119-122` vẫn chỉ nhận `['fullName', 'email', 'role']` và bắt buộc `email`. Cần hoàn tất phần backend của việc đó hoặc tách riêng bản cập nhật giữ đăng nhập trước khi xuất bản lên `nekonail-admin`.
  - Nếu sau này chốt đổi `lifetime` quá 8 giờ cho phiên mới: không chạy `UPDATE` nâng `expires_at` của các dòng `admin_sessions` hiện có; phiên cũ của `hong` giữ nguyên hạn gốc cho tới lần đăng nhập tiếp theo.
  - Khi triển khai Production cần xác nhận lại `APP_ENV`, `PASSWORD_MIN_LENGTH`, `MCP_ENABLED`, và cấu hình HTTPS/zone trên `nekonail.vn` trước khi nghiệm thu với `hong` và tài khoản kiểm thử thứ hai được phép.

## 4. Quy trình kiểm thử an toàn trên bản chính (`admin.nekonail.vn`)

Nguyên tắc bắt buộc: không gửi/dán/chụp mật khẩu hoặc giá trị cookie thô `__Host-neko_admin` vào chat, log hay tệp báo cáo; không đổi mật khẩu, không thu hồi phiên và không làm đầy hạn mức 5 lần/15 phút (`admin_login_limits`) của tài khoản `hong`; không tạo bill/khách giả trên D1 Production; mọi thao tác ghi thử nghiệm trên Production chỉ áp dụng cho tài khoản kiểm thử thứ hai được chủ nhóm cho phép rõ ràng.

1. Kiểm tra HTTPS và header biên: xác nhận `http://admin.nekonail.vn/` chuyển hướng HTTPS, `always_use_https` và `min_tls_version` của zone `nekonail.vn` đạt chuẩn, phản hồi có `Cache-Control: private, no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Set-Cookie` chỉ xuất hiện trên đăng nhập, làm mới phiên hợp lệ (cùng hạn còn lại) hoặc xóa phiên.
2. Mở lại cùng trình duyệt (hai hồ sơ tách biệt):
   - Hồ sơ A (`hong`): chủ nhóm đóng hẳn toàn bộ tiến trình trình duyệt (không chỉ đóng tab), mở lại và vào `https://admin.nekonail.vn/`. Xác nhận vẫn vào thẳng trang quản trị, DevTools hiển thị cookie `__Host-neko_admin` có `Secure`, `HttpOnly`, `SameSite`, `Path=/`, `Expires`/`Max-Age` không vượt hạn gốc của phiên đang dùng, và `localStorage`/`sessionStorage` trống.
   - Hồ sơ B (tài khoản kiểm thử thứ hai được phép): đăng nhập qua trình duyệt riêng, đóng hẳn rồi mở lại trình duyệt, xác nhận vẫn giữ đăng nhập và `GET /api/me` trả đúng danh tính tài khoản thứ hai.
3. Cách ly phiên giữa các tài khoản: xác nhận Hồ sơ A trả danh tính `hong`, Hồ sơ B trả danh tính tài khoản thứ hai; kiểm tra chéo sau đăng xuất/thu hồi ở Hồ sơ B thì Hồ sơ A vẫn trả 200. Ca đăng nhập đổi tài khoản trong cùng một hồ sơ (kiểm tra `previous` session bị xóa và UI reset state) chạy trên Preview/cục bộ hoặc hồ sơ B bằng hai tài khoản kiểm thử, tuyệt đối không ghi đè cookie của `hong`.
4. Đăng xuất (chỉ trên Hồ sơ B): bấm Đăng xuất, xác nhận `Set-Cookie` trả `Max-Age=0`, cookie bị xóa, `GET /api/me` trả 401, `/` trả 303 về `/login`, và phiên của `hong` ở Hồ sơ A vẫn hoạt động bình thường.
5. Hết hạn và thu hồi (chỉ trên tài khoản kiểm thử thứ hai):
   - Hết hạn: kiểm thử đầy đủ bằng đồng hồ giả trên test cục bộ/Preview. Trên Production, nếu chủ nhóm duyệt, cập nhật `expires_at = <now - 1>` cho đúng `user_id` của tài khoản kiểm thử thứ hai (kiểm tra `changes = 1` và đích DB là `nekonail-admin-production`), xác nhận cookie đó bị trả 401/`303 /login` và dòng hết hạn không còn hiệu lực.
   - Thu hồi: tạo một phiên khác của tài khoản kiểm thử thứ hai, thực hiện thu hồi phía máy chủ (khóa tạm `is_active = 0` hoặc đổi mật khẩu qua terminal riêng của chủ nhóm, kiểm tra `hong` vẫn là human admin hoạt động để tránh `LAST_ADMIN`), xác nhận cookie cũ trả 401 ngay lập tức trong khi phiên `hong` vẫn trả 200.
6. Đối chiếu chỉ đọc và dọn dẹp sau nghiệm thu: truy vấn chỉ đọc D1 Production (`admin_sessions` đếm theo `user_id` và `expires_at`, không xuất token/digest; `admin_login_limits` kiểm tra bucket bị khóa nếu có; `audit_log` không phát sinh bản ghi nghiệp vụ giả). Xác nhận không còn phiên kiểm thử tồn đọng, khóa/thu hồi lại tài khoản kiểm thử tạm nếu không dùng nữa, và xác nhận không còn tệp `/tmp/neko-admin-password-*` trên máy thực hiện.
