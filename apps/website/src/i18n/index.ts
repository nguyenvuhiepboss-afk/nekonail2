import type { Locale } from '../data/types';
import { STUDIO_INFO } from '../data/business';

export type PageKey = 'home' | 'salon' | 'course' | 'contact' | 'blog';
type Meta = { title: string; description: string; h1: string; answer: string };
type Copy = {
  lang: Locale;
  address: string;
  hours: string;
  nav: { designs: string; prices: string; courses: string; blog: string; visit: string };
  cta: { book: string; askCourse: string; maps: string; copyAddress: string; sendDesign: string };
  hero: { eyebrow: string; tagline: string; intro: string };
  booking: { title: string; hint: string; channels: readonly ['Facebook', 'Instagram', 'Threads'] };
  pages: Record<PageKey, Meta>;
};

// Keep the Vietnamese street address verbatim for Maps, Grab and drivers.
const address = STUDIO_INFO.address;
const hours = STUDIO_INFO.hoursDisplay;
export const copy: Record<Locale, Copy> = {
  vi: {
    lang: 'vi', address, hours,
    nav: { designs: 'Mẫu nail', prices: 'Bảng giá', courses: 'Học nail', blog: 'Cẩm nang', visit: 'Đến tiệm' },
    cta: { book: 'Đặt lịch làm móng', askCourse: 'Nhắn hỏi lịch & học thử', maps: 'Mở Google Maps', copyAddress: 'Sao chép địa chỉ', sendDesign: 'Gửi ảnh mẫu cho Neko' },
    hero: { eyebrow: 'Tiệm nail art tại Chùa Bộc, Hà Nội', tagline: 'Nail art mang dấu ấn riêng', intro: 'Màu thạch trong veo, ánh xà cừ và nét vẽ mảnh theo phong cách Hàn - Nhật đáng yêu. Neko chăm chút từng bộ móng theo gu của bạn.' },
    booking: { title: 'Chọn kênh nhắn Neko', hint: 'Gửi ảnh mẫu và giờ bạn muốn ghé để Neko tư vấn.', channels: ['Facebook', 'Instagram', 'Threads'] },
    pages: {
      home: { title: 'Neko Nail Chùa Bộc | Nail art Hàn - Nhật đáng yêu tại Hà Nội', description: 'Neko Nail ở 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Khám phá nail art Hàn - Nhật đáng yêu, màu thạch và nét vẽ riêng. Mở cửa 09:00–19:30, nhắn để đặt lịch.', h1: 'Neko Nail', answer: 'Neko Nail là tiệm nail art tại 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Tiệm theo phong cách Hàn - Nhật đáng yêu, nổi bật với màu thạch trong veo, ánh xà cừ và nét vẽ mảnh. Bạn có thể xem mẫu thật, gửi ảnh yêu thích rồi nhắn Facebook, Instagram hoặc Threads để hẹn ghé.' },
      salon: { title: 'Làm nail Chùa Bộc | Nail art Hàn - Nhật tại Neko Nail Hà Nội', description: 'Khám phá mẫu nail Hàn - Nhật tại Neko Nail, 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Xem dịch vụ và gửi ảnh mẫu để được tư vấn.', h1: 'Làm nail tại Chùa Bộc', answer: 'Neko Nail ở 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội, nhận làm móng theo phong cách Hàn - Nhật đáng yêu. Trang này có 17 hạng mục dịch vụ trong bốn nhóm, ảnh bảng giá gốc và mẫu nail thật. Xem mức giá từng mục, sau đó gửi mẫu qua Facebook, Instagram hoặc Threads để trao đổi.' },
      course: { title: 'Học nail Hàn - Nhật cho người mới | Neko Nail Hà Nội', description: 'Học tạo phom, sơn gel mỏng và phối màu thạch tại Neko Nail, Chùa Bộc, Hà Nội. Nhắn Neko để được tư vấn hướng học.', h1: 'Học nail Hàn - Nhật từ lần đầu cầm cọ', answer: 'Bắt đầu với cách chuẩn bị nền móng, tạo phom và sơn gel mỏng. Sau đó thử phối màu thạch, ánh xà cừ và nét vẽ mảnh theo gu của bạn. Neko có hướng học cho người muốn tự làm móng và người muốn tìm hiểu nghề.' },
      contact: { title: 'Địa chỉ Neko Nail | 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội', description: 'Đến Neko Nail tại 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Mở cửa 09:00–19:30. Sao chép địa chỉ, xem bản đồ Google Maps và chọn kênh liên hệ phù hợp.', h1: 'Đến tiệm Neko Nail', answer: 'Neko Nail ở 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội, mở cửa 09:00–19:30. Bạn có thể sao chép nguyên địa chỉ để dán vào Google Maps hoặc Grab, mở bản đồ trên trang và nhắn Neko trước khi đến. Kênh đặt lịch gồm Facebook, Instagram và Threads.' },
      blog: { title: 'Cẩm nang Neko Nail | Mẫu móng, chăm sóc và học nail', description: 'Đọc cẩm nang Neko Nail về mẫu móng Hàn - Nhật, chăm sóc móng và học nail từ đầu. Xem bài viết dựa trên mẫu thật, bảng giá và thông tin đã xác nhận.', h1: 'Cẩm nang Neko Nail', answer: 'Cẩm nang Neko Nail tập hợp gợi ý chọn mẫu móng, kiến thức chăm sóc và các bước bắt đầu học nail. Mỗi bài dẫn về dịch vụ hoặc trang học phù hợp và dùng dữ kiện đã được Neko công khai. Xem ảnh mẫu thật, so sánh dịch vụ và chọn kênh nhắn khi cần tư vấn.' },
    },
  },
  en: {
    lang: 'en', address, hours,
    nav: { designs: 'Designs', prices: 'Services', courses: 'Classes', blog: 'Journal', visit: 'Visit' },
    cta: { book: 'Book a nail appointment', askCourse: 'Ask about classes', maps: 'Open Google Maps', copyAddress: 'Copy address', sendDesign: 'Send us your design' },
    hero: { eyebrow: 'Nail studio in Chua Boc, Hanoi', tagline: 'Nail art that tells your story', intro: 'Cute Korean and Japanese inspired nails with sheer syrup shades, pearly details and fine hand painting, shaped around your style.' },
    booking: { title: 'Choose where to message Neko', hint: 'Send a reference photo and your preferred visit time.', channels: ['Facebook', 'Instagram', 'Threads'] },
    pages: {
      home: { title: 'Neko Nail Hanoi | Cute Korean & Japanese Nail Art Studio', description: 'Visit Neko Nail in Chua Boc, Hanoi for cute Korean and Japanese inspired nail art. Explore real designs, sheer colors and delicate details. Open 09:00–19:30.', h1: 'Neko Nail', answer: 'Neko Nail is a nail art studio at 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. We create cute Korean and Japanese inspired looks with sheer syrup shades, pearly finishes and fine painted details. Browse real designs, then message us on Facebook, Instagram or Threads with a reference photo and your preferred time.' },
      salon: { title: 'Hanoi Nail Salon | Korean & Japanese Nail Art at Neko Nail', description: 'Explore Korean and Japanese inspired nail art at Neko Nail in Hanoi. See real designs, browse the service menu and find our studio in Chùa Bộc.', h1: 'A nail salon in Hanoi for your own style', answer: 'Neko Nail is at 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội, open 09:00–19:30. See options and prices in VND in the menu below. Browse real nail designs and message us through Facebook, Instagram or Threads with your reference image before visiting.' },
      course: { title: 'Korean & Japanese Nail Art Classes in Hanoi | Neko Nail', description: 'Learn nail prep, shaping, sheer gel and fine nail art at Neko Nail in Hanoi. Message the studio to talk about your learning goals.', h1: 'Learn Korean and Japanese nail art from the basics', answer: 'Start with nail prep, shaping and thin coats of gel. Then explore sheer colors, pearly finishes and fine brushwork. Choose a path for doing your own nails or building a foundation for work as a nail artist.' },
      contact: { title: 'Visit Neko Nail | Chua Boc Nail Art Studio in Hanoi', description: 'Find Neko Nail at 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Open 09:00–19:30. Copy the Vietnamese address for Google Maps or Grab and message before visiting.', h1: 'Visit Neko Nail', answer: 'Neko Nail is at 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội, open 09:00–19:30. Keep this Vietnamese address when using Google Maps or Grab, or show it to your driver. Message us on Facebook, Instagram or Threads to arrange a nail appointment before you visit.' },
      blog: { title: 'Neko Nail Journal | Designs, Nail Care and Learning', description: 'Read Neko Nail notes on Korean and Japanese inspired designs, nail care and learning basics. Explore real examples and links to services or classes.', h1: 'Neko Nail journal', answer: 'The Neko Nail journal shares real design ideas, service explanations and beginner learning notes. Each article points to a relevant service or class page and uses information the studio has published. Browse the examples and message Neko when you would like help choosing a design.' },
    },
  },
  ko: {
    lang: 'ko', address, hours,
    nav: { designs: '네일 디자인', prices: '서비스', courses: '네일 수업', blog: '저널', visit: '오시는 길' },
    cta: { book: '네일 예약 문의', askCourse: '수업 문의', maps: '구글 지도 열기', copyAddress: '주소 복사', sendDesign: '디자인 사진 보내기' },
    hero: { eyebrow: '하노이 쭈아복 네일 스튜디오', tagline: '나만의 이야기를 담은 네일 아트', intro: '투명한 시럽 컬러와 자개빛, 섬세한 손그림을 취향에 맞게 조합하는 사랑스러운 한·일 감성 네일입니다.' },
    booking: { title: '네코 네일에 메시지 보내기', hint: '원하는 디자인 사진과 방문 희망 시간을 보내 주세요.', channels: ['Facebook', 'Instagram', 'Threads'] },
    pages: {
      home: { title: 'Neko Nail 하노이 | 사랑스러운 한·일 감성 네일 아트', description: '하노이 쭈아복의 Neko Nail에서 투명한 시럽 컬러와 섬세한 네일 아트를 만나보세요. 실제 디자인을 보고 메시지로 예약을 문의할 수 있습니다. 영업시간 09:00–19:30.', h1: 'Neko Nail', answer: 'Neko Nail은 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội에 있는 네일 스튜디오입니다. 투명한 시럽 컬러, 자개빛과 섬세한 손그림으로 취향에 맞는 한·일 감성 네일을 만듭니다. 실제 디자인을 살펴보고 Facebook, Instagram 또는 Threads로 원하는 사진과 시간을 보내 주세요.' },
      salon: { title: '하노이 네일샵 | 한·일 감성 네일 아트 Neko Nail', description: '하노이 Neko Nail의 한·일 감성 네일 디자인을 만나보세요. 서비스 메뉴와 영업시간, 지도에서 사용할 베트남어 주소를 확인할 수 있습니다.', h1: '하노이에서 만나는 나만의 네일', answer: 'Neko Nail의 주소는 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội이며 영업시간은 09:00–19:30입니다. 아래 메뉴에서 시술 항목과 가격(VND)을 확인할 수 있습니다. 실제 네일 사진을 고른 뒤 Facebook, Instagram 또는 Threads로 문의해 주세요.' },
      course: { title: '하노이 한·일 감성 네일 입문 수업 | Neko Nail', description: '하노이 쭈아복의 Neko Nail에서 기초 케어, 손톱 모양 잡기, 시럽 젤과 섬세한 아트를 살펴보세요. 수업은 메시지로 문의해 주세요.', h1: '기초부터 배우는 한·일 감성 네일 아트', answer: '손톱을 정돈하고 모양을 잡는 법, 젤을 얇게 바르는 법부터 시작해요. 맑은 시럽 컬러, 자개빛, 섬세한 선을 조합하는 연습으로 이어집니다. 셀프 네일을 즐기고 싶은 분과 네일 아티스트를 꿈꾸는 분을 위한 과정이 있어요.' },
      contact: { title: 'Neko Nail 오시는 길 | 하노이 쭈아복 네일샵', description: 'Neko Nail은 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội에 있습니다. 영업시간 09:00–19:30. 베트남어 주소를 복사해 지도나 Grab에 붙여 넣으세요.', h1: 'Neko Nail 오시는 길', answer: 'Neko Nail은 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội에 있으며 09:00–19:30에 영업합니다. 지도나 Grab에서 찾을 때 베트남어 주소를 그대로 사용하세요. 방문 전 Facebook, Instagram 또는 Threads로 원하는 디자인과 시간을 보내 주시면 됩니다.' },
      blog: { title: 'Neko Nail 저널 | 디자인·관리·네일 배우기', description: '실제 디자인과 네일 서비스 설명, 입문 학습 노트를 Neko Nail 저널에서 읽어 보세요. 관련 서비스 및 수업 안내 페이지로 이어집니다.', h1: 'Neko Nail 저널', answer: 'Neko Nail 저널은 실제 네일 디자인, 서비스 설명과 초보자를 위한 학습 노트를 모았습니다. 각 글은 관련 서비스 또는 수업 안내로 연결됩니다. 디자인을 살펴보고 궁금한 점이 있으면 Neko에게 메시지를 보내 주세요.' },
    },
  },
  ja: {
    lang: 'ja', address, hours,
    nav: { designs: 'ネイルデザイン', prices: 'メニュー', courses: 'レッスン', blog: '読みもの', visit: 'アクセス' },
    cta: { book: 'ネイル予約を相談', askCourse: 'レッスンを相談', maps: 'Googleマップを開く', copyAddress: '住所をコピー', sendDesign: 'デザイン写真を送る' },
    hero: { eyebrow: 'ハノイ・チュアボックのネイルスタジオ', tagline: 'あなたらしさを映すネイルアート', intro: '透け感のあるシアーカラー、貝殻のような輝き、繊細な手描きアート。韓国・日本風の可愛らしいデザインをお好みに合わせます。' },
    booking: { title: 'Neko Nailへの連絡方法', hint: '参考写真とご希望の来店時間をお送りください。', channels: ['Facebook', 'Instagram', 'Threads'] },
    pages: {
      home: { title: 'Neko Nail ハノイ | 可愛い韓国・日本風ネイルアート', description: 'ハノイのNeko Nailで、透明感のあるカラーと繊細な韓国・日本風ネイルを。実際のデザインを見てメッセージで予約を相談できます。営業時間09:00–19:30。', h1: 'Neko Nail', answer: 'Neko Nailは11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nộiにあるネイルスタジオです。透け感のある色、パール感、繊細な手描きアートで、お好みに合わせた韓国・日本風ネイルを提案します。実際のデザインをご覧になり、Facebook、Instagram、Threadsから写真とご希望の時間をお送りください。' },
      salon: { title: 'ハノイ ネイルサロン | 韓国・日本風ネイル Neko Nail', description: 'Neko Nailの韓国・日本風ネイルをご覧ください。施術メニュー、営業時間、GoogleマップやGrabに使えるベトナム語の住所を掲載しています。', h1: 'ハノイで自分らしいネイルを', answer: 'Neko Nailは11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nộiにあり、営業時間は09:00–19:30です。4グループ17項目のサービスとVND料金を掲載しています。実際のデザインを選び、Facebook、Instagram、Threadsから参考写真を送ってご相談ください。' },
      course: { title: 'ハノイで学ぶ韓国・日本風ネイル | Neko Nail', description: 'ハノイのNeko Nailで、爪のケア、形の整え方、シアージェルや繊細なアートを学びます。レッスンはメッセージでご相談ください。', h1: '韓国・日本風ネイルアートを基礎から', answer: '爪のケアと形の整え方、ジェルを薄く塗る練習から始めます。シアーカラーやパールの輝き、繊細なラインを組み合わせ、自分らしいデザインに。セルフネイルを楽しみたい方も、ネイリストを目指す方もご相談ください。' },
      contact: { title: 'Neko Nail アクセス | ハノイ・チュアボック', description: 'Neko Nailの住所は11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội。営業時間09:00–19:30。ベトナム語の住所をコピーしてGoogleマップやGrabでお使いください。', h1: 'Neko Nailへのアクセス', answer: 'Neko Nailは11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nộiにあり、営業時間は09:00–19:30です。GoogleマップやGrabにはベトナム語の住所をそのまま入力してください。ご来店前にFacebook、Instagram、Threadsからデザインとご希望の時間をご連絡いただけます。' },
      blog: { title: 'Neko Nail 読みもの | デザイン・ケア・レッスン', description: '実際のネイルデザイン、サービスの説明、初心者向けの学習ノートを掲載。関連記事からサービスやレッスンの案内をご覧いただけます。', h1: 'Neko Nailの読みもの', answer: 'Neko Nailの読みものでは、実際のデザインやサービス、ネイルを始める方への情報をまとめています。各記事から関連するサービスやレッスンの案内に進めます。気になるデザインがあれば、Nekoへメッセージをお送りください。' },
    },
  },
};

export function getCopy(locale: Locale): Copy { return copy[locale]; }
