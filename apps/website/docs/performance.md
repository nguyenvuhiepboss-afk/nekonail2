# Báo cáo hiệu năng website Neko Nail

Đo trên bản `npm run build` ngày 20/12/2026 trong `apps/website/`. Các số dưới đây là kích thước tệp và kiểm tra HTML tĩnh, chưa phải Core Web Vitals đo trong trình duyệt.

## Thay đổi

- Ảnh hero LCP dùng WebP responsive 400/680/900/1200 px, `loading="eager"`, `fetchpriority="high"`, và preload `imagesrcset` trong `<head>` trang chủ. Preload và ảnh dùng cùng `srcset`/`sizes`, tránh tải thừa bản ảnh gốc trên màn hình nhỏ.
- Sáu ảnh thư viện giữ đúng thứ tự, dùng WebP responsive 180/360/480/680 px và `loading="lazy"`. Ảnh thẻ bài viết, thumbnail trong hộp chọn kênh cũng tải lazy. Ảnh bảng giá gốc vẫn có thể phóng to để đọc rõ.
- Mọi thẻ `img` trong 12 trang HTML build có `width` và `height`. CSS giữ vùng ảnh trước khi tải. Hai font Latin dùng trên màn hình đầu được preload; sáu tệp WOFF2 đã có `font-display: swap`. Chữ số ở tiêu đề dùng `lining-nums` hoặc font thân bài.
- Iframe Google Maps giữ URL nhúng theo dữ liệu chung, có kích thước và vùng hiển thị cố định, `loading="lazy"`, `fetchpriority="low"`. Bộ lọc và hộp đặt lịch vẫn có nội dung HTML khi tắt JavaScript.

## Số đo bản build

| Hạng mục | Kết quả |
|---|---:|
| CSS chung | 17.422 B, gzip 4.409 B |
| JavaScript ngoài | 0 B |
| JavaScript module nội tuyến trang chủ | 1.599 B, gzip 847 B |
| HTML trang chủ | 34.644 B, gzip 7.296 B |
| Ảnh hero responsive | 9.998 B (400 px), 18.990 B (680 px), 26.254 B (900 px), 40.620 B (1200 px) |
| Font WOFF2 trong bản phát hành | 6 tệp, tổng 90.824 B; preload 2 tệp, tổng 49.204 B |
| WebP trong toàn bộ bản phát hành | 47 tệp, tổng 1.202.530 B; đây không phải lượng tải của một trang |
| Thẻ ảnh thiếu kích thước | 0 trên 12 trang HTML |
| Ảnh thư viện | 6/6 đúng thứ tự đã duyệt |

`npm run check` đạt 0 lỗi, 0 cảnh báo, 0 gợi ý; `npm run build` đạt 12 trang; `git diff --check` đạt. Kiểm tra HTML đầu ra xác nhận preload responsive, ảnh thư viện lazy và iframe lazy.

LCP, CLS, INP và điểm Lighthouse thực tế chưa được đo vì môi trường này không có Chromium hay Lighthouse và chưa có URL triển khai của bản này. Cần đo trên bản triển khai, ở cả thiết bị di động và máy tính, trước khi kết luận đạt ngưỡng Core Web Vitals.

Các tệp gốc `operations/` và `exports/` không có trong worktree này; bước tối ưu dùng nội dung đặc tả được chủ nhóm đính kèm và các tài sản đã được đội frontend tách vào `src/assets/`.
