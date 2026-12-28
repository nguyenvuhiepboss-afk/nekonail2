import type { ArticlesSnapshot, Locale, PublicArticleRecord, PublicArticleSummary } from '../../src/data/types';
import { ARTICLE_CATEGORIES, SUPPORTED_LOCALES, type McpEnv } from './types';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface LoadedArticles {
  available: boolean;
  generatedAt: string | null;
  articles: PublicArticleRecord[];
}

function isValidLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

function isPublishedRecord(value: unknown): value is PublicArticleRecord {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const rec = value as Record<string, unknown>;

  // Defense in depth: never leak non-published entries even if a snapshot accidentally contains one.
  if ('status' in rec && rec.status !== 'published') {
    return false;
  }

  if (typeof rec.slug !== 'string' || !SLUG_RE.test(rec.slug)) {
    return false;
  }
  if (!isValidLocale(rec.locale)) {
    return false;
  }
  if (typeof rec.title !== 'string' || rec.title.length === 0) {
    return false;
  }
  if (typeof rec.description !== 'string') {
    return false;
  }
  if (typeof rec.category !== 'string' || !(ARTICLE_CATEGORIES as readonly string[]).includes(rec.category)) {
    return false;
  }
  if (typeof rec.body !== 'string') {
    return false;
  }
  if (typeof rec.targetPath !== 'string' || !rec.targetPath.startsWith('/')) {
    return false;
  }
  if (typeof rec.url !== 'string') {
    return false;
  }
  return true;
}

export async function loadPublishedArticles(
  env: McpEnv,
  requestUrl: string,
): Promise<LoadedArticles> {
  if (!env.ASSETS) {
    return { available: false, generatedAt: null, articles: [] };
  }

  let response: Response;
  try {
    const snapshotUrl = new URL('/data/articles.json', requestUrl);
    response = await env.ASSETS.fetch(snapshotUrl);
  } catch {
    return { available: false, generatedAt: null, articles: [] };
  }

  if (!response.ok) {
    return { available: false, generatedAt: null, articles: [] };
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return { available: false, generatedAt: null, articles: [] };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { available: false, generatedAt: null, articles: [] };
  }

  const snapshot = parsed as Partial<ArticlesSnapshot>;
  const rawList = Array.isArray(snapshot.articles) ? snapshot.articles : [];
  const articles = rawList.filter(isPublishedRecord);

  // Newest publishedAt (falling back to updatedAt) first when dates exist.
  const primaryTime = (article: PublicArticleRecord) => {
    const raw = article.publishedAt ?? article.updatedAt;
    const ms = raw ? Date.parse(raw) : 0;
    return Number.isFinite(ms) ? ms : 0;
  };
  const secondaryTime = (article: PublicArticleRecord) => {
    const raw = article.updatedAt ?? article.publishedAt;
    const ms = raw ? Date.parse(raw) : 0;
    return Number.isFinite(ms) ? ms : 0;
  };
  articles.sort((a, b) =>
    (primaryTime(b) - primaryTime(a))
    || (secondaryTime(b) - secondaryTime(a))
    || a.slug.localeCompare(b.slug),
  );

  return {
    available: true,
    generatedAt: typeof snapshot.generatedAt === 'string' ? snapshot.generatedAt : null,
    articles,
  };
}

export function toArticleSummary(article: PublicArticleRecord): PublicArticleSummary {
  const { body: _body, ...summary } = article;
  return summary;
}

export function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 80 && SLUG_RE.test(value);
}
