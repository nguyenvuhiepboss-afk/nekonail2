# Cloudflare D1 cho Neko Nail Admin

Ngày kiểm tra 19/12/2026 UTC. Tạo hai D1 trống qua kết nối Cloudflare của Javis trong tài khoản quản lý `nekonail.vn`, với gợi ý vùng APAC và read replication tắt. Sau đó tạo dự án Pages Direct Upload `nekonail-admin`, nhánh Production `main` và cấu hình hai binding.

| Môi trường Pages | Binding | D1 | UUID |
| --- | --- | --- | --- |
| Preview | `DB` | `nekonail-admin-preview` | `9c545525-5f8a-4d6a-a7d4-4072e79e134e` |
| Production | `DB` | `nekonail-admin-production` | `2e839de3-4b39-4299-a903-0d0a8e396872` |

Đọc lại cấu hình Pages xác nhận đúng cả hai UUID, ngày tương thích `2026-12-19` và `fail_open=false` ở hai môi trường. Cấu hình Cloudflare là nguồn dùng cho Direct Upload. Tệp `wrangler.local.jsonc` chỉ dùng cục bộ với UUID mẫu. Khi tải gói lên Pages, chọn một nhánh Preview khác `main` và kiểm tra deployment nhận binding `DB` đúng UUID Preview. [Tài liệu bindings của Pages](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases)

Dự án Admin hiện chỉ có hostname mặc định `nekonail-admin.pages.dev` và chưa có deployment. Chưa gắn `admin.nekonail.vn`. Dự án Pages website `nekonail` vẫn chạy deployment `1425e67d-52d5-4c9d-98f7-3ad947222836`, HTTPS website trả 200.

## Migration và thử dữ liệu

Áp dụng lần lượt `0001_admin_foundation.sql`, `0002_admin_workflows.sql` và `0003_drive_image_reservations.sql` lên cả hai D1 mới bằng D1 REST API. Mỗi migration và dòng ghi sổ `d1_migrations` nằm trong cùng batch. Đối chiếu `sqlite_schema` cho thấy 34 đối tượng giống nhau. `PRAGMA foreign_key_check` không trả vi phạm ở cả hai D1. Cả 12 bảng dữ liệu Production đều có 0 dòng. [D1 Query API](https://developers.cloudflare.com/api/d1/methods/query/)

Chỉ nạp fixture giả vào Preview. Nạp lại không thêm hoặc thay đổi dòng nào. Truy vấn qua D1 REST API đọc được 4 tài khoản, 4 lịch, 3 bill và 2 bản ghi ảnh giả. Ghi tiền cọc thử 50.000 đồng cho lịch `a3` tăng phiên bản từ 1 lên 2. Ghi lại với phiên bản 1 tác động 0 dòng. Trigger từ chối duyệt bill `b2` khi ảnh còn tải, với mã `BILL_IMAGES_NOT_READY`. Các bản ghi ảnh thử chỉ là metadata giả.

Build Admin và 46 kiểm thử của worktree đạt tại thời điểm kiểm tra. Repo chưa khai báo script lint. Kiểm thử đọc ghi trên Cloudflare trong bước này đi qua D1 REST API. Kiểm thử qua Pages Functions cần deployment Preview và phiên Access hợp lệ. API Cloudflare báo `access.api.error.not_enabled` cho cả cấu hình tổ chức và danh sách ứng dụng Access.

## Sao lưu và khôi phục

Lấy được bookmark Time Travel trên hai D1 khi khởi tạo và xác minh lại trên Production sau migration. Bản xuất SQL của Preview hoàn tất qua Cloudflare, đã tải vào thư mục riêng được Git bỏ qua và nhập vào tệp SQLite mới tại `apps/admin/.wrangler/d1-preview-restore.0cqu0bui/`. Đã đối chiếu sổ migration, số tài khoản, lịch, bill, ảnh, tiền theo trạng thái, liên kết ảnh và lần cập nhật thử. `PRAGMA integrity_check` trả `ok` và khóa ngoại hợp lệ. SHA-256 của bản xuất là `4c88948faf52128529bbfe4f252616f81737e0837c74a28f98b19356f02b26a0`. Không có thao tác khôi phục trực tiếp lên D1 từ xa. [Xuất và nhập D1](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

1. Trước mỗi migration có dữ liệu thật, xác nhận UUID đích và ghi lại bookmark trước thay đổi. Xuất SQL vào kho sao lưu riêng được phân quyền và mã hóa. Lập lịch xuất trong cửa sổ bảo trì vì tác vụ xuất có thể tạm chặn truy vấn. Lưu thời điểm UTC, phiên bản schema và mã kiểm tra cùng bản xuất. D1 Time Travel giữ 7 ngày ở Workers Free và 30 ngày ở Workers Paid. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
2. Sao lưu riêng tệp Drive và ánh xạ bill–ảnh cùng mốc đối soát. Bản xuất D1 chỉ chứa dữ liệu SQL. Phục hồi dữ liệu trong D1 cách ly và đối chiếu khóa ngoại, trạng thái bill, tổng tiền, sổ migration và khả năng đọc ảnh trước khi chuyển binding.
3. Nếu cần rollback, dừng ghi, xuất thêm trạng thái hiện tại và kiểm kê thay đổi phát sinh từ bookmark. Có thể rollback ứng dụng trước nếu schema còn tương thích. Chỉ khôi phục dữ liệu tại chỗ khi đã duyệt phương án xử lý các ghi sau bookmark. Sau khi phục hồi, chạy lại ca đăng nhập, đọc, ghi và truy xuất ảnh trước khi mở ghi.
