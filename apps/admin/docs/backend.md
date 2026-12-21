# Xác thực Admin bằng tài khoản và mật khẩu

Pages Functions kiểm tra phiên trên mỗi yêu cầu. D1 lưu tên đăng nhập và bản băm mật khẩu trong `admin_credentials`, tách khỏi hồ sơ `users` mà lịch, bill và audit đang tham chiếu. Mỗi API nghiệp vụ, kể cả ảnh và xuất CSV, yêu cầu một phiên còn hạn và tài khoản Admin đang hoạt động. Tạo hồ sơ qua Cài đặt chỉ cấp quyền nghiệp vụ. Dùng công cụ vận hành bên dưới để cấp thông tin đăng nhập cho Admin. [Hợp đồng OpenAPI xác thực](api-auth.openapi.yaml) · [Hợp đồng nghiệp vụ](api.md)

- PBKDF2-HMAC-SHA256 dùng 600.000 vòng và salt ngẫu nhiên 16 byte riêng cho mỗi mật khẩu. Định dạng bản băm ghi thuật toán và số vòng. Dùng `node:crypto` trên Pages để tương thích với cấu hình Workers. Mật khẩu cần ít nhất 15 ký tự và tối đa 256 byte UTF-8. Tạo mật khẩu ngẫu nhiên riêng cho từng môi trường bằng trình quản lý mật khẩu. [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Cloudflare Workers node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)
- Phiên dùng token ngẫu nhiên 32 byte. D1 lưu SHA-256 của token, cookie `__Host-neko_admin` có `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` và hạn tuyệt đối 8 giờ (`Max-Age=28800`) để trình duyệt giữ phiên sau khi đóng/mở lại kể cả khi mở từ liên kết ngoài. Khi mở/tải lại trang hoặc gọi `GET /api/me` với phiên hợp lệ, máy chủ gửi lại cookie với `SameSite=Lax` và `Max-Age` giới hạn theo thời gian còn lại của phiên trên D1 (tối đa bằng hạn phiên) mà không sửa dữ liệu phiên. Đăng nhập lại thay phiên của trình duyệt hiện tại. Đăng xuất xóa phiên hiện tại trên D1. Thay mật khẩu, hạ quyền hoặc khóa Admin xóa tất cả phiên của tài khoản trong cùng thao tác D1. Một yêu cầu đã được cấp quyền trước khi thu hồi có thể vẫn hoàn thành.
- D1 giữ hạn mức 15 phút gồm 5 lần thử mỗi tên đăng nhập chuẩn hóa và 20 lần mỗi IP do Cloudflare cung cấp. Đổi mật khẩu dùng bộ đếm riêng. Yêu cầu được nhận xử lý tiêu hao hạn mức dù mật khẩu đúng hay sai. Yêu cầu bị chặn trả 429 và không kéo dài hạn mức. Địa chỉ IP và tên đăng nhập trong bộ đếm dùng bản băm. Bản ghi hết hạn được dọn theo lô khi có lượt đăng nhập hợp lệ về định dạng và dưới hạn mức.
- Login, logout và các API ghi yêu cầu `Origin` trùng chính xác với hostname hiện tại và từ chối Fetch Metadata khác `same-origin` nếu có. Trang đăng nhập và stylesheet riêng mở để nhập thông tin, còn tài nguyên Admin yêu cầu phiên. Phản hồi xác thực và nghiệp vụ dùng `Cache-Control: private, no-store` và mã đối chiếu `X-Request-ID`. [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

## Khởi tạo và đổi mật khẩu Admin

Admin đang đăng nhập có thể đổi mật khẩu tại **Cài đặt → Đổi mật khẩu** bằng mật khẩu hiện tại. API dùng hạn mức kiểm tra riêng và thu hồi mọi phiên khi cập nhật thành công. Dùng quy trình bên dưới để cấp tài khoản ban đầu và khôi phục khi quên mật khẩu.

1. Áp dụng migration `0004_admin_password_auth.sql` trên đúng D1. Với Preview, xác nhận UUID binding khớp D1 thử và dùng dữ liệu tổng hợp.
2. Chọn `id` của một hồ sơ `users` có `role = 'admin'` và `is_active = 1`. Nếu cơ sở dữ liệu mới, người vận hành D1 tạo hồ sơ trước bằng `INSERT INTO users (id, full_name, email_normalized, role) VALUES (?, ?, ?, 'admin')` với ID ổn định và thông tin chủ đã duyệt. Tài khoản mẫu cục bộ có ID `u0`.
3. Từ `apps/admin/` với Node 22.13+, chạy lệnh dưới và nhập mật khẩu hai lần trên thiết bị tin cậy. Tên đăng nhập dài 3–64 ký tự, bắt đầu bằng chữ thường hoặc số, dùng thêm dấu chấm, gạch dưới và gạch nối. Công cụ chỉ in đường dẫn tới SQL tạm chứa bản băm trong thư mục riêng tư, quyền tệp `0600`. Giữ tệp ngoài kho mã nguồn, báo cáo, chat và log.

   ```sh
   node --experimental-strip-types scripts/admin-password.mjs init USER_ID USERNAME
   ```

4. Dùng `wrangler d1 execute` với binding và cấu hình dành riêng cho môi trường đích và truyền đường dẫn qua `--file`. Với cơ sở dữ liệu cục bộ, dùng lệnh sau. Với D1 từ xa, dùng `--remote` và kiểm tra tài khoản, tên cơ sở dữ liệu, UUID trước khi xác nhận. Truy vấn lại `user_id, username, password_changed_at` từ `admin_credentials`, thử đăng nhập rồi xóa tệp SQL tạm. Giữ bản sao lưu D1 trong vùng lưu trữ được hạn chế quyền.

   ```sh
   npx --yes wrangler@4.176.0 d1 execute DB --config wrangler.local.jsonc \
     --local --file /path/to/credential.sql
   ```

5. Đổi mật khẩu hoặc khôi phục khi quên bằng cùng quy trình với `rotate`, đúng `USER_ID` và `USERNAME` đang dùng. Đối chiếu timestamp đổi mật khẩu và xác nhận tất cả phiên cũ trả 401, mật khẩu cũ thất bại và đăng nhập bằng mật khẩu mới thành công. Khi nghi ngờ lộ cookie, xóa các dòng `admin_sessions` của tài khoản ngay trong D1 và đổi mật khẩu nếu cần.

## Chạy cục bộ

```sh
npm ci
npm test
npm run build
npx --yes wrangler@4.176.0 d1 migrations apply DB --config wrangler.local.jsonc --local
npx --yes wrangler@4.176.0 d1 execute DB --config wrangler.local.jsonc --local --file fixtures/admin-demo.sql
```

Khởi tạo thông tin đăng nhập cho `u0` theo phần trên rồi mở `https://127.0.0.1:8788/`. Dùng cùng vùng trạng thái Wrangler cho migration, fixture, cấp mật khẩu và Pages. Chứng chỉ tự ký chỉ dùng cục bộ.

```sh
npx --yes wrangler@4.176.0 pages dev dist --ip 127.0.0.1 --local-protocol https \
  --compatibility-date 2026-12-19 --compatibility-flag nodejs_compat \
  --d1 DB=00000000-0000-4000-8000-000000000001 \
  --binding ADMIN_PHASE2_DEMO=1 --r2 PREVIEW_BILL_IMAGES=neko-admin-preview-images
```

## Kết quả kiểm thử cục bộ

- Build TypeScript/Vite và 50/50 ca kiểm thử đạt. Các ca xác thực bao gồm phiên hết hạn, thu hồi khi đổi mật khẩu, phát lại cookie sau đăng xuất, giới hạn đồng thời, bỏ bộ đếm dùng chung và chặn ghi khác nguồn.
- Wrangler 4.176.0 áp dụng đủ bốn migration D1 và biên dịch Pages Functions. Chromium ở viewport 390 px kiểm tra mật khẩu sai và đúng, cookie bảo mật, ghi lịch và bill, lưu hai ảnh qua R2 cục bộ, đọc lại khớp byte, chặn ảnh sai bill và chặn phát lại cookie sau đăng xuất.
- Kết quả triển khai trên hạ tầng thật được ghi trong [báo cáo Cloudflare Preview](cloudflare-preview.md).

## Cấu hình và nghiệm thu Preview thật

1. Sao lưu D1, áp dụng migration cộng thêm và cấp Admin thử trước khi đổi deployment. Kiểm tra cấu hình Pages của Preview dùng D1 thử, tương thích `node:crypto` và chọn **Fail closed** cho Pages Functions. Kiểm tra HTTPS, chuyển hướng HTTP ở biên và cookie theo từng hostname, gồm URL theo nhánh và theo deployment. Các phiên tách riêng theo hostname. [Cấu hình Pages](https://developers.cloudflare.com/pages/functions/wrangler-configuration/) · [Pages routing](https://developers.cloudflare.com/pages/functions/routing/#fail-open-closed)
2. Kiểm tra đăng nhập và ghi dữ liệu giả trên Preview. Chứng minh phiên hết hạn, đăng xuất, đổi mật khẩu, quyền Staff và truy cập ảnh khác bill đều bị từ chối. Chạy đủ các thao tác tải và đọc ảnh sau khi kết nối Drive bằng secret riêng của Preview. [Cấu hình và kiểm tra Drive](drive-access-check.md)
3. Theo dõi 401/429/503 cho `POST /login`, `POST /api/auth/login` và `POST /api/auth/logout`. Dùng `X-Request-ID` để đối chiếu sự cố và kiểm tra CPU thực tế của login trên gói hiện tại. Khóa hạn mức gây gián đoạn đăng nhập mới trong cửa sổ 15 phút còn các phiên đang hoạt động tiếp tục phục vụ. Nếu có 1102 hoặc 503 do ngân sách CPU, giữ phát hành ở trạng thái chặn đến khi xác nhận ngân sách phù hợp. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## Rollback

Giữ migration 0004 và dữ liệu nghiệp vụ khi quay lại bản Pages trước. Xóa phiên trong `admin_sessions` của đúng D1 nếu cần thu hồi toàn bộ cookie. Với Preview, tải lại gói đã kiểm chứng lên cùng nhánh Preview. Nếu cần đóng truy cập khẩn cấp, triển khai gói bảo trì trả 503 trên mọi đường dẫn và thu hồi phiên trong D1. Xác minh cả URL nhánh lẫn các URL deployment còn truy cập được. Với Production, dùng rollback Pages sau khi có bản Production ổn định tương thích với schema. Giữ binding Drive và dữ liệu D1 rồi đối chiếu lịch, bill, ảnh và quyền truy cập trước khi mở lại. [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
