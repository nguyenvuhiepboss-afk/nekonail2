# Hợp đồng API Admin v1

Quy ước để React dùng chung bộ dữ liệu giả và Pages Functions. Xem [OpenAPI đợt nền](api-foundation.openapi.yaml) cho các tuyến nghiệp vụ, [OpenAPI xác thực](api-auth.openapi.yaml) cho đăng nhập và đăng xuất, và [hướng dẫn kiểm thử phiên](backend.md).

React → /api cùng nguồn → kiểm tra phiên và quyền → D1. Ảnh đi qua API máy chủ. Bản thử dùng R2 riêng hoặc chọn Drive qua BILL_IMAGE_BACKEND=drive. Khi chọn Drive mà thiếu cấu hình, máy chủ không chuyển sang R2. Quyền Drive thật còn chờ xác nhận. D1 giữ quan hệ và trạng thái để có thể tiếp tục khi mạng gián đoạn.

## Kiểu truyền

JSON camelCase. Id là chuỗi bất biến, date là YYYY-MM-DD tại Asia/Ho_Chi_Minh, time là HH:mm, At là ISO UTC do máy chủ cấp. Vnd là số nguyên đồng, không gửi chuỗi đã định dạng. Bp là số nguyên 0-10000 bước 50. Dấu ? chỉ trường có thể bỏ khi gửi. Mọi bản ghi có id.

- User gồm fullName, email (chuỗi), role (admin|staff), isActive (boolean).
- Customer gồm fullName, phoneRaw, phoneNormalized (chuỗi). Chuẩn hóa +84 về 0 và bỏ khoảng trắng để dùng chung một hồ sơ theo số. Lượt tạo lịch mới đặt tên hồ sơ theo tên vừa nhập. Khi sửa tên trên lịch, tên hồ sơ được cập nhật nếu hồ sơ chỉ có lịch đó. Nếu gửi customerId thì ID đó phải khớp với số điện thoại.
- Appointment gồm customerId, appointmentDate, appointmentTime, source (ads|organic|walk_in tương ứng Quảng cáo|Tự nhiên|Vãng lai), depositVnd (>=0), status (active|cancelled), billId và staffId (đều null nếu chưa có bill hiệu lực). Hai ID cuối suy từ bill, không ghi vào lịch.
- Bill gồm billCode (chuỗi do DB cấp), appointmentId, staffId (User.id), businessDate, totalAmountVnd (>0), paymentMethod (bank_transfer|cash), status (pending|approved|cancelled), createdAt, approvedAt và approvedBy (null trước duyệt), images (Image[]). Danh sách lịch và bill kèm customer {id,fullName,phoneRaw} và staffName (chuỗi hoặc null). customer.fullName là tên đã lưu ở lượt đặt lịch, kể cả sau khi hồ sơ đổi tên.
- Image gồm billId, uploadKey (chuỗi duy nhất), sortOrder (số nguyên từ 0), state (uploading|ready|failed). Không trả thông tin kho lưu trữ.

## Đường dẫn sau /api

Thành công 200, tạo mới 201, bọc trong {data}. Danh sách trả data={items,nextCursor}, con trỏ cuối null. Nhận cursor và limit (1-100, mặc định 50). Sắp xếp mới trước, phân định bằng id. UI đảo thứ tự lịch để ngày mới ở đáy. Bộ lọc from,to bao gồm hai đầu, tuần thứ hai đến chủ nhật, bỏ cả hai cho mọi ngày khi lọc lịch và bill. Hai báo cáo bắt buộc có cả from và to.

