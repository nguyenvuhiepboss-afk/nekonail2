# Kiểm tra Cloudflare trước khi triển khai Neko Nail Admin

Tài liệu lưu kết quả khảo sát trước bản đăng nhập bằng mật khẩu. Dùng [báo cáo nghiệm thu và hướng dẫn backend hiện tại](cloudflare-preview.md) để triển khai.

Kiểm tra bằng các truy vấn chỉ đọc ngày 19/12/2026 UTC. Phạm vi gồm kết nối Javis, tài khoản Cloudflare quản lý `nekonail.vn`, DNS, Pages, Workers, D1 và trạng thái PR. Lượt này không tạo tài nguyên, triển khai hay sửa DNS.

## Kết quả kiểm tra

| Hạng mục | Kết quả |
| --- | --- |
| Kết nối Cloudflare | Kết nối `cloudflare-oauth` trong Javis xác thực thành công. API Cloudflare báo tài khoản có vai trò `Super Administrator - All Privileges`. Đã đọc thành công zone, DNS, Pages, Workers và D1. Mục quyền sửa của tài khoản hiện có cho Workers, D1 và DNS. Kết nối Cloudflare trong ChatGPT cũng ghi nhận scope ghi cho Pages, Workers, D1 và DNS. Quyền thực thi thao tác ghi qua đường Javis vẫn cần xác nhận ở bước cấu hình có ghi. |
| Zone và DNS | Zone `nekonail.vn` ở trạng thái `active`. Máy chủ tên Cloudflare công bố khớp cấu hình zone. API không có bản ghi cho `admin.nekonail.vn` hoặc `*.nekonail.vn`. DNS công khai trả `NXDOMAIN` khi hỏi A, AAAA và CNAME của `admin.nekonail.vn`. |
| Workers | Danh sách Worker trong tài khoản, custom domain Worker và tuyến Worker tại zone đều rỗng ở thời điểm kiểm tra. |
| Pages | Tài khoản có một dự án `nekonail`. Dự án `nekonail-admin` chưa tồn tại trong tài khoản. |
| D1 | Danh sách D1 trong tài khoản rỗng. Tệp `wrangler.local.jsonc` dùng UUID mẫu. |
| Access | API ứng dụng và tổ chức Access cùng trả HTTP 403 với mã `access.api.error.not_enabled`. Tài khoản cần kích hoạt Access và cấu hình chính sách đăng nhập trước khi nghiệm thu. |
| Website đang chạy | `nekonail.vn` dùng CNAME proxy tới `nekonail.pages.dev`. Pages `nekonail` kết nối repo `nguyenvuhiepboss-afk/nekonail`, nhánh `main`. Bản production tại thời điểm kiểm tra là `1425e67d-52d5-4c9d-98f7-3ad947222836`. HTTPS trả 200 và kiểm tra chứng chỉ thành công. Chế độ TLS của zone là `Full`. |
| Mã nguồn Admin | [PR #1](https://github.com/nguyenvuhiepboss-afk/nekonail2/pull/1) mở ở trạng thái Draft, chưa merge vào `main`. SHA của PR và HEAD worktree cùng là `6a47e8f81e337f34744300ae8642abf2cd22f4b5`. |

## Phương án triển khai

1. Tạo dự án Pages riêng `nekonail-admin` trong cùng tài khoản. Đóng gói `apps/admin/dist` cùng Pages Functions trong `apps/admin/functions` từ đúng SHA của PR để chạy Preview. Đường triển khai phải tải cả Functions. Preview dùng D1 riêng với binding `DB`, áp dụng migration `0001` đến `0003`, tài khoản thử và dữ liệu giả. [Triển khai Pages Functions](https://developers.cloudflare.com/pages/functions/get-started/)
2. Kích hoạt Access. Cấu hình chính sách cho người thử và truyền đúng `ACCESS_ISSUER` và `ACCESS_AUDIENCE` vào môi trường tương ứng. Kiểm tra truy cập vào trang, tài nguyên tĩnh và API trên cả URL Preview lẫn URL mặc định của Pages. Trong Preview, bật `ADMIN_PHASE2_DEMO=1` để thử luồng ghi và ảnh. Mã hiện tại dùng cờ này để mở ghi và chọn kho ảnh. Trước khi dùng dữ liệu thật, cần xác nhận cấu hình chạy các luồng này cho Production vì tài liệu hiện dành cờ cho môi trường dùng dữ liệu giả. [Bảo vệ Preview](https://developers.cloudflare.com/pages/configuration/preview-deployments/)
3. Nghiệm thu Preview với dữ liệu giả và quyền Drive của ứng dụng trước khi gắn tên miền. Chuẩn bị D1 Production riêng và triển khai từ SHA phát hành được chốt. Gắn `admin.nekonail.vn` vào Pages `nekonail-admin`. Với REST API, thao tác gắn custom domain và tạo CNAME tới hostname Pages do dự án mới cấp là hai thao tác riêng. Ghi lại ID và cấu hình bản ghi được tạo. Giữ middleware chặn khi xác thực chưa sẵn sàng, xác minh trạng thái custom domain và chứng chỉ HTTPS, rồi kiểm tra Access theo hostname. Cloudflare ghi nhận hạn chế khi policy Access đã bật trên custom domain trước lúc gắn vào Pages. [Gắn tên miền bằng Pages API](https://developers.cloudflare.com/pages/configuration/custom-domains/#add-a-custom-domain-using-the-api) · [Hạn chế Pages](https://developers.cloudflare.com/pages/platform/known-issues/)

## Khôi phục nếu phát hành gặp lỗi

- Lần phát hành đầu, nếu cần rút dịch vụ, tháo custom domain khỏi dự án Admin và gỡ đúng CNAME `admin.nekonail.vn` đã tạo. Xác nhận DNS trở về `NXDOMAIN`, URL Pages của Admin còn chặn truy cập trái phép và `https://nekonail.vn/` vẫn trả 200. Chụp lại ID deployment, trạng thái domain và lỗi trước khi thao tác.
- Khi đã có bản Production Admin ổn định, lưu ID deployment để có đích rollback. Chỉ dùng bản Production thành công còn tồn tại, tương thích với schema và cấu hình đang chạy. [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
- Trước migration Production, lưu bản xuất D1 và bookmark Time Travel. Khi cần cứu dữ liệu, dừng ghi, giữ hiện trạng và đối soát số lịch, bill theo trạng thái, tổng tiền và liên kết ảnh. Thử bản khôi phục trong D1 cách ly trước khi đưa vào sử dụng. Bản sao ảnh Drive và ánh xạ ID ảnh cần được bảo toàn cùng thời điểm đối soát. [Quy trình đối soát của Admin](d1.md#diễn-tập-phục-hồi) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
