# Website Neko Nail

Website công khai [nekonail.vn](https://nekonail.vn) giới thiệu tiệm, dịch vụ, mẫu móng, lớp học và Cẩm nang. Khách dùng web để xem thông tin rồi chọn kênh nhắn tin đặt lịch hoặc tư vấn học nail. Đây là app Astro trong `apps/website/`. [Xem bản đồ repo](../../README.md)

## Cấu trúc và vai trò

| Muốn sửa | Điểm bắt đầu | Vai trò |
| --- | --- | --- |
| Trang chủ, dịch vụ, học nail, thư viện và liên hệ | [`src/pages/`](src/pages/), [`src/components/`](src/components/) | Mỗi trang Astro xác định một URL. Component gom các phần giao diện dùng lại. |
| Thông tin tiệm, bảng giá, lớp học và mẫu móng | [`src/data/`](src/data/) | Dữ liệu dùng chung cho trang và MCP. Tra `business.ts`, `prices.ts`, `courses.ts`, `gallery.ts` theo nội dung cần sửa. |
| Giao diện, font và ảnh | [`src/styles/`](src/styles/), [`src/assets/`](src/assets/) | Token màu và kiểu chữ, bố cục responsive, ảnh được Astro xử lý khi build. |
| Bản tiếng Việt, Anh, Hàn, Nhật | [`src/i18n/`](src/i18n/), [`src/lib/ui-copy.ts`](src/lib/ui-copy.ts), [`src/data/routes.ts`](src/data/routes.ts) | Bản dịch và liên kết giữa các phiên bản của trang dịch vụ và học nail. |
| Bài Cẩm nang | [`src/content/articles/`](src/content/articles/), [`src/content.config.ts`](src/content.config.ts) | Nội dung Markdown và quy tắc kiểm tra frontmatter. Ảnh bài nằm trong [`src/assets/images/articles/`](src/assets/images/articles/). |
| SEO và file ở tên miền gốc | [`BaseLayout.astro`](src/layouts/BaseLayout.astro), [`sitemap.xml.ts`](src/pages/sitemap.xml.ts), [`public/`](public/) | Metadata, URL chuẩn, sitemap, robots, redirect, header và tệp xác minh. |
| MCP công khai | [`functions/mcp.ts`](functions/mcp.ts), [`functions/_mcp/`](functions/_mcp/) | Cloudflare Pages Function phục vụ `/mcp` khi có yêu cầu. [Hợp đồng MCP](docs/mcp.md) |

## Luồng hoạt động

- **Trang và dữ liệu.** Astro kết hợp trang, nội dung và component khi build để tạo HTML trong `dist/`. Cloudflare Pages phục vụ HTML, ảnh, CSS và JavaScript. Cập nhật bảng giá hoặc thông tin tiệm ở `src/data/` để trang và phần MCP dùng cùng dữ liệu.
- **Đặt lịch và tư vấn.** Nút đặt lịch, mẫu móng và nút hỏi về lớp học dẫn tới [`ChannelDialog.astro`](src/components/ChannelDialog.astro). Khách chọn kênh liên hệ trong [`SocialLinks.astro`](src/components/SocialLinks.astro) để tiếp tục nhắn tin.
- **Xuất bản Cẩm nang.** Markdown qua [`publishedArticles()`](src/lib/articles.ts). Chỉ bài có `status: published` được đưa vào trang `/cam-nang/<slug>/`, danh sách, sitemap và [bản dữ liệu cho MCP](src/pages/data/articles.json.ts). Giữ slug của bài đã công khai nếu URL chưa có redirect thay thế.
- **Thay đổi URL và SEO.** Kiểm tra các trang cùng ngôn ngữ, canonical và hreflang khi đổi URL. Giữ các redirect của trang chính sách và tệp xác minh TikTok trong `public/`. [Chi tiết kiến trúc](docs/architecture.md)

## Chạy thử và phát hành

Chạy từ `apps/website/` bằng Node.js 22.

```sh
npm ci
npm run dev
npm run check
npm run build
```

Mở đúng URL đã sửa. Với giao diện, kiểm tra điện thoại và nút đặt lịch hoặc tư vấn liên quan. Với nội dung, kiểm tra bài, ảnh và liên kết. Với đổi URL, đối chiếu thêm sitemap và redirect.

PR vào `main`. Khi Cloudflare Pages `nekonail-web` build thành công thay đổi thuộc Website, mở lại URL trên `nekonail.vn` để xác minh. Xem [biên bản chuyển domain](docs/cutover-nekonail2.md) khi cần tra lịch sử triển khai.
