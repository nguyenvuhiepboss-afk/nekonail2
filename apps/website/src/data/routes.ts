import type { Locale } from './types';

export const SITE_ORIGIN = 'https://nekonail.vn';

export const ROUTES = {
  home: '/',
  gallery: '/mau-nail/',
  pricing: '/lam-nail-chua-boc/',
  courses: '/dao-tao-nail-ha-noi/',
  contact: '/lien-he/',
  blog: '/cam-nang/',
  salonEn: '/en/hanoi-nail-salon/',
  salonKo: '/ko/hanoi-nail-salon/',
  salonJa: '/ja/hanoi-nail-salon/',
  privacyPolicy: '/privacy-policy/',
  termsOfService: '/terms-of-service/',
} as const;

export const SALON_LOCALE_ROUTES: Record<Locale, string> = {
  vi: ROUTES.pricing,
  en: ROUTES.salonEn,
  ko: ROUTES.salonKo,
  ja: ROUTES.salonJa,
};

export const COURSE_LOCALE_ROUTES: Record<Locale, string> = {
  vi: ROUTES.courses,
  en: '/en/nail-classes/',
  ko: '/ko/nail-classes/',
  ja: '/ja/nail-classes/',
};

export interface HreflangAlternate {
  hreflang: Locale | 'x-default';
  href: string;
}

function hreflangAlternates(routes: Record<Locale, string>): readonly HreflangAlternate[] {
  return [
    { hreflang: 'vi', href: absoluteUrl(routes.vi) },
    { hreflang: 'en', href: absoluteUrl(routes.en) },
    { hreflang: 'ko', href: absoluteUrl(routes.ko) },
    { hreflang: 'ja', href: absoluteUrl(routes.ja) },
    { hreflang: 'x-default', href: absoluteUrl(routes.en) },
  ];
}

export const SALON_HREFLANG_ALTERNATES = hreflangAlternates(SALON_LOCALE_ROUTES);
const COURSE_HREFLANG_ALTERNATES = hreflangAlternates(COURSE_LOCALE_ROUTES);
export const SALON_CLUSTER_PATHS = new Set(Object.values(SALON_LOCALE_ROUTES));
export const COURSE_CLUSTER_PATHS = new Set(Object.values(COURSE_LOCALE_ROUTES));

export const NAV_ITEMS = [
  { key: 'mau-nail', href: ROUTES.gallery },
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

export function blogPageUrl(page: number): string {
  return page <= 1 ? ROUTES.blog : `${ROUTES.blog}trang/${page}/`;
}

export function getHreflangForPath(pathname: string): readonly HreflangAlternate[] {
  const normalized = pathname.endsWith('/') ? pathname : `${pathname}/`;
  if (SALON_CLUSTER_PATHS.has(normalized)) return SALON_HREFLANG_ALTERNATES;
  if (COURSE_CLUSTER_PATHS.has(normalized)) return COURSE_HREFLANG_ALTERNATES;
  return [];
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
  if (COURSE_CLUSTER_PATHS.has(normalized)) {
    return COURSE_LOCALE_ROUTES[targetLocale];
  }
  if (targetLocale === 'vi') {
    return currentPath;
  }
  return SALON_LOCALE_ROUTES[targetLocale];
}
