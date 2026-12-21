import type { APIRoute } from 'astro';
import { absoluteUrl, articleUrl, COURSE_LOCALE_ROUTES, getHreflangForPath, ROUTES, SALON_LOCALE_ROUTES } from '../data/routes';
import { publishedArticles } from '../lib/articles';

const XML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (value: string) => value.replace(/[&<>"']/g, char => XML_ENTITIES[char]);

export const GET: APIRoute = async () => {
  const routes = [
    ROUTES.home, ROUTES.gallery, ROUTES.contact, ROUTES.blog, ROUTES.termsOfService, ROUTES.privacyPolicy,
    ...Object.values(COURSE_LOCALE_ROUTES), ...Object.values(SALON_LOCALE_ROUTES),
  ];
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
      `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeXml(href)}" />`,
    );
    return [
      '  <url>',
      `    <loc>${escapeXml(absoluteUrl(path))}</loc>`,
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