| Phương thức và đường dẫn | Đầu vào | data |
|---|---|---|
| GET /me | phiên | User |
| GET /staff | phiên Admin | {items:[{id,fullName}]} tài khoản hoạt động để chọn khi ghi bill, không phân trang |
| GET /today | ngày máy chủ | {date,revenueVnd,approvedCount,activeCount,upcomingCount,pendingCount,pendingBills:Bill[]} chờ trên mọi ngày |
| GET /appointments | from,to,q? tên hoặc số | trang Appointment đang hoạt động |
| POST /appointments | fullName,phoneRaw,customerId?,appointmentDate,appointmentTime,source,depositVnd | Appointment |
| PATCH /appointments/{id} | revision?,fullName?,appointmentDate?,appointmentTime?,depositVnd?,source?,phoneRaw? | Appointment |
| POST /appointments/{id}/cancel | {} | Appointment |
| GET /bills | from,to,status? (all,pending,approved),staffId? | trang Bill kèm count,totalVnd toàn bộ kết quả lọc, loại bill hủy |
| GET /bills/{id} | | Bill |
| POST /bills | appointmentId,staffId,businessDate,totalAmountVnd,paymentMethod,uploadKeys? (0-5 chuỗi khác nhau, theo thứ tự trong bản thử) | Bill pending kèm các Image |
| POST /bills/{id}/approve | {} | Bill |
| POST /bills/{id}/cancel | reason (chuỗi bắt buộc) | Bill |
| POST /bills/{id}/images | `{uploadKey}`. Admin hoặc nhân viên phụ trách thêm một mục ảnh vào bill `pending`, tối đa 5 ảnh | Bill kèm mục ảnh mới, dùng ID của mục đó để tải tệp qua PUT |
| PUT hoặc GET /bills/{billId}/images/{imageId} | PUT gửi nhị phân JPEG/WebP tối đa 5.000.000 byte mỗi ảnh trong bản thử | PUT trả Image, GET trả luồng ảnh trực tiếp |
| GET /customers | q? | trang Customer kèm latestSource,visitCount,totalVnd |
| GET /customers/{id} | | {customer,appointments,bills,cancellations} theo ID, tách lịch hủy |
| GET /reports/revenue | from,to,staffId? | {approvedCount,revenueVnd,cashVnd,bankTransferVnd} |
| GET /reports/payroll | from,to,staffId? | một ngày hoặc trọn một tháng, trang {id,staffId,staffName,rateBp,billCount,baseVnd,commissionVnd,penaltyVnd,netVnd} kèm billCount và netVnd trên mọi trang cùng bộ lọc |
| GET hoặc PATCH /store | PATCH gửi trường thay đổi | {id,name,address,openTime,closeTime,timezone} |
| GET hoặc POST /users | POST fullName,email,role | trang User hoặc User |
| PATCH /users/{id} | role?,isActive? | User |
| POST /users/{id}/commissions | rateBp,effectiveFrom (date) | {id,staffId,rateBp,effectiveFrom} |
| GET /audit-history | category? (all,appointment,bill,settings), cursor?, limit? | trang sự kiện {id,action,actorName,createdAt,entityId,entityLabel,customerPhone,changes} |
| GET /bills.csv | from,to,status,staffId tùy chọn | CSV UTF-8 có BOM |
| GET /customers.csv | q tối đa 200 ký tự | CSV UTF-8 có BOM |

Trong báo cáo lương, id và staffId cùng trỏ tới User.id. rateBp là tỷ lệ cuối kỳ để hiển thị. Giao diện dùng commissionVnd máy chủ trả về để giữ đúng các lần thay đổi tỷ lệ trong kỳ.

Hai tuyến CSV dành cho Admin hoạt động khi bật phase2. Chỉ nhận các tham số đã liệt kê, mỗi tham số tối đa một lần. Ghi nhật ký trước khi trả tệp. Quá 1.000 dòng dữ liệu trả 422 EXPORT_TOO_LARGE, giao diện yêu cầu thu hẹp bộ lọc. Không trả tệp một phần.

Lịch sử chỉnh sửa dành cho Admin đang hoạt động khi bật phase2. Thay đổi liệt kê theo `{field,before,after}`, mới nhất trước và phân định theo ID khi trùng thời điểm. Bản ghi trước migration `0008_admin_audit_history.sql` giữ thông tin sự kiện gốc. Nếu bản cũ thiếu dữ liệu trước và sau thì `changes` rỗng. Với sự kiện lịch hẹn, máy chủ tra tên lưu trên từng lịch và số điện thoại chuẩn hóa của hồ sơ khách lúc đọc, kể cả khi lịch đã hủy. Hai giá trị này lần lượt vào `entityLabel` và `customerPhone`. `customerPhone` là `null` ở các sự kiện khác hoặc khi thiếu hồ sơ liên kết. Nhật ký lưu thay đổi theo danh sách trường cho phép, bỏ qua thông tin liên hệ của khách, lý do hủy viết tự do và thông tin kho ảnh.

Tra kiểu chi tiết theo api-foundation.openapi.yaml (đọc), api-phase2.openapi.yaml (lịch, bill, ảnh, nhân viên, Hôm nay) và api-phase3.openapi.yaml (khách, báo cáo, thiết lập). Hai tuyến CSV được mô tả trong api-phase4.openapi.yaml.

## Bất biến và lỗi

