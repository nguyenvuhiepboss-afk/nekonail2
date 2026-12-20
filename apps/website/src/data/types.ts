export type Locale = 'vi' | 'en' | 'ko' | 'ja';

export type LocalizedText = Record<Locale, string>;

export type PriceCategoryId = 'basic' | 'ext' | 'design' | 'charm';

export type DesignStyleId = 'soft' | 'sparkle' | 'art';

export type ArticleCategory = 'Mẫu nail' | 'Chăm sóc móng' | 'Học nail';

export type ArticleStatus = 'draft' | 'review' | 'published';

export type BookingPlatformId = 'facebook' | 'instagram' | 'threads';

export type SocialPlatformId = BookingPlatformId | 'tiktok';

export interface SocialLink {
  id: SocialPlatformId;
  label: string;
  handle: string;
  url: string;
  iconAssetKey: 'fb' | 'ig' | 'th' | 'tt';
}

export interface BookingChannel {
  id: BookingPlatformId;
  label: string;
  subtitle: LocalizedText;
  url: string;
  iconAssetKey: 'fb' | 'ig' | 'th';
  /** Strict order enforced by spec: 1. Facebook, 2. Instagram, 3. Threads */
  order: 1 | 2 | 3;
}

export interface StudioInfo {
  name: string;
  siteUrl: string;
  address: string;
  hoursDisplay: string;
  opens: string;
  closes: string;
  mapsUrl: string;
  mapsEmbedSrc: string;
  mapsEmbedTitle: LocalizedText;
  locales: readonly Locale[];
  socialLinks: readonly SocialLink[];
  bookingChannels: readonly BookingChannel[];
  /** Intentionally excludes price from hero/title/meta/facts/mobile bar */
  tagline: LocalizedText;
  styleSummary: LocalizedText;
}

export interface PriceItem {
  id: string;
  name: LocalizedText;
  price: string;
  unit: LocalizedText;
  popular?: boolean;
}

export interface PriceGroup {
  cat: PriceCategoryId;
  title: LocalizedText;
  items: readonly PriceItem[];
}

export interface NailLook {
  id: string;
  assetKey: 'hero' | 'look1' | 'look2' | 'look3' | 'look4' | 'look5' | 'look6';
  style?: DesignStyleId;
  title: LocalizedText;
  alt: LocalizedText;
  instagramUrl: string;
  /** Gallery display order (1-6); omitted for hero */
  order?: 1 | 2 | 3 | 4 | 5 | 6;
}

export interface CourseOverview {
  audienceGroups: readonly { title: LocalizedText; description: LocalizedText }[];
  tracks: readonly { id: string; title: LocalizedText; description: LocalizedText }[];
  practiceStages: readonly { step: number; title: LocalizedText; description: LocalizedText }[];
  studioReasons: readonly { title: LocalizedText; description: LocalizedText }[];
  trialSteps: readonly { step: number; title: LocalizedText; description: LocalizedText }[];
  photoSlots: readonly { id: string; label: LocalizedText; hint: LocalizedText }[];
  pendingFields: readonly string[];
}

export interface FaqItem {
  id: string;
  question: LocalizedText;
  answer: LocalizedText;
  showBookingChips?: boolean;
}

/** Public JSON snapshot emitted at build time for Remote MCP (published only) */
export interface PublicArticleSummary {
  slug: string;
  locale: Locale;
  intentId: string;
  title: string;
  description: string;
  category: ArticleCategory;
  author: string;
  publishedAt?: string;
  updatedAt?: string;
  cover?: string;
  coverAlt: string;
  sources: readonly string[];
  targetPath: string;
  url: string;
}

export interface PublicArticleRecord extends PublicArticleSummary {
  body: string;
}

export interface ArticlesSnapshot {
  generatedAt: string;
  articles: readonly PublicArticleRecord[];
}
