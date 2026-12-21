# Backend đợt 2

Các đường dẫn đợt 2 nằm trong [OpenAPI đợt 2](api-phase2.openapi.yaml) và [hợp đồng chung](api.md) và được mở trong Pages với `ADMIN_PHASE2_DEMO=1` trên môi trường dùng dữ liệu giả. Mọi thao tác ghi cần `Idempotency-Key` ổn định và phiên Admin cùng nguồn.

- Lịch trả thêm `revision` (bắt đầu từ 1). Gửi `revision` khi sửa hoặc hủy để phát hiện dữ liệu đã đổi. `GET /api/appointments/{id}` đọc lại lịch theo ID. Tạo lịch cùng số điện thoại được lưu ngay với tên đã nhập. Chạy migration `0009_appointment_booking_name.sql` trước khi triển khai máy chủ đọc và ghi lịch. Khi đã phát sinh lịch khác tên trên cùng số, các bản máy chủ dùng để quay lui phải giữ điều kiện lọc hồ sơ để tránh hiển thị lịch hoặc bill cho nhầm người.
- `GET /api/staff` trả `{items:[{id,fullName}]}` để chọn người làm. `POST /api/bills` cấp ID ảnh cho `uploadKeys` theo thứ tự. `PUT /api/bills/{billId}/images/{imageId}` gửi JPEG/WebP nhị phân và khóa ổn định, có thể dùng chính `uploadKey`. Xem ảnh bằng GET qua cùng đường dẫn.
- `GET /api/today` trả các số liệu trong hợp đồng cùng `upcomingAppointments`. `pendingBills` lấy tối đa 50 bill mới nhất từ mọi ngày. Để duyệt hết dùng danh sách phân trang `GET /api/bills?status=pending` và bộ lọc đang chọn.

## Chạy thử và kiểm tra

