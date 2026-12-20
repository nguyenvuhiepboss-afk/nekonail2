import type { APIRoute } from 'astro';
import { absoluteUrl, articleUrl, getHreflangForPath, ROUTES, SALON_LOCALE_ROUTES } from '../data/routes';
import { publishedArticles } from '../lib/articles';

export const GET: APIRoute = async () => {
  const routes = [ROUTES.home, ROUTES.courses, ROUTES.contact, ROUTES.blog, ...Object.values(SALON_LOCALE_ROUTES)];
  const articles = await publishedArticles();
  const pages = [
    ...routes.map(path => ({ path, updated: undefined })),
    ...articles.map(({ data }) => ({
      path: articleUrl(data.slug),
      updated: data.updatedAt ?? data.publishedAt,
    })),
  ];
  const urls = pages.map(({ path, updated }) => {
    const alternatives = getHreflangForPath(path).map(({ hreflang, href }) =>
      `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}" />`,
    );
    return [
      '  <url>',
      `    <loc>${absoluteUrl(path)}</loc>`,
      ...(updated ? [`    <lastmod>${updated.toISOString().slice(0, 10)}</lastmod>`] : []),
      ...alternatives,
      '  </url>',
    ].join('\n');
  });

  return new Response([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
  ].join('\n'), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
