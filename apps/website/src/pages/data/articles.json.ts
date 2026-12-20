import type { APIRoute } from 'astro';
import { absoluteUrl, articleUrl } from '../../data/routes';
import type { ArticlesSnapshot, PublicArticleRecord } from '../../data/types';
import { articleCover, publishedArticles } from '../../lib/articles';

export const GET: APIRoute = async () => {
  const entries = (await publishedArticles()).filter(({ data }) => data.status === 'published');

  const articles: PublicArticleRecord[] = entries.map((entry) => {
    const { data } = entry;
    const resolvedCover = articleCover(data);
    const cover = typeof resolvedCover === 'string' ? resolvedCover : resolvedCover?.src;

    return {
      slug: data.slug,
      locale: data.locale,
      intentId: data.intentId,
      title: data.title,
      description: data.description,
      category: data.category,
      author: data.author,
      ...(data.publishedAt ? { publishedAt: data.publishedAt.toISOString() } : {}),
      ...(data.updatedAt ? { updatedAt: data.updatedAt.toISOString() } : {}),
      ...(cover ? { cover } : {}),
      coverAlt: data.coverAlt,
      sources: [...data.sources],
      targetPath: data.targetPath,
      url: absoluteUrl(articleUrl(data.slug)),
      body: (entry.body ?? '').trim(),
    };
  });

  const snapshot: ArticlesSnapshot = {
    generatedAt: new Date().toISOString(),
    articles,
  };

  return new Response(JSON.stringify(snapshot, null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
