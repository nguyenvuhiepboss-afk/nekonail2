# Neko Nail Monorepo (`nekonail2`)

Kho mã nguồn hợp nhất cho 2 dự án của **Neko Nail**, triển khai thành **2 dự án Cloudflare Pages độc lập**.

## Cấu trúc thư mục

```text
nekonail2/
  apps/
    website/    # Astro tĩnh -> https://nekonail.vn (SEO/GEO, Blog, đa ngôn ngữ)
    admin/      # React + TypeScript + Vite (PWA) -> https://admin.nekonail.vn (quản trị shop)
```

Mỗi app có `package.json` riêng để cấu hình build trên Cloudflare Pages đơn giản, độc lập biến môi trường và không ảnh hưởng chéo.

## Cấu hình Cloudflare Pages

Cùng trỏ vào repo `nguyenvuhiepboss-afk/nekonail2`, nhánh production `main`:

| Thông số | Website (`nekonail-web`) | Quản trị (`nekonail-admin`) |
| --- | --- | --- |
| Tên miền | `nekonail.vn` (redirect `www` về domain chính) | `admin.nekonail.vn` |
| Root directory | `apps/website` | `apps/admin` |
| Build command | `npm run build` | `npm run build` |
| Build output directory | `dist` | `dist` |
| Build watch paths | `apps/website/**` | `apps/admin/**` |
| Chỉ mục tìm kiếm | Cho phép index (`robots.txt` + sitemap) | Chặn tuyệt đối (`X-Robots-Tag: noindex, nofollow` + `Disallow: /`) |

## Lưu ý khi chuyển từ repo cũ

- Copy nguyên bản tệp xác minh TikTok `tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt` từ repo/máy cũ vào `apps/website/public/` (không tạo nội dung giả).
- Giữ đường dẫn `/privacy-policy` và `/terms-of-service` (kèm redirect từ `.html` trong `apps/website/public/_redirects` nếu cần).
- Không commit tệp `.env` hoặc khóa API thật lên Git; cấu hình biến môi trường trực tiếp trong Cloudflare Pages Settings.

## Phát triển cục bộ

```bash
# Website
cd apps/website
npm install
npm run dev

# Admin
cd apps/admin
npm install
npm run dev
```
