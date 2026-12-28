export const BLOG_PAGE_SIZE = 15;

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface ArticleDateFields {
  slug: string;
  publishedAt?: Date | string;
  updatedAt?: Date | string;
}

function toTimestamp(value?: Date | string): number {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function sortArticlesNewestFirst<T extends { data: ArticleDateFields }>(articles: readonly T[]): T[] {
  return [...articles].sort((a, b) => {
    const primaryDiff = toTimestamp(b.data.publishedAt ?? b.data.updatedAt)
      - toTimestamp(a.data.publishedAt ?? a.data.updatedAt);
    if (primaryDiff !== 0) return primaryDiff;

    const secondaryDiff = toTimestamp(b.data.updatedAt ?? b.data.publishedAt)
      - toTimestamp(a.data.updatedAt ?? a.data.publishedAt);
    if (secondaryDiff !== 0) return secondaryDiff;

    return a.data.slug.localeCompare(b.data.slug);
  });
}

export function paginateArticles<T>(
  articles: readonly T[],
  page: number,
  pageSize = BLOG_PAGE_SIZE,
): PaginatedResult<T> {
  const totalItems = articles.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, Math.trunc(page)), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: articles.slice(start, start + pageSize),
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
  };
}
