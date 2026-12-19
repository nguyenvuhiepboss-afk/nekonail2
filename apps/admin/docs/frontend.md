# Bàn giao giao diện Neko Nail Admin

Chạy hai lệnh sau từ thư mục gốc của repo.

```sh
npm ci --prefix apps/admin
npm run dev --prefix apps/admin
```

Vite in địa chỉ xem thử trong terminal. Lệnh `dev` mở bản mẫu với dữ liệu tổng hợp và thao tác ghi trong bộ nhớ.

Để tạo bản đợt 1 kết nối API, chạy `npm run build --prefix apps/admin`. Dùng thư mục `dist/` với Pages Functions và phiên Admin trên cùng hostname theo [hướng dẫn Preview](backend.md#cấu-hình-và-nghiệm-thu-preview-thật). Vite Preview chỉ phục vụ tệp tĩnh. Muốn kiểm thử phiên và dữ liệu thật cần Pages Functions, D1 thử và một tài khoản Admin thử được cấp trước.

## Đọc dữ liệu và phiên Admin

- `src/AccessWorkspace.tsx` kiểm tra `GET /api/me` trước khi mở ứng dụng. Khi phiên hết hạn, nút **Đăng nhập** mở trang `/login`. Khi API trả 403, cần tài khoản có quyền Admin đang hoạt động. **Đăng xuất** trong Cài đặt xóa giao diện, gọi `POST /api/auth/logout` rồi mở `/login` sau khi D1 thu hồi phiên. Quay lại thẻ hoặc khôi phục từ lịch sử trình duyệt sẽ kiểm tra lại phiên. [Hợp đồng xác thực](api-auth.openapi.yaml)
- `/login` phục vụ biểu mẫu HTML cùng nguồn, dùng được bằng bàn phím và trình quản lý mật khẩu. **Cài đặt → Đổi mật khẩu** gọi `POST /api/auth/password` với mật khẩu hiện tại và mật khẩu mới. Khi đổi thành công, D1 thu hồi mọi phiên của Admin và ứng dụng yêu cầu đăng nhập lại. Phiên dùng cookie HttpOnly. Tham khảo [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#require-current-credentials-for-sensitive-account-changes).
- `src/adminApi.ts` tải các trang lịch đang giữ và bill chờ hoặc đã duyệt, dùng ID làm khóa liên kết. Hôm nay, Lịch hẹn, Bill và các số liệu đọc trong Báo cáo lấy từ tập dữ liệu này. Chi tiết bill lấy riêng theo ID, có trạng thái tải, thử lại và thông báo bill không khả dụng. Lỗi máy chủ hiển thị mã yêu cầu nếu API trả mã.
- `src/{App,Bills,Calendar,Home,Reports,Settings,ui}.tsx` dùng chung bố cục giữa hai chế độ. Bản API hiển thị tài khoản hiện tại. Báo cáo tạm tính trên các bill đã duyệt, lịch sử khách chỉ gồm dữ liệu API đợt 1. Phiên đợt 1 tải các trang trước khi mở màn hình để bộ lọc và tổng theo kỳ dùng toàn bộ kết quả. Cần đo lại với dữ liệu lớn khi hoàn thiện API nghiệp vụ.
- `src/{main,DemoWorkspace}.tsx` và `src/useDemo.ts` tách dữ liệu mẫu khỏi bản build API. Các thao tác ghi, duyệt, tài khoản, hoa hồng và ảnh mẫu chỉ có trong chế độ demo. Bản API hiển thị số ảnh từ metadata, chờ API máy chủ để mở ảnh.

## Tệp frontend

- `src/App.tsx` và `src/{Home,Calendar,Bills,Reports,Settings}.tsx` dựng điều hướng, năm màn hình và hộp thoại theo mẫu.
- `src/model.ts` và `src/useDemo.ts` mô phỏng trường dữ liệu, đơn vị và liên kết ID theo [hợp đồng API](api.md). Dữ liệu khởi tạo bám ngày hiện tại tại Việt Nam. Hai khách cùng tên có SĐT giả khác nhau. Kỳ hôm nay bắt đầu với bill đã duyệt 500.000đ, bill chờ 300.000đ và bill hủy 200.000đ. Có thêm một bill chờ ngày trước để thử duyệt liên tiếp.
- `src/ui.tsx`, `src/Icons.tsx`, `src/styles.css` và `index.html` chứa phần dùng chung, trường nhập nhanh, xử lý vùng nhìn khi mở bàn phím và bố cục responsive.
- `src/fonts/` chứa Playfair Display và Plus Jakarta Sans WOFF2, gồm bộ chữ tiếng Việt và giấy phép OFL. Hai ảnh WebP hóa đơn tổng hợp nằm trong `src/demo-assets/`. Ảnh chọn trên thiết bị được xem trước bằng URL tạm trong phiên.

## Kiểm tra

- `npm run build` thành công. Bản thử dùng React, TypeScript và Vite từ khung có sẵn.
- Playwright Chromium kiểm tra tràn ngang ở 320, 360, 375, 390 và 430 px, chế độ ngang 844×390 và desktop 1280×900. Đã chạy luồng ghi, sửa và hủy lịch, nhập giờ và tiền, ảnh xem trước, cột NV, trước/tiếp và duyệt bill, doanh thu sau duyệt, tách hồ sơ hai khách cùng tên và tạo tài khoản mẫu.
- Đối chiếu ảnh chụp năm màn hình mẫu và React ở 390 px. Tiêu đề và thanh điều hướng dưới khớp. Bản React dùng số liệu tổng hợp theo ngày Việt Nam hiện tại và phần mô tả Bill theo nghiệp vụ ghi tổng tiền.
- Kiểm tra thu nhỏ viewport khi nhập Tổng tiền và khoảng cách giữa nút nổi với nút ghi lịch. Kiểm tra ngày tháng gồm giá trị nhập dở, tháng nhuận, tuần qua năm và giao ngày giờ Việt Nam.
- axe-core trên Chromium ở 320 px qua các kiểm tra tự động thuộc nhóm WCAG 2.0 và 2.1 A/AA trong năm màn hình, hai tab phụ của Báo cáo và hộp thoại Tạo tài khoản. Chạy lại sau khi ghép API và giữ nguyên kết quả ở chế độ mẫu.

- Bản build API qua Playwright Chromium ở 320, 360, 390, 430 và 1280 px với dữ liệu D1 tổng hợp qua trình xử lý API, mô phỏng phiên ở biên kiểm thử. Đã kiểm tra phân trang, chi tiết bill, 401, 403, 404, 503, chuyển hướng Access, đăng xuất, phục hồi từ lịch sử và thử lại.
- axe-core không ghi nhận vi phạm trong các kiểm tra tự động A/AA đã chạy cho bản API ở 320 px, gồm năm màn hình và hai trạng thái yêu cầu đăng nhập hoặc quyền Admin.
- `npm test` đạt 18/18, gồm 14 ca backend và 4 ca cho client API. `npm run build` đạt kiểm tra TypeScript và đóng gói Vite. `npm run lint` báo chưa có script lint. `git diff --check` đạt.

## Phạm vi còn lại

- Tải lại trang demo đặt lại dữ liệu giả và xóa ảnh vừa chọn. Đăng nhập, đổi mật khẩu và đăng xuất trên Preview thật còn chờ cấu hình Cloudflare và tài khoản Admin thử.
- Safari trên iPhone thật còn cần kiểm tra riêng đối với bàn phím của dòng ghi lịch, Sửa lịch và Ghi bill.
- Chờ chốt quy tắc doanh thu, lương theo tháng/ngày, làm tròn và khóa kỳ, cọc và hoàn/mất cọc, số bill và trường hợp chung hoặc thiếu SĐT, quyền của nhân viên, loại kho và quyền Drive, quy tắc lưu ảnh và tài khoản thử.
