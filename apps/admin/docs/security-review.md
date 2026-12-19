# Rà soát bảo mật Admin, đợt 1 đến 4

Ngày rà: 19/12/2026. Phạm vi: `apps/admin/`, mã và cấu hình cục bộ. Chỉ kiểm thử chức năng với dữ liệu giả, không truy cập Preview hoặc dữ liệu thật.

## Kết luận phát hành

Chưa đủ điều kiện phát hành production. Không thấy lỗ hổng quyền truy cập mức cao trong mã đã rà. Các điểm chặn nghiệm thu thực tế:

| Mức | Vị trí | Tác động, việc cần làm |
|---|---|---|
| Chặn phát hành | `functions/_middleware.ts:20-40`, `wrangler.local.jsonc:1-15` | Chưa xác minh binding D1, R2 hoặc Drive, Cloudflare Access, IdP và MFA trên Preview. Kiểm tra Preview với tài khoản Admin, Staff, tài khoản bị khóa và phiên hết hạn, xác nhận môi trường production dùng tài nguyên riêng và bí mật đặt ở biến máy chủ. |
| Chặn ảnh Drive thật | `server/drive-images.ts:82-102`, `server/images.ts:70-86` | Mã kiểm tra thư mục, mã bill, mã ảnh, checksum, MIME và kích thước trước khi trả ảnh, nhưng quyền thư mục và OAuth thật chưa được xác nhận. Cấp quyền tối thiểu cho tài khoản tích hợp, bảo đảm thư mục ảnh riêng tư, thử đọc đúng và sai bill cùng việc thu hồi quyền trên Preview. |
| Chặn nghiệp vụ | `server/payroll.ts`, `server/mutations.ts`, `docs/api.md` | Quy tắc lương, cọc và hủy bill chưa được chủ chốt. Số liệu hiện tại chỉ phù hợp bản thử, cần xác nhận trước khi dùng cho tiền thật. |

## Phát hiện đã sửa

| Mức | Vị trí | Tác động và xử lý |
|---|---|---|
| Trung bình | `server/drive-images.ts:28-83`, `server/phase4.test.mjs:157` | Token OAuth Drive bị giữ vô thời hạn trong một instance. Sau khi hết hạn, việc xem ảnh có thể liên tục trả lỗi. Đã đổi token và thử lại một lần khi Drive trả 401. Ca kiểm thử đã đỏ trước sửa và xanh sau sửa. |

## Kiểm tra phòng thủ đã đạt

- `functions/_middleware.ts` và `public/_routes.json`: mọi đường dẫn đi qua kiểm tra phiên, gồm trang và tệp tĩnh. `server/access.ts` xác minh chữ ký RS256, issuer, audience, hạn dùng và loại ứng dụng. Liên kết Admin mới chỉ dùng `email_verified === true`; quyền được đọc lại từ D1 theo issuer và subject mỗi yêu cầu.
- `server/api.ts`: Staff, tài khoản bị khóa và người chưa cấp quyền bị từ chối. Thao tác ghi đòi cùng origin; CSV giới hạn nguồn yêu cầu. Phản hồi có `private, no-store`, CSP, `nosniff`, `DENY`, `noindex`.
- `server/d1.ts:546-555`, `server/images.ts:64-86`: tra ảnh yêu cầu đúng cặp bill và ảnh, cùng Admin đang hoạt động. Drive ID không xuất hiện trong DTO bill. Drive adapter xác minh metadata, thư mục và checksum; yêu cầu không theo redirect.
- `server/phase2.ts`, `server/http.ts`, `server/mutations.ts`: giới hạn thân yêu cầu, kiểm tra trường, loại ảnh và kích thước, dùng SQL tham số và khóa yêu cầu ghi. D1 giữ ràng buộc giao dịch và audit. CSV trung hòa tiền tố công thức.
- Không tìm thấy tệp môi trường hay khóa thật trong `apps/admin/`; thông tin đăng nhập trong test là fixture giả.

Kiểm chứng: `npm test` 45/45 đạt sau sửa; `npm run build` đạt; `npm audit --audit-level=high` không báo lỗ hổng. Repo không có lệnh lint. Các ca chuẩn bao gồm thiếu phiên 401, Staff và tài khoản khóa 403, sai cặp bill và ảnh 404, giới hạn xuất CSV, và đổi token Drive. Chưa thể xác nhận chính sách Cloudflare, quyền Drive thật, thiết bị iPhone hoặc dữ liệu production trong lượt này.