1. Từ `apps/admin/`, chạy `npm ci`, `npm test` và `npm run build` với Node 22. Áp dụng các migration theo [D1 cục bộ](d1.md) trước khi chạy bản build.
2. Preview cần tài khoản Admin và D1 thử riêng theo [hướng dẫn đăng nhập](backend.md). Gắn bucket R2 riêng tư dùng cho dữ liệu mẫu với binding `PREVIEW_BILL_IMAGES` trong đúng môi trường. Khi chạy Pages cục bộ, thêm `--binding ADMIN_PHASE2_DEMO=1 --r2 PREVIEW_BILL_IMAGES=neko-admin-preview-images` vào lệnh trong hướng dẫn đăng nhập. Dùng dữ liệu tổng hợp và tài khoản thử đã được cấp quyền. Ảnh `i1` từ fixture đợt 1 là tham chiếu giả cố ý thiếu nội dung, dùng lịch `a3` hoặc tạo lịch mới để thử tải ảnh hoàn chỉnh. [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
3. Tạo bill với hai khóa ảnh, tải ảnh thứ nhất, gián đoạn ảnh thứ hai, tải lại chi tiết và gửi lại cùng tệp/khóa. Giới hạn thử tối đa 5 ảnh mỗi bill, 5.000.000 byte mỗi ảnh và cạnh tối đa 1600 px. Canvas của frontend bỏ siêu dữ liệu. API kiểm tra khung ảnh và từ chối phân đoạn chứa siêu dữ liệu. Nếu tệp gốc của một ảnh đã giữ chỗ không thể phục hồi, thao tác hủy bill mẫu và lập bill thay thế giữ lịch sử. API chưa có thao tác gỡ riêng một ảnh đã giữ chỗ.
4. Nếu nhận `429`, tôn trọng `Retry-After`. Với mất mạng hoặc `503`, thử lại có giới hạn với cùng dữ liệu và khóa. Yêu cầu trùng trả bản ghi hiện tại của cùng ID, kể cả khi trạng thái đã đổi từ lúc ghi. `409` yêu cầu tải lại dữ liệu hoặc sửa đầu vào theo mã lỗi.

## Toàn vẹn và vận hành

- `0002_admin_workflows.sql` mở rộng bảng lịch và ảnh. Hàng cũ bắt đầu ở revision 1. Các cập nhật nghiệp vụ, khóa yêu cầu và audit đi trong một D1 batch. Khi không đổi nội dung lịch, lưu khóa yêu cầu và giữ nguyên revision. Bill và lịch hủy giữ lại lịch sử. Áp dụng migration trước khi chạy bản build mới. Có thể quay lại bản ứng dụng đợt 1 trên schema đã mở rộng. [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/)
- API chỉ bật nghiệp vụ thử khi có cờ máy chủ nói trên. D1 kiểm quyền Admin mỗi yêu cầu và giới hạn mỗi người 120 yêu cầu ghi mỗi phút. Mọi ghi cần cùng nguồn. DTO ảnh không chứa ID kho, digest hoặc token. R2 ghi có điều kiện và đối chiếu ID ảnh, bill, MIME, kích thước và digest. D1 giữ ID kho thử trước khi ghi nội dung. Sau ghi thành công, cập nhật ready và audit trong cùng giao dịch. Khi bill bị hủy trong lúc ảnh đang tải, tệp có thể còn trong kho thử để đối soát, lịch sử giữ nguyên.
- Hôm nay dùng múi giờ Việt Nam. Doanh thu mẫu tính trên bill đã duyệt theo ngày nghiệp vụ, kể cả duyệt muộn. Tiền cọc chỉ là giá trị lịch hẹn. Kiểm thử từ chối bill mẫu có cọc vượt tổng, áp dụng một bill hiệu lực mỗi lịch và cho Admin hủy có lý do để tạo bill thay thế trong Preview. Danh sách chọn người làm gồm mọi tài khoản đang hoạt động, kể cả Admin nếu trực tiếp thực hiện dịch vụ.
- API trả `X-Request-ID` để đối chiếu với sự kiện audit hoặc log lỗi hạ tầng. Khi có Preview thật, theo dõi 429/503, thời gian tải, số ảnh chờ/lỗi và tuổi ảnh giữ chỗ. Theo dõi riêng ảnh thiếu nội dung và tệp chưa được đối chiếu sau gián đoạn.

## Bằng chứng và phần chờ

- Build và 32/32 kiểm thử đạt tại thời điểm bàn giao backend, gồm 12 ca mới. Repo chưa có script lint. Wrangler 4.176.0 áp dụng cả hai migration cục bộ và Pages trả 401 cho trang, tệp JS, Hôm nay và ảnh bill khi thiếu phiên.

- Bộ kiểm thử trong `server/phase2.test.mjs` chạy qua handler API, tổng hợp D1 bằng SQLite và kho ảnh thử có chèn lỗi. Kiểm tra trùng khóa, xác nhận tên khách, phiên bản lịch, rollback khi audit lỗi, quyền ảnh, kích thước và chữ ký tệp, đồng thời hủy lịch và lập bill, hai Admin duyệt một bill, giao ngày Việt Nam, bộ lọc, giới hạn ghi và mất phản hồi sau khi kho đã nhận ảnh.
- Chạy thêm bằng Miniflare 5 với D1/R2 cục bộ và danh tính thử. Áp dụng migration 0002 sau fixture 0001, lưu và duyệt bill có hai ảnh, đồng thời duyệt từ hai phiên, khởi động lại runtime, kiểm byte ảnh đã tải, doanh thu 500.000đ và khóa ngoại. Đây là xác nhận lưu bền cục bộ. Preview, IdP/MFA và phiên Access thật còn chờ tài nguyên thử tương ứng.
- Google Drive còn chờ chọn My Drive với OAuth hay Shared Drive với tài khoản dịch vụ, thư mục thử, cấp quyền tối thiểu, chính sách ảnh bắt buộc và hạn lưu. Khi tích hợp, cần adapter cấp trước ID Drive, đối chiếu ID, thư mục và metadata khi thử lại, kiểm tra trường hợp Drive nhận nội dung trước lúc D1 ghi ready. Các luồng ảnh hiện tại chỉ dùng kho giả R2 do API truy cập.
- Chờ chốt doanh thu, cách tính/làm tròn/khóa lương, tiền cọc/hoàn/mất cọc và thanh toán khác phương thức, sổ thực thu, khách thiếu hoặc dùng chung số, số bill mỗi lịch, hủy/thay bill và phạm vi Staff. Báo cáo, Khách hàng, Lương và quản trị tài khoản thuộc đợt 3.
