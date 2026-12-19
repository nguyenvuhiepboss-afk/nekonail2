# Backend đợt 3

Xem [OpenAPI đợt 3](api-phase3.openapi.yaml). Bản thử tiếp tục dùng `ADMIN_PHASE2_DEMO=1` để mở API nghiệp vụ. Mọi tuyến yêu cầu Admin hoạt động. Phản hồi JSON bọc trong `{data}`, thao tác ghi cần `Idempotency-Key` và cùng nguồn.

| Tuyến | Dữ liệu |
| --- | --- |
| GET /api/customers?q=&limit=&cursor= | Trang khách theo ID, gồm id, fullName, phoneRaw, phoneNormalized, latestSource, latestAppointmentStatus, visitCount, totalVnd, lastVisitDate, latestStaffName |
| GET /api/customers/{id}?limit=&appointmentsCursor=&billsCursor=&cancellationsCursor= | customer, appointments, bills, cancellations, counts và nextCursors. Ba danh sách có con trỏ riêng; counts và nextCursors đều có khóa appointments, bills, cancellations. Mục hủy là {kind: 'appointment', appointment, cancelledAt} hoặc {kind: 'bill', bill, cancelledAt, reason}. |
| GET /api/reports/revenue?from=&to=&staffId= | approvedCount, revenueVnd, cashVnd, bankTransferVnd |
| GET /api/reports/payroll?from=&to=&staffId=&limit=&cursor= | items gồm id và staffId (cùng giá trị), staffName, rateBp (hiển thị cuối kỳ), billCount, baseVnd, commissionVnd, penaltyVnd, netVnd. Trang có nextCursor và tổng toàn bộ gồm billCount, netVnd. |
| GET hoặc PATCH /api/store | PATCH gửi trường cần đổi. Trả id, name, address, openTime, closeTime, timezone. |
| GET /api/users?limit=&cursor= | Trang User gồm commissionRateBp và commissionEffectiveFrom (null khi chưa có mốc). |
| POST /api/users | fullName, email, role → User. Tạo hồ sơ nội bộ. Admin được cấp thông tin đăng nhập ngoài luồng qua D1. |
| PATCH /api/users/{id} | role, isActive (ít nhất một trường) → User. Không hạ/khóa Admin hoạt động cuối. |
| POST /api/users/{id}/commissions | rateBp và effectiveFrom (YYYY-MM-DD) → id, staffId, rateBp, effectiveFrom. Từ ngày nghiệp vụ hiện tại trở đi, duy nhất theo người và ngày. |

`limit` 1–100, mặc định 50. Phân trang gửi lại chuỗi con trỏ của máy chủ. Kỳ luôn gồm hai đầu. Lương thử chỉ nhận một ngày hoặc trọn tháng dương lịch. API chưa mở cho Staff.

## Quy tắc tính thử

