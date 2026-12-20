import type { Locale } from './types';

export const SITE_ORIGIN = 'https://nekonail.vn';

export const ROUTES = {
  home: '/',
  pricing: '/lam-nail-chua-boc/',
  courses: '/dao-tao-nail-ha-noi/',
  contact: '/lien-he/',
  blog: '/cam-nang/',
  salonEn: '/en/hanoi-nail-salon/',
  salonKo: '/ko/hanoi-nail-salon/',
  salonJa: '/ja/hanoi-nail-salon/',
  privacyPolicy: '/privacy-policy',
  termsOfService: '/terms-of-service',
} as const;

export const SALON_LOCALE_ROUTES: Record<Locale, string> = {
  vi: ROUTES.pricing,
  en: ROUTES.salonEn,
  ko: ROUTES.salonKo,
  ja: ROUTES.salonJa,
};

export interface HreflangAlternate {
  hreflang: Locale | 'x-default';
  href: string;
}

/**
 * Bidirectional hreflang cluster strictly for the 4 truly equivalent salon pages.
 * x-default points to the English international landing page for unmatched locales.
 */
export const SALON_HREFLANG_ALTERNATES: readonly HreflangAlternate[] = [
  { hreflang: 'vi', href: `${SITE_ORIGIN}${SALON_LOCALE_ROUTES.vi}` },
  { hreflang: 'en', href: `${SITE_ORIGIN}${SALON_LOCALE_ROUTES.en}` },
  { hreflang: 'ko', href: `${SITE_ORIGIN}${SALON_LOCALE_ROUTES.ko}` },
  { hreflang: 'ja', href: `${SITE_ORIGIN}${SALON_LOCALE_ROUTES.ja}` },
  { hreflang: 'x-default', href: `${SITE_ORIGIN}${SALON_LOCALE_ROUTES.en}` },
];

export const SALON_CLUSTER_PATHS = new Set<string>(Object.values(SALON_LOCALE_ROUTES));

export const NAV_ITEMS = [
  { key: 'mau-nail', href: '/#mau-nail' },
  { key: 'bang-gia', href: ROUTES.pricing },
  { key: 'hoc-nail', href: ROUTES.courses },
  { key: 'blog', href: ROUTES.blog },
  { key: 'lien-he', href: ROUTES.contact },
] as const;

export function absoluteUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${SITE_ORIGIN}${normalized}`;
}

export function articleUrl(slug: string): string {
  return `${ROUTES.blog}${slug}/`;
}

export function getHreflangForPath(pathname: string): readonly HreflangAlternate[] {
  const normalized = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return SALON_CLUSTER_PATHS.has(normalized) ? SALON_HREFLANG_ALTERNATES : [];
}

/**
 * Maps locale switcher links from any page to real static URLs (works with JS off).
 * Non-localized Vietnamese pages switch into the localized salon landing page.
 */
export function getLocaleSwitchHref(currentPath: string, targetLocale: Locale): string {
  const normalized = currentPath.endsWith('/') ? currentPath : `${currentPath}/`;
  if (SALON_CLUSTER_PATHS.has(normalized)) {
    return SALON_LOCALE_ROUTES[targetLocale];
  }
  if (targetLocale === 'vi') {
    return currentPath;
  }
  return SALON_LOCALE_ROUTES[targetLocale];
}
