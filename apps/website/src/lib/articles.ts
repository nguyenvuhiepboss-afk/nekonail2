import { getCollection, type CollectionEntry } from 'astro:content';
import { GALLERY_LOOKS, HERO_LOOK } from '../data/gallery';
import { BLOG_PAGE_SIZE, paginateArticles, sortArticlesNewestFirst, type PaginatedResult } from './article-pagination';
import { lookImages } from './images';

export { BLOG_PAGE_SIZE, paginateArticles, sortArticlesNewestFirst, type PaginatedResult };

export async function publishedArticles() {
  const articles = await getCollection('articles', ({ data }) => data.status === 'published');
  const slugs = new Set<string>();

  for (const { data } of articles) {
    if (slugs.has(data.slug)) throw new Error(`Duplicate published article URL: /cam-nang/${data.slug}/`);
    slugs.add(data.slug);
  }

  return sortArticlesNewestFirst(articles);
}

export function articleLook(data: CollectionEntry<'articles'>['data']) {
  return [HERO_LOOK, ...GALLERY_LOOKS].find(look => data.sources.includes(look.instagramUrl));
}

export function articleCover(data: CollectionEntry<'articles'>['data']) {
  const look = articleLook(data);
  return data.coverImage || data.cover || (look ? lookImages[look.assetKey] : undefined);
}