- Mọi thao tác ghi gửi Idempotency-Key ổn định. Cùng người, thao tác, đích, khóa và nội dung trả lại kết quả cũ. Khác nội dung trả 409 KEY_REUSED. Ghi khóa, thay đổi và audit nguyên tử. Chỉ ghi audit khi chuyển trạng thái thành công.
- Thử nghiệm dùng chỉ mục duy nhất một bill chưa hủy mỗi lịch. Tạo trên lịch active, chặn sửa/hủy lịch có bill hiệu lực, duyệt có điều kiện từ pending. Trả 409 BILL_EXISTS kèm billId hợp lệ hoặc STATE_CHANGED, tải lại bản ghi. Sau ghi làm mới lịch, hôm nay, bill, khách và báo cáo. Duyệt tuần tự theo danh sách ID đã lọc, bỏ qua mục đã xử lý.
- Kiểm tra từng cặp bill và ảnh, chữ ký, kích thước và số lượng. Lưu ID Drive sinh trước vào D1 trước khi gửi. Nếu mất phản hồi đối chiếu ID, thư mục và metadata trước khi thử lại cùng ảnh. Chặn duyệt khi ảnh chưa ready. Giữ bill khi ảnh lỗi.
- Lỗi {error:{code,message,requestId,fields?,customerId?,billId?}}. fields ánh xạ tên trường sang thông báo. 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND hoặc IMAGE_MISSING, 409 như trên, 413 TOO_LARGE, 415 INVALID_IMAGE, 422 VALIDATION, 429 RATE_LIMITED, 502 DRIVE_DENIED, 503 UNAVAILABLE. Chỉ thử lại tự động có giới hạn khi mất mạng, 429 hoặc 503.
- Mặc định chỉ Admin hoạt động. Xác minh danh tính và tra quyền mỗi yêu cầu, bảo vệ cả preview. Không khóa/hạ quyền Admin cuối. Staff tắt đến khi chốt phạm vi, khi thử quyền riêng chỉ ghi/xem bill và ảnh của chính mình theo phiên, không duyệt, hủy, xuất, xem tổng, khách, lương hay cấu hình. Kiểm tra nguồn và CSRF, private, no-store cho dữ liệu và ảnh. Xóa trạng thái khi đổi phiên.

## Dữ liệu giả dùng chung

Hai khách c1,c2 cùng tên Mẫu, khác số. Lịch a1,a2 của c1 cùng ngày, a3 của c2, a4 đã hủy của c2. Bill b1 trên a1 do u1 Linh làm đã duyệt, b2 trên a2 do u2 Mai làm chờ với hai ảnh i1,i2, b3 trên a3 đã hủy. NV lần lượt L,M,trống. Dùng số và ảnh tổng hợp trong môi trường thử. Giá trị và kết quả đối soát dùng bộ ca nội bộ V2 mục 7. Không nạp fixture vào production.

## Điều kiện nghiệm thu

1. Preview giới hạn truy cập, tách D1 thử và chạy migration. Build đạt, đối chiếu năm màn hình ở 320/360/390/430 px và desktop. Thử phiên thiếu, bị khóa, Admin và hai tài khoản Staff. Không dùng mock để kết luận quyền thật đạt.
2. Kiểm tra nhập nhanh giờ và tiền, tìm, sửa, hủy, lưu kép, tải lại, lọc và duyệt liên tiếp từ Hôm nay. Hai máy cùng duyệt chỉ sinh một sự kiện. Hủy lịch đồng thời tạo bill không phá bất biến. Ngắt sau ảnh đầu và sau khi Drive nhận nhưng D1 chưa ghi, thử lại phải còn đúng một bill và hai ảnh. Thử quyền chéo cả ảnh và CSV.
3. Đối chiếu tổng theo bộ ca mục 7, trùng tên, +84 và 0, lịch sử hủy, giao ngày, tuần qua tháng, duyệt muộn, đổi tỷ lệ giữa kỳ, khóa tài khoản và đổi phiên. Đánh dấu giả định mục 6 chưa duyệt.
4. Rà mã độc lập, thử Android, PWA và bàn phím Safari iPhone thật tại ghi lịch, sửa lịch và ghi bill. Ghi thiết bị, phiên bản, commit, kết quả, lỗi và phương án quay lại. Phục hồi D1 và ảnh ở môi trường cách ly, kiểm số lượng, tổng và liên kết. Chỉ phát hành khi được phép.

## Tài liệu liên quan (đề xuất chưa triển khai)

- [Thiết kế kỹ thuật tích hợp MCP (ADR-001)](mcp-design.md): kiến trúc điểm cuối `/mcp` Streamable HTTP không trạng thái, tách biệt hoàn toàn khỏi cookie `__Host-neko_admin`, danh sách scope/tool/resource và lộ trình triển khai. Chưa triển khai mã nguồn.
