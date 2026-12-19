# Bàn giao bản thử Admin V2

Kiểm tra trên nhánh javis/d0e22cd1, nền 263711b cùng thay đổi trong worktree chưa commit. Node 22.23.4, Chrome for Testing 161.0.8219.4 trên Linux. Chưa phát hành.

## Chạy thử

Trong apps/admin dùng Node 22.23.4, chạy `npm ci` rồi `npm run dev -- --host 127.0.0.1`. Mở địa chỉ Vite in ra. Demo dùng dữ liệu giả, tải lại trang để đặt lại. Không nhập dữ liệu thật. Bản build thông thường cần phiên Access và API máy chủ. Vite preview đứng riêng chỉ phục vụ tệp tĩnh.

Để lặp lại kiểm thử, làm theo e2e/README.md. Giữ cả hai máy chủ chạy trên 127.0.0.1 ở cổng 4180 và 4178. Sau bộ chính, trong apps/admin chạy lần lượt `node e2e/frontend-phase2.mjs`, `node e2e/frontend-phase3.mjs` và `node e2e/frontend-phase4.mjs`. Các bộ này dùng API cục bộ hoặc phản hồi giả lập.

## Kết quả

- npm run build đạt cả hai kiểm tra TypeScript và Vite. npm test đạt 45/45, gồm quyền, Drive giả lập và CSV. Chưa có script lint.
- Đã kiểm tra các tham chiếu nội bộ và liên tệp trong 4 tài liệu OpenAPI. api-phase4.openapi.yaml bổ sung hai tuyến xuất CSV của server/api.ts và server/exports.ts. Ảnh vẫn qua API máy chủ.
- Áp dụng 0001, 0002, 0003 trên SQLite trống rồi nạp admin-demo.sql và admin-phase3-demo.sql. Sao lưu và khôi phục sang cơ sở khác cho kết quả dump giống nhau, integrity_check đạt và không có lỗi khóa ngoại. Tổng toàn bộ 3 bill duyệt là 920.003đ, loại 1 bill chờ và 1 bill hủy.
- Playwright đạt 320/360/390/430 px cho 5 màn hình, lịch, xử lý mất phản hồi, hai ảnh, hai phiên duyệt, khách, báo cáo và tài khoản. Đợt 3 đạt thêm 1280 px. Tiêu đề khớp HTML mẫu, chưa xác nhận toàn bộ hình ảnh. Ca riêng đợt 4 đạt ở 390 px khi tải lại lỗi sau ghi, chỉ tạo bill và tải ảnh lên một lần.

## Trước khi phát hành

Đã rà mã độc lập và sửa lỗi xem ảnh khi token Drive hết hạn. Xem docs/security-review.md và e2e/ket-qua-hoi-quy.md. Cần kiểm tra Access với IdP/MFA, D1 Preview, phục hồi D1 và ảnh trên môi trường thử, quyền thư mục Drive riêng, Safari và bàn phím iPhone thật, PWA và Android thật. Ghi mã commit cuối sau khi Javis tạo commit.

Chốt cơ sở tính lương, làm tròn và khóa kỳ, cọc và hoàn cọc, khách thiếu hoặc chung số điện thoại, số bill mỗi lịch, hủy và thay thế bill, quyền Staff, tài khoản cấp quyền và thời hạn lưu ảnh Drive. Giữ Staff tắt trong bản thử.

Nếu thử nghiệm lỗi, dừng ghi, giữ bản sao trạng thái lỗi và quay về bản ứng dụng tương thích schema. Nếu cần phục hồi dữ liệu, dùng cơ sở thử riêng theo docs/d1.md, đối chiếu tổng bill, khóa ngoại và liên kết ảnh trước khi đổi binding. Không chạy dữ liệu mẫu trên production.

## Phạm vi bàn giao

90 tệp so với origin/main, gồm cả tệp mới. Tất cả thuộc apps/admin/. Hai ảnh bill là thẻ DEMO 01 và 02. Quét tệp thay đổi không phát hiện mẫu khóa riêng, token GitHub hay khóa Google. Javis xử lý commit và CI sau khi nhóm hoàn tất. Chỉ phát hành khi đủ bằng chứng mục 7 và được phép.

### Danh sách tệp thay đổi

```text
index.html
package.json
src/App.tsx
src/main.tsx
docs/api-foundation.openapi.yaml
docs/api-phase2.openapi.yaml
docs/api-phase3.openapi.yaml
docs/api-phase4.openapi.yaml
docs/api.md
docs/backend-phase2.md
docs/backend-phase3.md
docs/backend.md
docs/d1.md
docs/frontend-phase2.md
docs/frontend-phase3.md
docs/frontend.md
docs/nghiem-thu-1.md
docs/nghiem-thu-2.md
docs/nghiem-thu-3.md
docs/security-review.md
docs/tich-hop.md
docs/trien-khai.md
e2e/README.md
e2e/compare-reference.mjs
e2e/frontend-phase2.mjs
e2e/frontend-phase3.mjs
e2e/frontend-phase4.mjs
e2e/ket-qua-hoi-quy.md
e2e/package-lock.json
e2e/package.json
e2e/test.mjs
fixtures/admin-demo.sql
fixtures/admin-phase3-demo.sql
functions/_middleware.ts
migrations/0001_admin_foundation.sql
migrations/0002_admin_workflows.sql
migrations/0003_drive_image_reservations.sql
package-lock.json
public/_routes.json
public/admin-icons/neko-192.png
public/admin-icons/neko-512.png
public/manifest.webmanifest
server/access.ts
server/admin-test-harness.mjs
server/api.ts
server/d1.test.mjs
server/d1.ts
server/drive-images.ts
server/exports.ts
server/http.ts
server/images.ts
server/mutations.ts
server/payroll.ts
server/phase2.test.mjs
server/phase2.ts
server/phase3.test.mjs
server/phase3.ts
server/phase4.test.mjs
src/AccessWorkspace.tsx
src/Bills.tsx
src/Calendar.tsx
src/DemoWorkspace.tsx
src/Home.tsx
src/Icons.tsx
src/Phase3Query.tsx
src/Reports.tsx
src/Settings.tsx
src/adminApi.test.mjs
src/adminApi.ts
src/assets.d.ts
src/billPhoto.ts
src/demo-assets/bill-1.webp
src/demo-assets/bill-2.webp
src/fonts/fonts.css
src/fonts/playfair-display-OFL.txt
src/fonts/playfair-display-latin-ext-wght-normal.woff2
src/fonts/playfair-display-latin-wght-normal.woff2
src/fonts/playfair-display-vietnamese-wght-normal.woff2
src/fonts/plus-jakarta-sans-OFL.txt
src/fonts/plus-jakarta-sans-latin-ext-wght-normal.woff2
src/fonts/plus-jakarta-sans-latin-wght-normal.woff2
src/fonts/plus-jakarta-sans-vietnamese-wght-normal.woff2
src/model.ts
src/styles.css
src/ui.tsx
src/useAdminActions.ts
src/useDemo.ts
src/useFormAction.ts
tsconfig.d1.json
wrangler.local.jsonc
 ```
