# Nghiệm thu bảo mật Cloudflare Preview, 19/12/2026

## Kết luận

**Chưa đạt điều kiện gắn `admin.nekonail.vn` hoặc phát hành Production.** Preview tại `https://admin-v2-preview.nekonail-admin.pages.dev` đã chạy qua HTTPS, nhưng 38/38 yêu cầu kiểm tra trong [báo cáo triển khai](cloudflare-preview.md) đều trả `503` vì Cloudflare Access chưa được khởi tạo. Đây là trạng thái đóng quyền, không chứng minh luồng đăng nhập đã hoạt động. Bản triển khai hiện là commit `6a47e8f`; bản sửa làm mới token Drive trong worktree chưa được triển khai lại.

## Kết quả kiểm tra

| Nội dung | Bằng chứng | Kết quả |
| --- | --- | --- |
| HTTPS và truy cập chưa đăng nhập | `cloudflare-preview.md:5-11` ghi nhận hai URL Preview dùng HTTPS, 38/38 yêu cầu tới trang, tài nguyên tĩnh, API và ảnh đều bị chặn | Đạt về trạng thái đóng quyền, chưa nghiệm thu phiên thật |
| Phiên đăng nhập | `server/access.ts:16-51` ghim issuer, audience, thuật toán RS256 và kiểm tra JWT; `server/api.ts:27-45` xác minh phiên và tra quyền D1 ở mỗi yêu cầu | Kiểm thử cục bộ đạt, chưa có Access app và danh tính thử trên Preview |
| Quyền API và yêu cầu ghi | `server/api.ts:32-44` kiểm tra Origin, Fetch Site và vai trò Admin; `server/d1.ts:250-267` chỉ nhận người dùng hoạt động, liên kết lời mời theo email đã xác minh | Kiểm thử cục bộ đạt, chưa xác minh trực tiếp trên Preview |
| Quyền xem ảnh theo bill | `server/d1.ts:546-555` buộc đúng bill, ảnh và Admin hoạt động; `server/images.ts:67-84` kiểm tra bản ghi trước khi đọc, đối chiếu metadata và checksum, trả `private, no-store` qua `server/api.ts:103-113` | Kiểm thử dữ liệu giả đạt, chưa thử ảnh Drive thật |
| Bí mật và tính riêng tư Drive | `functions/_middleware.ts:19-40` chỉ tạo kho Drive khi đủ cấu hình phía máy chủ; `drive-access-check.md:3-17` ghi nhận thư mục riêng tư, chưa có OAuth ứng dụng | Không thấy bí mật được ghi trong mã khi quét `apps/admin`; chưa xác minh quyền OAuth của Pages |

`npm test` đạt 46/46. `npm audit --audit-level=high` báo 0 lỗ hổng. Repo không có script lint. Không chạy thử trực tiếp hệ thống ngoài phạm vi kết quả Preview đồng đội đã ghi nhận.

## Điểm chặn phát hành

1. **Cao, Access chưa hoạt động:** `cloudflare-preview.md:13-16`. Khởi tạo Zero Trust, bảo vệ cả URL nhánh và URL triển khai, đặt `ACCESS_ISSUER` và `ACCESS_AUDIENCE` đúng Access app, rồi kiểm tra danh tính Admin được phép, Staff hoặc tài khoản chưa cấp quyền bị từ chối và quyền bị thu hồi có hiệu lực ở yêu cầu tiếp theo. Trước đó ứng dụng trả `503` cho mọi người.
2. **Cao, Drive chưa kết nối từ Pages:** `functions/_middleware.ts:19-26`, `cloudflare-preview.md:17`. Cấp OAuth riêng cho ứng dụng, lưu `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` dưới dạng Cloudflare Secrets của Preview. Xác minh quyền tạo và đọc tệp trong đúng thư mục, tải ảnh giả lên đúng bill, đọc lại, kiểm tra nhầm bill và người thiếu quyền bị từ chối. Hiện API ảnh không có kho để phục vụ.
3. **Cao, chưa nghiệm thu bản mã mới:** `cloudflare-preview.md:7`. Triển khai lại commit chứa bản sửa `server/drive-images.ts:71-79` rồi kiểm tra việc đổi token lỗi tạm thời có thể thử lại. Preview hiện chưa chứa bản sửa này.
4. **Trung bình, chưa nghiệm thu ghi D1 qua phiên ứng dụng:** `cloudflare-preview.md:8,16`. D1 Preview đã có fixture và được kiểm tra trực tiếp, nhưng cần lưu một bản ghi giả qua ứng dụng với phiên Admin rồi xác nhận quyền và audit tương ứng. D1 Production vẫn trống.

Không gắn tên miền Admin trước khi bốn điểm trên được xác minh. Website chính được báo vẫn trả HTTPS 200 trong `cloudflare-preview.md:11`.
