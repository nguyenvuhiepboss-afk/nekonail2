# Kiểm tra quyền Google Drive, 19/12/2026

- Đã xác định thư mục `neko nail/quan-ly-cua-hang`: ID `1WGnEjVTRuSRd8dO3S4isRlvwY5-6LoWq`, parent là thư mục `neko nail` ID `1DSpIJ069zS-qJRW4bwRqZIPemo1iu8th`. Kết nối Google Drive của Javis liệt kê được hai thư mục và nội dung thư mục đích hiện trống.
- Metadata Drive của thư mục đích trả `shared=false`, chỉ có quyền `owner` của chủ tài khoản. Metadata của thư mục cha cũng trả `shared=false`. Chưa thấy quyền `anyone`, domain hoặc người khác. Đây là kiểm tra quyền tại thời điểm đọc, không thay thế thử nghiệm bằng phiên ứng dụng.
- `functions/_middleware.ts:19-40` yêu cầu `BILL_IMAGE_BACKEND=drive`, `DRIVE_BILL_FOLDER_ID` cùng `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` trong môi trường Cloudflare; kho ảnh chỉ được gắn khi `ADMIN_PHASE2_DEMO=1`. Kết nối Drive của Javis không tự cấp các bí mật này cho Cloudflare. Repo không có giá trị bí mật tương ứng.
- `server/drive-images.ts:28-80,88-155` đổi refresh token thành access token ở máy chủ, xác minh ID, thư mục, metadata và checksum trước khi đọc ảnh. `server/images.ts:65-86` tra đúng cặp bill và ảnh, kiểm quyền Admin rồi mới lấy nội dung. Không cấp link Drive công khai.

## Quyền còn thiếu để nghiệm thu

1. Chưa xác minh OAuth client và refresh token của ứng dụng Cloudflare có quyền Drive tối thiểu để tạo, đọc tệp trong đúng thư mục này. Cần cấu hình bí mật máy chủ trên môi trường Preview và kiểm tra bằng ảnh giả qua API sau khi Preview hoạt động. Không đặt token ở biến công khai hoặc mã nguồn.
2. Chưa xác minh quyền tạo tệp bằng kết nối Javis. Lượt này chỉ đọc metadata, không tạo tệp thử trong Drive. Vì vậy không suy ra quyền ghi từ quyền `owner` của tài khoản kết nối.
3. Trước khi dùng Drive thật, kiểm tra ảnh giả của bill đúng có thể tải lên và xem lại, ảnh của bill khác hoặc người không có quyền bị từ chối, và ảnh vẫn riêng tư trong Drive.

## Cập nhật tích hợp, 19/12/2026

- Chưa thể đặt bí mật OAuth lên Cloudflare: kết nối Drive của Javis chỉ cho phép thao tác với Drive, không cung cấp `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET` hoặc `DRIVE_REFRESH_TOKEN` cho ứng dụng Pages. Không tạo hay suy đoán các giá trị này. Cấu hình Drive của Preview vì vậy chưa hoàn tất và chưa thử tải ảnh thật.
- Khi có Pages Preview và bộ OAuth dành riêng cho ứng dụng, đặt `BILL_IMAGE_BACKEND=drive` và `DRIVE_BILL_FOLDER_ID` vào biến môi trường Preview, ba giá trị OAuth vào Cloudflare Secrets của riêng Preview. Chỉ cấp quyền đọc và tạo tệp cần thiết trong thư mục đã xác minh; không mở chia sẻ công khai. Kiểm tra OAuth thực tế có quyền tới đúng thư mục trước khi bật luồng ảnh. Không ghi các giá trị bí mật vào repo hoặc log.
- Đã sửa `server/drive-images.ts` để lần đổi access token lỗi tạm thời không bị lưu vĩnh viễn trong bộ nhớ. Ca kiểm thử đỏ trước sửa, xanh sau sửa. Toàn bộ 46/46 kiểm thử, build và `npm audit --audit-level=high` đạt; repo không có lệnh lint.
