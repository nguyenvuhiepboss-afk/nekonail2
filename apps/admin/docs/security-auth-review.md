# Rà soát phòng thủ xác thực Admin, 19/12/2026

Sau rà soát, hạn mức dùng chung đã được bỏ, tài liệu nghiệm thu đã cập nhật và Preview đã triển khai. Đăng nhập và đổi mật khẩu qua Pages vẫn trả 503. [Kết quả kiểm tra và các điểm chặn hiện tại](cloudflare-preview.md)

## Phạm vi và kết quả

Đã đọc Pages middleware, định tuyến API, D1 migration, mã đăng nhập, băm mật khẩu, công cụ cấp mật khẩu và truy vấn ảnh bill. Kiểm thử với dữ liệu giả trong D1 bộ nhớ: 49/49 ca đạt, gồm Admin được phép, Staff và tài khoản bị khóa bị từ chối, cookie hết hạn hoặc đã đăng xuất bị từ chối, ảnh khác bill không đọc được, CSRF bị từ chối, thay mật khẩu thu hồi mọi phiên và giới hạn thử đăng nhập đồng thời. `npm audit --audit-level=high`: 0 lỗ hổng. Repo chưa có script lint.

Không phát hiện lỗ hổng nghiêm trọng hoặc cao trong mã được rà. Chưa xác minh Cloudflare Preview thật và OAuth Google Drive của ứng dụng.

## Phát hiện còn mở

1. **Trung bình, nguy cơ gián đoạn đăng nhập:** `server/auth.ts:68-91` áp hạn mức chung 60 lần mỗi 15 phút trên toàn môi trường. Một nguồn gửi nhiều yêu cầu hợp lệ về định dạng có thể tiêu hết ngân sách này và khiến mọi Admin không thể đăng nhập mới trong cửa sổ đó. Các phiên hiện có vẫn dùng được. Trước phát hành, cần kiểm tra lưu lượng đăng nhập dự kiến, theo dõi 429 và xác định quy trình vận hành khi hạn mức chung đầy; cân nhắc thay ngân sách toàn cục bằng kiểm soát ở biên có giới hạn theo nguồn đáng tin cậy.
2. **Trung bình, tài liệu triển khai lỗi thời:** `docs/cloudflare-preview.md:17` và `docs/security-preview-acceptance.md:21` vẫn yêu cầu Zero Trust, `ACCESS_ISSUER` và `ACCESS_AUDIENCE` dù mã đã chuyển sang phiên D1. Làm theo các bước này sẽ gây chậm hoặc cấu hình sai Preview. Cần cập nhật tài liệu theo `docs/backend.md`, xác minh D1 thử, phiên cookie và quyền API trên URL Preview trước khi phát hành.
3. **Chưa xác minh trên hạ tầng thật:** `server/password.ts:4`, `server/auth.ts:110-117` chạy PBKDF2 600.000 vòng mỗi lần đăng nhập. Test cục bộ xác nhận đúng chức năng, nhưng chưa xác nhận ngân sách CPU và độ trễ trên Cloudflare Preview. Giữ phát hành ở trạng thái chặn cho đến khi đo đăng nhập thành công, sai mật khẩu, 429 và 503 trên Preview.

## Bằng chứng kiểm soát

- `functions/_middleware.ts:29-36`, `server/api.ts:63-95`, `public/_routes.json:3-4`: middleware áp cho mọi đường dẫn, kiểm tra phiên và Admin trước nghiệp vụ và ảnh. Cần giữ cấu hình Pages Functions fail closed tại môi trường thật.
- `server/d1.ts:526-537`: truy vấn ảnh ràng buộc đồng thời bill, image và Admin đang hoạt động.
- `server/auth.ts:12-45`, `migrations/0004_admin_password_auth.sql:28-41`: cookie host only, Secure, HttpOnly, SameSite Strict; D1 chỉ giữ digest token; đổi mật khẩu hoặc hạ quyền thu hồi phiên.
- `server/api.ts:37-40,72-82`: Origin và Fetch Metadata kiểm soát yêu cầu ghi, gồm đổi mật khẩu và đăng xuất.
- `scripts/admin-password.mjs:10-54`: mật khẩu nhập trong terminal riêng, tạo SQL tạm quyền 0600, không ghi mật khẩu rõ vào mã nguồn. Người vận hành phải xóa SQL tạm sau khi áp dụng.
