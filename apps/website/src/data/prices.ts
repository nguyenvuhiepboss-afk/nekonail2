import type { PriceGroup } from './types';

// The demo's popularity labels are pending approval.
export const PRICE_GROUPS: readonly PriceGroup[] = [
  {
    cat: "basic",
    title: {
      vi: "Nail cơ bản",
      en: "Basic nail",
      ko: "기본 케어 · 젤 컬러",
      ja: "基本ケア・ジェル",
    },
    items: [
      {
        id: "nail-care",
        name: {
          vi: "Sửa móng",
          en: "Nail shaping & cuticle care",
          ko: "손톱 손질·케어",
          ja: "ネイルケア・整え",
        },
        price: "30.000 - 50.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "natural-nail-gel-overlay",
        name: {
          vi: "Trải gel móng thật",
          en: "Natural nail gel overlay",
          ko: "내추럴 젤 오버레이",
          ja: "自爪ジェルオーバーレイ",
        },
        price: "20.000 - 50.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "gel-polish",
        name: {
          vi: "Sơn Gel (bao gồm cứng móng)",
          en: "Gel polish (builder base included)",
          ko: "젤 컬러 (보강 젤 포함)",
          ja: "ジェルカラー（補強込み）",
        },
        price: "90.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "multi-color-gel-polish",
        name: {
          vi: "Sơn Gel trơn trên 3 màu (bao gồm cứng móng)",
          en: "Solid gel 3+ colors (builder base included)",
          ko: "3색 이상 원컬러 젤 (보강 젤 포함)",
          ja: "3色以上のワンカラー（補強込み）",
        },
        price: "100.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "gel-removal",
        name: {
          vi: "Phá Gel móng thật, giả",
          en: "Gel / extension removal",
          ko: "젤·팁 제거",
          ja: "ジェル・チップオフ",
        },
        price: "20.000 - 50.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
    ],
  },
  {
    cat: "ext",
    title: {
      vi: "Móng giả",
      en: "Extensions",
      ko: "연장 · 팁",
      ja: "長さ出し・チップ",
    },
    items: [
      {
        id: "glue-on-tips",
        name: {
          vi: "Gắn móng úp (keo dán)",
          en: "Full-cover tips (glue)",
          ko: "일반 풀팁 연장 (글루)",
          ja: "フルチップ装着（グルー）",
        },
        price: "80.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "xgel-tips",
        name: {
          vi: "Gắn móng úp (XGEL)",
          en: "XGEL extensions",
          ko: "XGEL 팁 연장",
          ja: "XGELチップ装着",
        },
        price: "150.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "gel-extensions",
        name: {
          vi: "Nối móng đắp gel",
          en: "Hard gel sculptured extensions",
          ko: "빌더 젤 연장",
          ja: "ジェル長さ出し",
        },
        price: "200.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
      {
        id: "gel-fill",
        name: {
          vi: "Fill Gel",
          en: "Gel refill",
          ko: "젤 리필 (필인)",
          ja: "フィルジェル（お直し）",
        },
        price: "50.000 - 120.000đ",
        unit: {
          vi: "/bộ",
          en: "/set",
          ko: "/세트",
          ja: "/セット",
        },
      },
    ],
  },
  {
    cat: "design",
    title: {
      vi: "Design / Nail art",
      en: "Design / Nail art",
      ko: "디자인 · 아트",
      ja: "デザイン・アート",
    },
    items: [
      {
        id: "gel-art",
        name: {
          vi: "Vẽ Gel / Hoạt hình (tùy chất liệu và độ khó dễ)",
          en: "Gel art / character (by detail)",
          ko: "젤 아트 · 캐릭터 (소재·난이도별)",
          ja: "ジェルアート・キャラ（素材・難度別）",
        },
        price: "5.000 - 120.000đ",
        unit: {
          vi: "/ngón",
          en: "/nail",
          ko: "/손가락",
          ja: "/本",
        },
      },
      {
        id: "raised-gel-art",
        name: {
          vi: "Vẽ nổi / Gel nổi / Hoạt hình nổi",
          en: "3D embossed / raised gel art",
          ko: "엠보·입체 젤 아트",
          ja: "ぷっくり・立体ジェルアート",
        },
        price: "10.000 - 120.000đ",
        unit: {
          vi: "/ngón",
          en: "/nail",
          ko: "/손가락",
          ja: "/本",
        },
      },
      {
        id: "chrome-and-cat-eye",
        name: {
          vi: "Tráng gương, mắt mèo (tùy độ khó, dễ)",
          en: "Chrome mirror / cat-eye gel",
          ko: "미러·자석(캣아이) 젤",
          ja: "ミラー・マグネット（キャッツアイ）",
        },
        price: "10.000 - 25.000đ",
        unit: {
          vi: "/ngón",
          en: "/nail",
          ko: "/손가락",
          ja: "/本",
        },
      },
      {
        id: "marble-and-ombre",
        name: {
          vi: "Loang, vân đá, ombre (tùy độ khó, dễ)",
          en: "Marble, nuance & ombre",
          ko: "마블·대리석·그라데이션",
          ja: "マーブル・ニュアンス・グラデーション",
        },
        price: "10.000 - 25.000đ",
        unit: {
          vi: "/ngón",
          en: "/nail",
          ko: "/손가락",
          ja: "/本",
        },
      },
      {
        id: "decorative-finishes",
        name: {
          vi: "Nhũ flash, khổng tước, foil, sticker, xà cừ, hoa khô, thủy tinh...",
          en: "Flash glitter, foil, shell, dried flowers & glass...",
          ko: "플래시 글리터·포일·자개·드라이플라워 등",
          ja: "フラッシュラメ・ホイル・シェル・押し花等",
        },
        price: "5.000 - 25.000đ",
        unit: {
          vi: "/ngón",
          en: "/nail",
          ko: "/손가락",
          ja: "/本",
        },
      },
    ],
  },
  {
    cat: "charm",
    title: {
      vi: "Đính phụ kiện",
      en: "Charms & stones",
      ko: "파츠 · 스톤",
      ja: "パーツ・ストーン",
    },
    items: [
      {
        id: "small-stones",
        name: {
          vi: "Đá nhỏ, kim loại",
          en: "Small rhinestones & metal studs",
          ko: "작은 스톤·메탈 파츠",
          ja: "小ストーン・メタルパーツ",
        },
        price: "1.000 - 5.000đ",
        unit: {
          vi: "/viên",
          en: "/pc",
          ko: "/개",
          ja: "/個",
        },
      },
      {
        id: "large-stones",
        name: {
          vi: "Đá lớn, đá khối",
          en: "Large crystals & jewels",
          ko: "큰 스톤·빅 파츠",
          ja: "大ストーン・ビジュー",
        },
        price: "10.000 - 40.000đ",
        unit: {
          vi: "/viên",
          en: "/pc",
          ko: "/개",
          ja: "/個",
        },
      },
      {
        id: "charms",
        name: {
          vi: "Charm: Nơ, bướm... (tùy size)",
          en: "Charms: bow, butterfly... (by size)",
          ko: "참 (리본·나비 등, 사이즈별)",
          ja: "チャーム（リボン・蝶など、サイズ別）",
        },
        price: "10.000 - 50.000đ",
        unit: {
          vi: "/viên",
          en: "/pc",
          ko: "/개",
          ja: "/個",
        },
      },
    ],
  }
];
