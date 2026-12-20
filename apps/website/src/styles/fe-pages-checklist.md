# Checklist giao diện cho fe_pages

Nguồn chốt: `operations/quy-tac-thiet-ke-web-neko-nail.md`, `operations/dac-ta-ky-thuat-website-neko-nail.md` và `exports/neko-nail-demo/index.html` trong vault. Import `base.css` một lần ở layout chung. Font WOFF2 do bước tài sản tách từ demo vào `src/assets/`; đăng ký `@font-face` với `font-display: swap` và đủ glyph tiếng Việt. Tiêu đề dùng `--display`, nội dung dùng `--body`, chữ số 0 trong tiêu đề dùng `.num` nếu Playfair hiển thị kiểu oldstyle.

## Cao

- Chữ `--ink` và `--muted` trên ba nền sáng phải đạt 4.5:1. `--border-ui: #967E70` cho viền điều khiển trên `--paper` hoặc `--porcelain` đạt ít nhất 3:1. Trên `--rose-paper`, dùng `--border-ui-on-rose` (`--accent`) vì `--border-ui` chỉ đạt 2.98:1. `--rule` chỉ dùng trang trí. Nút đỏ mận dùng chữ `--porcelain`; hover `--deep-accent`; focus `outline: 2px solid var(--accent); outline-offset: 3px`; active cho phản hồi nhấn, không chỉ dựa vào màu để báo trạng thái.
- Mọi vùng bấm trên mobile tối thiểu `44px` theo cả hai chiều; icon chỉ có hình phải có tên truy cập. Kiểm 320, 390, 430, 768 và 1440px: không tràn ngang, không che nội dung bởi thanh đáy, các thẻ không ép chữ vượt khung.
- Hero điện thoại theo thứ tự chữ, CTA đặt lịch, 4 icon Facebook/Instagram/Threads/TikTok, giờ `09:00–19:30` và địa chỉ, rồi ảnh. Icon tròn `44x44px`, nền `--porcelain`, viền `--border-ui`, đặt ngay dưới cụm nút CTA. Hero desktop tỉ lệ cột `1fr 1.16fr`; vùng đọc tối đa `80rem`.
- Thanh đặt lịch dính đáy chỉ dưới `48rem`; gồm `Neko Nail · Hàn - Nhật`, `09:00–19:30 · Chùa Bộc`, nút Đặt lịch. Chừa padding đáy cho nội dung và `env(safe-area-inset-bottom)` cho thanh.
- Hộp Đặt lịch và Hỏi lịch học chỉ có tiêu đề, một câu hướng dẫn, thumbnail nhỏ khi mở từ mẫu cụ thể và 3 thẻ theo thứ tự Facebook Messenger, Instagram, Threads. Dùng link thật mở được khi tắt JS: `https://m.me/1172504779269989`, `https://www.instagram.com/neko.nail_art`, `https://www.threads.net/@neko.nail_art`. Không có form ngày giờ hay ô copy tin nhắn mẫu. FAQ đặt lịch và tư vấn lớp học có ba chip kênh trực tiếp.

## Trung bình

- Giữ phong cách tạp chí Hàn - Nhật đáng yêu: ảnh nail cận cảnh đã duyệt, serif lớn, khoảng thở theo `--section`, đường kẻ mảnh. Mobile thư viện 2 cột, từ desktop 3 cột; dải thông tin nhanh 4 ô trên màn rộng. Chỗ thiếu ảnh lớp học hoặc biển hiệu dùng ô ghi rõ loại ảnh chờ cung cấp.
- Không đẩy giá vào title, meta description, OG, Hero, dải thông tin nhanh, thanh đặt lịch mobile hay FAQ đầu trang chủ. Dẫn bảng giá trung tính về `/lam-nail-chua-boc/`. Giữ nguyên thứ tự 6 ảnh mẫu và luồng đặt lịch đã chốt.

## Nhỏ

- Dùng `scroll-margin-top: 6.2rem` cho anchor; tôn trọng `prefers-reduced-motion`. Kiểm lại focus, hover, active bằng bàn phím và cảm ứng sau khi ghép layout.
