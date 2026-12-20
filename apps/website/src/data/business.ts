import { ROUTES, SITE_ORIGIN } from './routes';
import type { BookingChannel, LocalizedText, SocialLink, StudioInfo } from './types';

const facebookUrl = 'https://facebook.com/nekonailchuaboc';
const instagramUrl = 'https://www.instagram.com/neko.nail_art';
const tiktokHandle = '@neko.nail';
const threadsUrl = 'https://www.threads.net/@neko.nail_art';

export const SOCIAL_LINKS: readonly SocialLink[] = [
  {
    id: "facebook",
    label: "Facebook",
    handle: "facebook.com/nekonailchuaboc",
    url: facebookUrl,
    iconAssetKey: "fb",
  },
  {
    id: "instagram",
    label: "Instagram",
    handle: "@neko.nail_art",
    url: instagramUrl,
    iconAssetKey: "ig",
  },
  {
    id: "threads",
    label: "Threads",
    handle: "@neko.nail_art",
    url: threadsUrl,
    iconAssetKey: "th",
  },
  {
    id: "tiktok",
    label: "TikTok",
    handle: tiktokHandle,
    url: `https://www.tiktok.com/${tiktokHandle}`,
    iconAssetKey: "tt",
  },
];

export const BOOKING_CHANNELS: readonly BookingChannel[] = [
  {
    id: "facebook",
    label: "Facebook",
    iconAssetKey: "fb",
    subtitle: {
      vi: "Trang tiệm ↗",
      en: "Visit our page ↗",
      ko: "페이지 보기 ↗",
      ja: "ページを見る ↗",
    },
    url: facebookUrl,
    order: 1,
  },
  {
    id: "instagram",
    label: "Instagram",
    iconAssetKey: "ig",
    subtitle: {
      vi: "DM shop ↗",
      en: "DM us ↗",
      ko: "DM 문의 ↗",
      ja: "DM相談 ↗",
    },
    url: instagramUrl,
    order: 2,
  },
  {
    id: "threads",
    label: "Threads",
    iconAssetKey: "th",
    subtitle: {
      vi: "Nhắn tin ↗",
      en: "Message ↗",
      ko: "메시지 ↗",
      ja: "メッセージ ↗",
    },
    url: threadsUrl,
    order: 3,
  },
];

const opens = '09:00';
const closes = '19:30';

export const STUDIO_INFO: StudioInfo = {
  name: "Neko Nail",
  siteUrl: SITE_ORIGIN,
  address: "11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội",
  opens,
  closes,
  hoursDisplay: `${opens}–${closes}`,
  mapsUrl: "https://maps.app.goo.gl/6rMxFxoQB7GnEQpu7",
  mapsEmbedSrc: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d4418.2001385861495!2d105.82537037584054!3d21.00571458856839!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3135ad0047d391cf%3A0x3fa22ee9c919fe6f!2sNeko%20nail!5e1!3m2!1svi!2s!4v1797720470164!5m2!1svi!2s",
  mapsEmbedTitle: {
    vi: "Bản đồ Google Maps đến Neko Nail, 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội",
    en: "Google Maps to Neko Nail, 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội",
    ko: "네코 네일 구글 지도, 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội",
    ja: "Neko NailへのGoogleマップ、11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội",
  },
  locales: ['vi', 'en', 'ko', 'ja'],
  socialLinks: SOCIAL_LINKS,
  bookingChannels: BOOKING_CHANNELS,
  tagline: {
    vi: "Nail art mang dấu ấn riêng",
    en: "Nail art that tells your story",
    ko: "나만의 이야기를 담은 네일 아트",
    ja: "あなたらしさを映すネイルアート",
  },
  styleSummary: {
    vi: "Hàn - Nhật đáng yêu",
    en: "Cute Korean & Japanese",
    ko: "사랑스러운 한·일 감성",
    ja: "可愛い韓日ネイル",
  },
};

interface QuickFact {
  id: string;
  label: LocalizedText;
  value: LocalizedText | string;
  href?: string;
}

export const QUICK_FACTS: readonly QuickFact[] = [
  {
    id: "style",
    label: {
      vi: "Phong cách",
      en: "Signature style",
      ko: "시그니처 스타일",
      ja: "スタイル",
    },
    value: STUDIO_INFO.styleSummary,
    href: "/#mau-nail",
  },
  {
    id: "hours",
    label: {
      vi: "Giờ mở cửa",
      en: "Hours",
      ko: "영업시간",
      ja: "営業時間",
    },
    value: STUDIO_INFO.hoursDisplay,
  },
  {
    id: "area",
    label: {
      vi: "Khu vực",
      en: "Area",
      ko: "위치",
      ja: "エリア",
    },
    value: {
      vi: "Chùa Bộc, Kim Liên",
      en: "Chua Boc, Kim Lien",
      ko: "하노이 쭈아복",
      ja: "チュアボック",
    },
    href: ROUTES.contact,
  },
  {
    id: "languages",
    label: {
      vi: "Hỗ trợ khách",
      en: "Languages",
      ko: "지원 언어",
      ja: "対応言語",
    },
    value: "VI · EN · 한국어 · 日本語",
  },
];
