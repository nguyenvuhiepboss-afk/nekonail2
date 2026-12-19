# Nền API và phiên Admin

Pages Functions xác minh JWT ứng dụng từ Cloudflare Access bằng `jose` và bộ khóa công khai của team. Máy chủ đối chiếu issuer, audience, chữ ký, hạn dùng, loại token và danh tính người dùng. D1 tra tài khoản hoạt động theo cặp issuer/subject ở từng yêu cầu. Lần đăng nhập đầu của Admin đã được mời liên kết email từ claim đã ký với subject bằng một cập nhật có điều kiện. Quy trình này yêu cầu Access dùng IdP đã xác minh địa chỉ email. Staff chưa bật.

API đợt này gồm `GET /api/me`, `GET /api/appointments`, `GET /api/bills` và `GET /api/bills/{id}`. Xem [OpenAPI](api-foundation.openapi.yaml) và [hợp đồng các đợt sau](api.md). Middleware bọc cả trang và tài nguyên tĩnh. Lỗi API có `requestId` trùng header `X-Request-ID`. Thao tác không an toàn cần `Origin` cùng nguồn và kiểm tra Fetch Metadata nếu trình duyệt gửi. Phản hồi dùng `private, no-store`.

## Chạy cục bộ

Từ `apps/admin/` với Node.js 22.13 trở lên:

```sh
npm ci
npm test
npm run build
```

`npm test` tạo khóa ký tạm trong bộ nhớ cho các phiên thử và dùng SQLite với migration cùng fixture của D1. Chạy `npm run dev -- --host 127.0.0.1` để xem giao diện React dùng dữ liệu giả độc lập. Xem [cách chạy bản kết nối API](frontend.md#đọc-dữ-liệu-và-phiên-admin).

Kiểm tra middleware và routing bằng Wrangler:

```sh
npx --yes wrangler@4.176.0 pages dev dist --ip 127.0.0.1 \
  --compatibility-date 2026-12-19 \
  --d1 DB=00000000-0000-4000-8000-000000000001 \
  --binding ACCESS_ISSUER=https://example-test.cloudflareaccess.com \
  --binding ACCESS_AUDIENCE=local-routing-test
```

Các giá trị trên dành cho kiểm tra chặn truy cập chưa có phiên. Mở `http://127.0.0.1:8788/api/me`, `/` hoặc một URL trong `dist/assets/` để kiểm tra 401. `wrangler.local.jsonc` dùng với lệnh D1 trong [hướng dẫn dữ liệu](d1.md). `pages dev` nhận binding qua tham số CLI.

## Cấu hình và nghiệm thu Preview thật

1. Chọn tài khoản Cloudflare, dự án Pages, D1 thử riêng và IdP của cửa hàng. Cấu hình thư mục gốc `apps/admin/`, dùng `npm run build` và đầu ra `dist/`. Trong môi trường Preview, gán `DB` tới D1 thử. Áp dụng migration và dùng dữ liệu tổng hợp. Dùng `ACCESS_ISSUER` là URL team dạng `https://<team>.cloudflareaccess.com` và `ACCESS_AUDIENCE` là AUD của ứng dụng Access dành cho môi trường đó. [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/) · [Xác thực JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
2. Bật Access và MFA cho nhóm Admin thử tại IdP. Kiểm tra chính sách HTTPS trên tên miền chính, miền mặc định và cả URL preview theo hash và theo nhánh. Chọn Fail closed cho Pages Functions. Kiểm tra mỗi URL chuyển tới Access hoặc từ chối truy cập, gồm tệp JS và API. Kiểm tra ứng dụng Access và AUD phát hành khớp trên URL được phép. [Pages Preview](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Pages routing](https://developers.cloudflare.com/pages/functions/routing/#fail-open-closed)
3. Cấp Admin đầu tiên ngoài luồng công khai bằng một bản ghi `users` có email IdP chuẩn hóa, role `admin`, `is_active = 1`. Chỉ để trống cặp issuer/subject nếu JWT đã ký có email_verified dạng boolean true. Nếu thiếu, liên kết tự động trả 403. Cần xác minh danh tính ngoài luồng và cấp sẵn đúng issuer/subject trước khi thử lại. Xác nhận JWT thiếu hoặc hết hạn trả 401 tại ứng dụng, JWT hợp lệ nhưng chưa được cấp quyền, Admin đã khóa hoặc Staff trả 403. Xác nhận khóa tài khoản có hiệu lực ở yêu cầu tiếp theo. Thử danh sách và chi tiết bill bằng Admin.
4. Cloudflare Access giữ phiên trình duyệt và xử lý đăng xuất qua `/cdn-cgi/access/logout` trên hostname được bảo vệ. React xóa dữ liệu trong bộ nhớ khi đổi tài khoản, nhận 401/403 hoặc trước khi chuyển đến URL đăng xuất. Gửi `X-Requested-With: XMLHttpRequest` trong yêu cầu JSON để Access có thể trả 401 cho phiên hết hạn. Kiểm tra đăng nhập, hết hạn, đăng xuất và đổi tài khoản qua IdP thật trên cùng thiết bị. [Phiên và đăng xuất Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
5. Gắn giới hạn tần suất trên môi trường thử cho `/api/*` theo lưu lượng thực. Theo dõi lỗi 503 và đối chiếu `X-Request-ID` trong log Functions, cùng nhật ký Access để xác minh chính sách đăng nhập. Lỗi phụ thuộc khóa công khai có thời hạn chờ hai giây. Yêu cầu đọc gặp 503 có thể thử lại có giới hạn.

## Tình trạng

Build và 14 ca kiểm thử đạt. Wrangler biên dịch Pages Functions thành công và trả 401 cho trang chính, tệp HTML, JavaScript, `/api/me` và đường dẫn API chưa khai báo khi thiếu phiên. Repo chưa có script lint.

Các tài khoản Cloudflare kết nối chưa có tài nguyên Preview khớp tên được kiểm tra. Cần xác nhận tài khoản và dự án dùng thử, tên miền, IdP/MFA và email Admin thử trước khi nghiệm thu đăng nhập thật. Một tài khoản kết nối chưa bật Access. Môi trường Preview, phiên trình duyệt Access và dữ liệu D1 từ xa còn chờ xác minh.

API ghi lịch, ghi và duyệt bill, Hôm nay và kho ảnh thử được hướng dẫn trong [backend đợt 2](backend-phase2.md). Các quyết định về lương, cọc và cấp quyền Drive theo [phần chờ xác nhận](d1.md#phần-chờ-xác-nhận).
