# Neko Nail Admin trên nhánh `admin-ui`

Nhánh này dùng cho các PR sửa giao diện [admin.nekonail.vn](https://admin.nekonail.vn). Mã để sửa nằm trong [`apps/admin/`](apps/admin/). Tài liệu đầy đủ được duy trì cùng hai ứng dụng trên nhánh `main`.

- [README Admin](https://github.com/nguyenvuhiepboss-afk/nekonail2/blob/main/apps/admin/README.md) hướng dẫn cấu trúc, phân quyền, luồng lịch hẹn đến bill và cách kiểm thử.
- [README Website](https://github.com/nguyenvuhiepboss-afk/nekonail2/blob/main/apps/website/README.md) hướng dẫn cấu trúc Astro, nội dung, URL và triển khai website công khai.
- [Bản đồ repo và hướng dẫn phát hành](https://github.com/nguyenvuhiepboss-afk/nekonail2#readme) chỉ rõ khi nào dùng `main`, `admin-ui` hoặc bản phát hành backend/D1 riêng.

Trước khi mở PR vào `admin-ui`, so phạm vi với [workflow](.github/workflows/admin-ui-deploy.yml) và chạy `npm run build` cùng `npm test` trong `apps/admin/`.
