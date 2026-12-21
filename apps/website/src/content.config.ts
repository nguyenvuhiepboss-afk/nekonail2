import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const articles = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/articles' }),
  schema: ({ image }) => z.object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    locale: z.enum(['vi', 'en', 'ko', 'ja']).default('vi'),
    intentId: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1).max(200),
    category: z.enum(['Mẫu nail', 'Chăm sóc móng', 'Học nail']),
    author: z.string().default('Neko Nail'),
    publishedAt: z.coerce.date().optional(),
    updatedAt: z.coerce.date().optional(),
    cover: z.string().optional(),
    coverImage: image().optional(),
    coverCaption: z.string().optional(),
    cta: z.object({
      intro: z.string().min(1),
      label: z.string().min(1),
      href: z.string().regex(/^\/(?!\/)/),
      id: z.string().min(1),
      intent: z.enum(['contact', 'gallery', 'service']),
    }).optional(),
    coverAlt: z.string().min(1),
    sources: z.array(z.string().url()).default([]),
    targetPath: z.string().startsWith('/'),
    status: z.enum(['draft', 'review', 'published']).default('draft'),
  }),
});

export const collections = { articles };