- Doanh thu, số lần làm và hoa hồng tính trên bill đã duyệt theo ngày nghiệp vụ Việt Nam, kể cả khi duyệt sau vài ngày. Cọc đã nằm trong tổng bill thử. Tiền mặt và chuyển khoản là phân loại tổng bill. Nhân viên gần nhất lấy từ bill có hiệu lực mới nhất, gồm bill đang chờ. Nguồn và nhãn hủy lấy từ lịch gần nhất kể cả lịch hủy.
- Hoa hồng dùng mức có hiệu lực vào ngày từng bill, làm tròn nửa đồng lên từng bill bằng số nguyên. Tỷ lệ hiển thị trong bảng lương là tỷ lệ ở cuối kỳ. Tài khoản chưa có mốc dùng 0 điểm cơ bản. Mức cùng ngày hiệu lực trả `COMMISSION_CONFLICT`; gửi lại cùng yêu cầu đã nhận sẽ trả kết quả cũ. Cột mốc áp dụng không hỗ trợ ghi lùi ngày.
- Lương tháng mẫu lấy mức tháng tại cuối kỳ. Nếu cuối kỳ dùng công ngày, cộng mức ngày hiệu lực của mỗi ngày có ít nhất một bill đã duyệt, tối đa một lần mỗi ngày. Báo cáo ngày dùng công ngày của ngày có bill duyệt và không phân bổ lương tháng. Trừ các khoản phạt có ngày thuộc kỳ đúng một lần. Chưa có chấm công, khóa kỳ hoặc tuyến chỉnh lương cơ bản và khoản phạt. Các giá trị thử chỉ phục vụ đối soát trước khi chốt nghiệp vụ.
- Tạo hồ sơ cấp quyền nội bộ. Xem [quy trình cấp thông tin đăng nhập cho Admin](backend.md#khởi-tạo-và-đổi-mật-khẩu-admin). D1 khóa thao tác bỏ Admin hoạt động cuối, kể cả hai yêu cầu đồng thời. Lưu nhật ký, khóa yêu cầu và thay đổi trong cùng giao dịch. API trả `X-Request-ID`. Ghi cùng nguồn, giới hạn 120 yêu cầu ghi mỗi Admin mỗi phút và trả `Retry-After` với 429. [Giao dịch D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/)

## Chạy thử và đối soát

1. Dùng Node 22, chạy `npm ci`, `npm test` và `npm run build` từ `apps/admin/`. Áp dụng hai migration hiện có, nạp `fixtures/admin-demo.sql` rồi nạp [fixture bổ sung đợt 3](../fixtures/admin-phase3-demo.sql) vào D1 thử. Ví dụ chạy `npx --yes wrangler@4.176.0 d1 execute nekonail-admin-local --local --config wrangler.local.jsonc --file fixtures/admin-phase3-demo.sql` với tên D1 thực dùng trong cấu hình. [Hướng dẫn D1](d1.md)
2. Chạy bản build theo [hướng dẫn phiên](backend.md) và [cấu hình kho ảnh thử](backend-phase2.md). Gắn cờ `ADMIN_PHASE2_DEMO=1` ở máy chủ, dùng D1 thử và kho R2 riêng tư. Đợt 3 dùng lại schema đã triển khai, nên có thể quay lại bản đợt 2 với cùng D1. Để thử sau nâng cấp, giữ nguyên dữ liệu lưu từ đợt 2 khi chạy bộ đối soát.
3. Doanh thu 30/11–06/12 là 500.000đ chuyển khoản từ một bill ngày 30/11 duyệt 02/12. Doanh thu tháng 12 là 420.003đ từ hai bill, gồm 410.000đ tiền mặt và 10.003đ chuyển khoản. Bill chờ 280.000đ và bill hủy 190.000đ đều nằm ngoài doanh thu.
4. Đặt mức cho Linh là 50% từ 20/12 để đối soát. Tháng 12 lương cơ bản 7.500.000đ, hoa hồng 56.252đ (51.250đ ngày 19 và 5.002đ ngày 20), phạt 10.000đ, tổng 7.546.252đ. Báo cáo riêng 20/12 có hoa hồng 5.002đ, phạt 10.000đ, tổng âm 4.998đ theo giả định chưa phân bổ lương tháng. Đọc tất cả trang của bảng lương phải khớp tổng toàn kỳ.

## Ảnh bill và phần cần xác nhận

- D1 tra cặp ID bill và ảnh cùng quyền Admin hoạt động trước khi gọi kho. R2 thử đóng vai trò thư mục riêng của từng môi trường. D1 lưu ID đối tượng trước khi tải. Nếu phản hồi gián đoạn, gửi lại cùng khóa và nội dung để đối chiếu đối tượng, bill, ảnh, MIME, kích thước và digest. Nếu kho trả sai metadata, lưu trạng thái lỗi, trả `DRIVE_DENIED` và giữ bill. Ảnh thiếu trả `IMAGE_MISSING`. Nội dung trả qua API với `private, no-store`. Kiểm thử bao gồm thiếu phiên, Staff, Admin bị khóa, ảnh của bill khác, sai metadata và phục hồi hai ảnh qua khởi động lại.
- Cần chọn My Drive với OAuth phạm vi `drive.file` hoặc bộ nhớ dùng chung Workspace với tài khoản dịch vụ, chỉ định thư mục thử, cấp quyền và kiểm tra quyền kế thừa. Google Drive thật, phát hành token, ID do Drive cấp trước, đối chiếu thư mục và phục hồi bản sao Drive còn chờ nghiệm thu. Chốt số ảnh, ảnh bắt buộc, hạn lưu và người quản lý kho. Preview thật, Access/IdP/MFA, D1 từ xa và bàn phím Safari iPhone còn chờ kiểm tra.
- Chờ xác nhận doanh thu, công ngày/lương tháng, làm tròn, khóa kỳ và xử lý điều chỉnh sau chốt. Chờ chốt cọc, hoàn/mất cọc, thanh toán khác phương thức và sổ thực thu, khách thiếu/dùng chung SĐT, số bill mỗi lịch, hủy và thay bill, phạm vi lịch của Staff và kế hoạch dữ liệu cũ. Xuất CSV và phát hành ngoài phạm vi đợt này.

## Kết quả chạy trong worktree

- Build với cả hai kiểm tra kiểu và 40 ca kiểm thử Node đạt. Repo chưa khai báo script lint. Mã backend, bộ thử, fixture và tài liệu đều nằm trong `apps/admin/`.
- Miniflare 5 với D1/R2 cục bộ xác nhận doanh thu tháng, tổng lương, phân trang lịch sử hủy, mốc hoa hồng, trạng thái khóa tài khoản, hai lượt duyệt đồng thời và hai ảnh còn đọc được qua khởi động lại. Kiểm tra khóa ngoại đạt. Môi trường dùng danh tính giả và dữ liệu tổng hợp.
