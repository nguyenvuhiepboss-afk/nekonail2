# SEO, JSON-LD và hreflang cho fe_pages

Nguồn copy: `src/i18n/index.ts`. Nguồn dữ kiện tiệm, giá, route: `src/data/business.ts`, `prices.ts`, `routes.ts`. Dùng nội dung đã hiển thị trong HTML để tạo JSON-LD, không ghi tay số liệu khác.

## Metadata

- Mỗi URL có đúng một H1, title và description riêng từ `copy[locale].pages[pageKey]`; OG dùng cùng nội dung. Canonical tuyệt đối trên `https://nekonail.vn` và giữ dấu `/` cuối.
- Trang chủ VI dùng `pages.home`, trang dịch vụ VI và EN/KO/JA dùng `pages.salon`, trang học dùng `pages.course`, liên hệ dùng `pages.contact`, danh sách bài dùng `pages.blog`.
- Bài viết dùng `title`, `description` từ frontmatter. Chỉ `status: published` được tạo route, đưa vào danh sách, snapshot MCP và sitemap. Không tự điền ngày xuất bản nếu thiếu.
- Trang chủ thêm `<link rel="ai-catalog" href="/.well-known/ai-catalog.json">`. Chân trang liên kết `/llms.txt` và `/llms-full.txt`. Tệp xác minh TikTok `tiktokHHOWrmIAKg41UwmKqjwti0UoNsxnMxoI.txt`: [Chờ chủ tiệm lấy đúng nội dung từ repo cũ]; không tạo tệp rỗng hay nội dung đoán.

## JSON-LD @graph

Tạo một `<script type="application/ld+json">` cho mỗi trang. Dùng `JSON.stringify` an toàn khi nhúng vào script (thoát `<` thành `\\u003c`). Graph gồm:

1. `WebSite`: `@id=https://nekonail.vn/#website`, `url=https://nekonail.vn/`, `name=Neko Nail`, `inLanguage=["vi","en","ko","ja"]`.
2. `NailSalon`: `@id=https://nekonail.vn/#salon`, `url`, `name`, `description` từ nội dung trang chủ, `hasMap=STUDIO_INFO.mapsUrl`, `address` là `PostalAddress` với `streetAddress="11 ngõ 95 Chùa Bộc, Kim Liên"`, `addressLocality="Hà Nội"`, `addressCountry="VN"`. `openingHoursSpecification` có `opens="09:00"`, `closes="19:30"`; `sameAs` lấy đúng bốn URL từ `SOCIAL_LINKS`. `hasOfferCatalog` là `OfferCatalog` gồm bốn `ItemList` theo `PRICE_GROUPS`; từng item `Offer` dùng tên, giá VND và đơn vị đúng nguồn. Với khoảng giá, không ép thành một `price` duy nhất: dùng `lowPrice`/`highPrice` hoặc `priceSpecification` đúng dữ liệu. Không dùng học phí chưa xác nhận.
3. `BreadcrumbList` riêng từng URL: `Trang chủ` rồi đến trang đích; bài viết thêm `Cẩm nang` trước tên bài. `item` dùng URL canonical.
4. Chỉ trang bài viết đã xuất bản thêm `BlogPosting` với `headline`, `description`, `author` là `Organization` Neko Nail, `mainEntityOfPage`, `inLanguage`, `image` nếu có URL ảnh công khai, `datePublished`/`dateModified` chỉ khi frontmatter có giá trị thật.

Không thêm `FAQPage` hoặc `HowTo` để nhắm rich result.

## Hreflang hai chiều

Chỉ bốn trang dịch vụ tương đương dùng `getHreflangForPath()` từ `src/data/routes.ts`. Mỗi trang phát đủ `vi`, `en`, `ko`, `ja`, `x-default` ở `<head>` và sitemap, kể cả tự trỏ. `x-default` trỏ `/en/hanoi-nail-salon/`. Những trang VI khác và bài blog chưa có bản dịch tương đương chỉ tự canonical, không phát hreflang giả. Bộ chuyển ngôn ngữ dùng `<a href>` thật.
