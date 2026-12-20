import type { DesignStyleId, LocalizedText, NailLook } from './types';

export const HERO_LOOK: NailLook = {
  id: "jelly-swirl",
  assetKey: "hero",
  title: {
    vi: "Màu thạch và nét xoắn",
    en: "Syrup shades & swirl lines",
    ko: "시럽 컬러와 소용돌이",
    ja: "シアーカラーと渦巻き",
  },
  alt: {
    vi: "Cận cảnh hai bàn tay với móng hồng thạch, vàng hổ phách và hai nét xoắn mảnh",
    en: "Close-up of two hands with sheer pink and amber nails and fine spiral accents",
    ko: "투명한 핑크와 호박빛 컬러, 가는 소용돌이 무늬를 담은 두 손의 네일",
    ja: "透け感のあるピンクと琥珀色に細い渦巻き模様を添えた両手のネイル",
  },
  instagramUrl: "https://www.instagram.com/p/DgZ9Rz4o-7O/?img_index=1"
};

export const GALLERY_LOOKS: readonly NailLook[] = [
  {
    id: "pastel-pearl",
    assetKey: "look1",
    style: "sparkle",
    title: {
      vi: "Ánh trai phối pastel",
      en: "Pastel pearl",
      ko: "파스텔 펄",
      ja: "パステルパール",
    },
    alt: {
      vi: "Móng ánh trai phối xanh pastel và ren trắng mảnh",
      en: "Pearlescent nails with pastel blue and fine white lace",
      ko: "파스텔 블루와 가느다란 흰색 레이스를 더한 진주빛 네일",
      ja: "パステルブルーと繊細な白いレースを合わせたパールネイル",
    },
    instagramUrl: "https://www.instagram.com/p/DfCZcfxGUVS/?img_index=1",
    order: 1
  },
  {
    id: "cherry-flower",
    assetKey: "look2",
    style: "art",
    title: {
      vi: "Đỏ cherry điểm hoa",
      en: "Cherry floral",
      ko: "체리 레드 플라워",
      ja: "チェリーレッドの花柄",
    },
    alt: {
      vi: "Móng đỏ cherry điểm hoa vẽ tay",
      en: "Cherry-red nails with hand-painted flowers",
      ko: "손으로 그린 꽃을 더한 체리 레드 네일",
      ja: "手描きの花を添えたチェリーレッドのネイル",
    },
    instagramUrl: "https://www.instagram.com/p/Dg2Zg9IowjL/?img_index=1",
    order: 2
  },
  {
    id: "pearl-flower",
    assetKey: "look3",
    style: "sparkle",
    title: {
      vi: "Ánh ngọc điểm hoa",
      en: "Lily pearl",
      ko: "플라워 펄",
      ja: "フラワーパール",
    },
    alt: {
      vi: "Móng hoa loa kèn trắng trên nền sữa và ánh xà cừ",
      en: "White lilies on a milky base with pearlescent shimmer",
      ko: "우윳빛 베이스에 흰 백합과 자개빛을 더한 네일",
      ja: "ミルキーなベースに白いユリとシェルの輝きを合わせたネイル",
    },
    instagramUrl: "https://www.instagram.com/p/DgIRwv8Iydz/?img_index=1",
    order: 3
  },
  {
    id: "fig-red",
    assetKey: "look4",
    style: "soft",
    title: {
      vi: "Đỏ sung trong veo",
      en: "Sheer fig red",
      ko: "시어 무화과 레드",
      ja: "透け感のあるイチジクレッド",
    },
    alt: {
      vi: "Móng đỏ sung trong veo chuyển sắc ombre",
      en: "Translucent fig-red ombré nails",
      ko: "투명한 무화과빛 레드 그라데이션 네일",
      ja: "透け感のあるイチジク色のグラデーションネイル",
    },
    instagramUrl: "https://www.instagram.com/p/DfjO_nlGXPR/?img_index=1",
    order: 4
  },
  {
    id: "amber-brown",
    assetKey: "look5",
    style: "soft",
    title: {
      vi: "Nâu hổ phách",
      en: "Amber brown",
      ko: "앰버 브라운",
      ja: "アンバーブラウン",
    },
    alt: {
      vi: "Móng tông nâu hổ phách ấm",
      en: "Nails in a warm amber-brown shade",
      ko: "따뜻한 앰버 브라운 톤의 네일",
      ja: "温かみのあるアンバーブラウンのネイル",
    },
    instagramUrl: "https://www.instagram.com/p/DdT_VHUmvtl/?img_index=1",
    order: 5
  },
  {
    id: "smoky-flower",
    assetKey: "look6",
    style: "art",
    title: {
      vi: "Nâu khói điểm hoa",
      en: "Smoky brown floral",
      ko: "스모키 브라운 플라워",
      ja: "スモーキーブラウンの花柄",
    },
    alt: {
      vi: "Móng nâu khói điểm hoa tinh tế",
      en: "Smoky-brown nails with delicate flowers",
      ko: "섬세한 꽃을 더한 스모키 브라운 네일",
      ja: "繊細な花を添えたスモーキーブラウンのネイル",
    },
    instagramUrl: "https://www.instagram.com/p/DcnFqdWkRye/?img_index=1",
    order: 6
  }
];

export const GALLERY_FILTERS: Record<'all' | DesignStyleId, LocalizedText> = {
  all: {
    vi: "Tất cả",
    en: "All",
    ko: "전체",
    ja: "すべて",
  },
  soft: {
    vi: "Trong trẻo",
    en: "Sheer & soft",
    ko: "시럽·내추럴",
    ja: "シアー・ナチュラル",
  },
  sparkle: {
    vi: "Lấp lánh",
    en: "Pearl & sparkle",
    ko: "글리터·진주",
    ja: "パール・きらめき",
  },
  art: {
    vi: "Cá tính",
    en: "Statement art",
    ko: "유니크 아트",
    ja: "個性派アート",
  }
};

// Filenames resolve from src/assets/images/.
export const LOOK_IMAGE_FILES: Record<NailLook['assetKey'], string> = {
  hero: "hero-jelly-swirl.webp",
  look1: "look-1-pastel-pearl.webp",
  look2: "look-2-cherry-flower.webp",
  look3: "look-3-pearl-flower.webp",
  look4: "look-4-fig-red.webp",
  look5: "look-5-amber-brown.webp",
  look6: "look-6-smoky-flower.webp"
};
