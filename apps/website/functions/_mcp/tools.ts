import { BOOKING_CHANNELS, STUDIO_INFO } from '../../src/data/business';
import { COURSE_OVERVIEW, COURSE_PENDING_NOTE } from '../../src/data/courses';
import { GALLERY_LOOKS, HERO_LOOK, LOOK_IMAGE_FILES } from '../../src/data/gallery';
import { PRICE_GROUPS } from '../../src/data/prices';
import { COURSE_LOCALE_ROUTES, ROUTES, absoluteUrl } from '../../src/data/routes';
import type {
  ArticleCategory,
  DesignStyleId,
  Locale,
  PriceCategoryId,
} from '../../src/data/types';
import { isValidSlug, loadPublishedArticles, toArticleSummary } from './articles';
import {
  ARTICLE_CATEGORIES,
  SUPPORTED_LOCALES,
  type McpEnv,
  type McpToolCallResult,
  type McpToolDefinition,
} from './types';

const PRICE_CATEGORIES: readonly PriceCategoryId[] = ['basic', 'ext', 'design', 'charm'];
const DESIGN_STYLES: readonly DesignStyleId[] = ['soft', 'sparkle', 'art'];
const UPDATE_SECTIONS = ['hours', 'pricing', 'course', 'social', 'note'] as const;
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_BRANCH_RE = /^[A-Za-z0-9_./-]+$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_BODY_CHARS = 50_000;
const GITHUB_TIMEOUT_MS = 10_000;

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'get_studio_info',
    title: 'Get studio info',
    description:
      'Return Neko Nail public studio information: name, cute Korean-Japanese style positioning, address, opening hours (09:00–19:30), Google Maps link, supported languages, and official social links.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Preferred language for localized descriptions (default: vi).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_services',
    title: 'List services & reference prices',
    description:
      'List all 17 approved Neko Nail reference service items in VND from the studio price list, optionally filtered by category.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: [...PRICE_CATEGORIES],
          description: 'Optional service category filter: basic, ext, design, or charm.',
        },
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Preferred language for service names and units (default: vi).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_designs',
    title: 'List nail designs',
    description:
      'List the 6 approved featured nail designs in gallery order with style tag, alt description, asset path, and original Instagram link.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        style: {
          type: 'string',
          enum: [...DESIGN_STYLES],
          description: 'Optional style filter: soft, sparkle, or art.',
        },
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Preferred language for titles and alt text (default: vi).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_articles',
    title: 'List published articles',
    description:
      'List published blog articles under /cam-nang/. Draft and review articles are never returned.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: [...ARTICLE_CATEGORIES],
          description: 'Optional article category filter.',
        },
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Optional locale filter.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_article',
    title: 'Get published article',
    description:
      'Return the full Markdown/text content and related service route for a single published article by slug. Draft and review articles are never returned.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
          description: 'Article URL slug (lowercase ASCII letters, digits, and hyphens).',
        },
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Optional locale disambiguator (default: vi).',
        },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_course_overview',
    title: 'Get nail course overview',
    description:
      'Return Neko Nail learning paths, practice stages, studio guidance, consultation channels and pending schedule details.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Preferred language for course overview (default: vi).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_booking_links',
    title: 'Get direct booking links',
    description:
      'Return the exact 3 direct booking channels in required order: Facebook Messenger, Instagram DM, and Threads. Optionally attach a referenced design.',
    access: 'public',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Preferred language for channel labels and guidance (default: vi).',
        },
        designId: {
          type: 'string',
          description: 'Optional design ID from list_designs (or jelly-swirl) to reference.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_article_draft',
    title: 'Create or update article draft (Admin)',
    description:
      'Create or update a Markdown blog draft under apps/website/src/content/articles/<locale>/<slug>.md with status forced to draft (never auto-published). Requires Authorization: Bearer token from Cloudflare Secret MCP_ADMIN_TOKEN.',
    access: 'admin',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
          maxLength: 80,
          description: 'Lowercase ASCII slug.',
        },
        locale: {
          type: 'string',
          enum: [...SUPPORTED_LOCALES],
          description: 'Article locale (default: vi).',
        },
        intentId: { type: 'string', minLength: 1, maxLength: 80 },
        title: { type: 'string', minLength: 1, maxLength: 160 },
        description: { type: 'string', minLength: 1, maxLength: 200 },
        category: { type: 'string', enum: [...ARTICLE_CATEGORIES] },
        author: { type: 'string', minLength: 1, maxLength: 80 },
        coverAlt: { type: 'string', minLength: 1, maxLength: 200 },
        sources: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 20,
          description: 'Optional HTTPS reference URLs.',
        },
        targetPath: {
          type: 'string',
          description: 'Internal target route starting with a single /.',
        },
        body: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_BODY_CHARS,
          description: 'Markdown body content.',
        },
      },
      required: ['slug', 'intentId', 'title', 'description', 'category', 'coverAlt', 'targetPath', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_studio_data',
    title: 'Propose studio data update (Admin)',
    description:
      'Validate and record a pending-review update proposal for approved studio data (hours, pricing, course, social, or note). Does not directly overwrite production static files without review. Requires Authorization: Bearer token from Cloudflare Secret MCP_ADMIN_TOKEN.',
    access: 'admin',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: [...UPDATE_SECTIONS],
          description: 'Data section to propose an update for.',
        },
        summary: {
          type: 'string',
          minLength: 1,
          maxLength: 300,
          description: 'Short human-readable reason for the proposed change.',
        },
        changes: {
          type: 'object',
          description: 'Structured payload per section. Course accepts positive integers for sessionCount, sessionDuration (minutes), and classSize, or VI/EN/KO/JA text maps for schedule, trialPolicy and deferralPolicy. Note accepts text and optional locale. Social accepts facebook, instagram, threads and tiktok profile URLs.',
        },
      },
      required: ['section', 'summary', 'changes'],
      additionalProperties: false,
    },
  },
];

export const MCP_TOOLS_BY_NAME = new Map<string, McpToolDefinition>(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);

function jsonResult(data: Record<string, unknown>, isError = false): McpToolCallResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
    ...(isError ? { isError: true } : {}),
  };
}

function errorResult(message: string, code: string): McpToolCallResult {
  return jsonResult({ error: { code, message } }, true);
}

function parseLocale(value: unknown, fallback: Locale = 'vi'): Locale | null {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)) {
    return value as Locale;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasForbiddenKeys(value: unknown, depth = 0): boolean {
  if (depth > 8) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKeys(item, depth + 1));
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenKeys((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function isHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.length > 0 &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
}

function isSafeInternalPath(raw: string): boolean {
  if (
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    /[\x00-\x1f\x7f\\]/.test(raw) ||
    raw.includes('..') ||
    raw.length > 200
  ) {
    return false;
  }
  try {
    return new URL(raw, 'https://nekonail.vn').origin === 'https://nekonail.vn';
  } catch {
    return false;
  }
}

function assertNonEmptyString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) {
    return null;
  }
  return trimmed;
}

function encodeBase64Utf8(content: string): string {
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function formatArticleMarkdown(data: {
  slug: string;
  locale: Locale;
  intentId: string;
  title: string;
  description: string;
  category: ArticleCategory;
  author: string;
  coverAlt: string;
  sources: string[];
  targetPath: string;
  body: string;
}): string {
  // JSON.stringify produces valid escaped YAML double-quoted scalars, preventing frontmatter injection.
  const lines = [
    '---',
    `slug: ${JSON.stringify(data.slug)}`,
    `locale: ${JSON.stringify(data.locale)}`,
    `intentId: ${JSON.stringify(data.intentId)}`,
    `title: ${JSON.stringify(data.title)}`,
    `description: ${JSON.stringify(data.description)}`,
    `category: ${JSON.stringify(data.category)}`,
    `author: ${JSON.stringify(data.author)}`,
    `coverAlt: ${JSON.stringify(data.coverAlt)}`,
    'sources:',
    ...data.sources.map((src) => `  - ${JSON.stringify(src)}`),
    `targetPath: ${JSON.stringify(data.targetPath)}`,
    'status: "draft"',
    '---',
    '',
    data.body.trim(),
    '',
  ];
  return lines.join('\n');
}

const BOOKING_GUIDANCE: Record<Locale, string> = {
  vi: 'Chọn Facebook, Instagram hoặc Threads để nhắn trực tiếp cho Neko Nail. Không cần điền form ngày giờ hay sao chép tin nhắn mẫu.',
  en: 'Choose Facebook, Instagram, or Threads to message Neko Nail directly. No date/time form or template copying required.',
  ko: 'Facebook, Instagram, Threads 중 편한 채널로 네코 네일에 바로 문의해 주세요.',
  ja: 'Facebook・Instagram・Threadsから直接Neko Nailへご連絡ください。',
};

const PRICE_NOTE: Record<Locale, string> = {
  vi: 'Bảng giá VND mang tính tham khảo; mức phí cuối cùng tùy mẫu thiết kế và chất liệu thực tế.',
  en: 'VND prices are reference rates; final total depends on selected design and materials.',
  ko: 'VND 가격은 참고용이며, 최종 금액은 디자인과 소재에 따라 달라집니다.',
  ja: 'VND表記の参考価格です。最終金額はデザインと素材により異なります。',
};

export function handleGetStudioInfo(args: Record<string, unknown>): McpToolCallResult {
  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  return jsonResult({
    name: STUDIO_INFO.name,
    siteUrl: STUDIO_INFO.siteUrl,
    locale,
    tagline: STUDIO_INFO.tagline[locale],
    styleSummary: STUDIO_INFO.styleSummary[locale],
    address: STUDIO_INFO.address,
    opens: STUDIO_INFO.opens,
    closes: STUDIO_INFO.closes,
    hours: STUDIO_INFO.hoursDisplay,
    mapsUrl: STUDIO_INFO.mapsUrl,
    mapsEmbedSrc: STUDIO_INFO.mapsEmbedSrc,
    languages: STUDIO_INFO.locales,
    socialLinks: STUDIO_INFO.socialLinks.map((s) => ({
      id: s.id,
      label: s.label,
      handle: s.handle,
      url: s.url,
    })),
    routes: {
      home: absoluteUrl(ROUTES.home),
      pricing: absoluteUrl(ROUTES.pricing),
      courses: absoluteUrl(COURSE_LOCALE_ROUTES[locale]),
      contact: absoluteUrl(ROUTES.contact),
      blog: absoluteUrl(ROUTES.blog),
      salonEn: absoluteUrl(ROUTES.salonEn),
      salonKo: absoluteUrl(ROUTES.salonKo),
      salonJa: absoluteUrl(ROUTES.salonJa),
    },
  });
}

export function handleListServices(args: Record<string, unknown>): McpToolCallResult {
  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  const category = args.category;
  if (
    category !== undefined &&
    (typeof category !== 'string' || !(PRICE_CATEGORIES as readonly string[]).includes(category))
  ) {
    return errorResult('Invalid category. Supported: basic, ext, design, charm.', 'INVALID_ARGUMENT');
  }

  const groups = PRICE_GROUPS.filter((g) => !category || g.cat === category).map((group) => ({
    category: group.cat,
    title: group.title[locale],
    items: group.items.map((item) => ({
      id: item.id,
      category: group.cat,
      name: item.name[locale],
      price: item.price,
      unit: item.unit[locale],
      ...(item.popular === true ? { popular: true } : {}),
    })),
  }));

  const totalItems = groups.reduce((acc, g) => acc + g.items.length, 0);

  return jsonResult({
    locale,
    currency: 'VND',
    pricingUrl: absoluteUrl(ROUTES.pricing),
    note: PRICE_NOTE[locale],
    totalItems,
    groups,
  });
}

export function handleListDesigns(args: Record<string, unknown>): McpToolCallResult {
  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  const style = args.style;
  if (
    style !== undefined &&
    (typeof style !== 'string' || !(DESIGN_STYLES as readonly string[]).includes(style))
  ) {
    return errorResult('Invalid style. Supported: soft, sparkle, art.', 'INVALID_ARGUMENT');
  }

  const designs = [...GALLERY_LOOKS]
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .filter((look) => !style || look.style === style)
    .map((look) => ({
      id: look.id,
      order: look.order,
      style: look.style,
      title: look.title[locale],
      alt: look.alt[locale],
      imageAsset: LOOK_IMAGE_FILES[look.assetKey],
      instagramUrl: look.instagramUrl,
    }));

  return jsonResult({
    locale,
    galleryUrl: absoluteUrl('/#mau-nail'),
    totalDesigns: designs.length,
    designs,
  });
}

export async function handleListArticles(
  args: Record<string, unknown>,
  env: McpEnv,
  requestUrl: string,
): Promise<McpToolCallResult> {
  const localeFilter = args.locale === undefined ? undefined : parseLocale(args.locale);
  if (localeFilter === null) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  const category = args.category;
  if (
    category !== undefined &&
    (typeof category !== 'string' || !(ARTICLE_CATEGORIES as readonly string[]).includes(category))
  ) {
    return errorResult(
      `Invalid category. Supported: ${ARTICLE_CATEGORIES.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }

  const loaded = await loadPublishedArticles(env, requestUrl);
  const filtered = loaded.articles
    .filter((article) => !localeFilter || article.locale === localeFilter)
    .filter((article) => !category || article.category === category)
    .map(toArticleSummary);

  return jsonResult({
    blogUrl: absoluteUrl(ROUTES.blog),
    snapshotAvailable: loaded.available,
    ...(loaded.generatedAt ? { generatedAt: loaded.generatedAt } : {}),
    totalArticles: filtered.length,
    articles: filtered,
  });
}

export async function handleGetArticle(
  args: Record<string, unknown>,
  env: McpEnv,
  requestUrl: string,
): Promise<McpToolCallResult> {
  if (!isValidSlug(args.slug)) {
    return errorResult('Invalid slug. Use lowercase ASCII letters, digits, and hyphens.', 'INVALID_ARGUMENT');
  }

  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  const loaded = await loadPublishedArticles(env, requestUrl);
  if (!loaded.available) {
    return errorResult(
      'Published articles snapshot (/data/articles.json) is not available yet.',
      'SNAPSHOT_UNAVAILABLE',
    );
  }

  const article = loaded.articles.find((item) => item.slug === args.slug && item.locale === locale);
  if (!article) {
    return errorResult('Published article not found.', 'NOT_FOUND');
  }

  return jsonResult({
    ...article,
    relatedServiceUrl: absoluteUrl(article.targetPath),
  });
}

export function handleGetCourseOverview(args: Record<string, unknown>): McpToolCallResult {
  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  return jsonResult({
    locale,
    courseUrl: absoluteUrl(COURSE_LOCALE_ROUTES[locale]),
    audienceGroups: COURSE_OVERVIEW.audienceGroups.map((g) => ({
      title: g.title[locale],
      description: g.description[locale],
    })),
    tracks: COURSE_OVERVIEW.tracks.map((t) => ({
      id: t.id,
      title: t.title[locale],
      description: t.description[locale],
    })),
    practiceStages: COURSE_OVERVIEW.practiceStages.map((s) => ({
      step: s.step,
      title: s.title[locale],
      description: s.description[locale],
    })),
    studioReasons: COURSE_OVERVIEW.studioReasons.map((r) => ({
      title: r.title[locale],
      description: r.description[locale],
    })),
    trialSteps: COURSE_OVERVIEW.trialSteps.map((s) => ({
      step: s.step,
      title: s.title[locale],
      description: s.description[locale],
    })),
    photoSlots: COURSE_OVERVIEW.photoSlots.map((slot) => ({
      id: slot.id,
      label: slot.label[locale],
      hint: slot.hint[locale],
    })),
    pendingFields: COURSE_OVERVIEW.pendingFields,
    pendingNote: COURSE_PENDING_NOTE[locale],
    bookingChannels: [...BOOKING_CHANNELS]
      .sort((a, b) => a.order - b.order)
      .map((c) => ({
        order: c.order,
        id: c.id,
        label: c.label,
        subtitle: c.subtitle[locale],
        url: c.url,
      })),
  });
}

export function handleGetBookingLinks(args: Record<string, unknown>): McpToolCallResult {
  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  let selectedDesign: Record<string, unknown> | undefined;
  if (args.designId !== undefined) {
    if (typeof args.designId !== 'string' || args.designId.trim().length === 0) {
      return errorResult('designId must be a non-empty string.', 'INVALID_ARGUMENT');
    }
    const allLooks = [HERO_LOOK, ...GALLERY_LOOKS];
    const match = allLooks.find((look) => look.id === args.designId);
    if (!match) {
      return errorResult('Design ID not found.', 'NOT_FOUND');
    }
    selectedDesign = {
      id: match.id,
      title: match.title[locale],
      imageAsset: LOOK_IMAGE_FILES[match.assetKey],
      instagramUrl: match.instagramUrl,
    };
  }

  const channels = [...BOOKING_CHANNELS]
    .sort((a, b) => a.order - b.order)
    .map((channel) => ({
      order: channel.order,
      id: channel.id,
      label: channel.label,
      subtitle: channel.subtitle[locale],
      url: channel.url,
    }));

  return jsonResult({
    locale,
    guidance: BOOKING_GUIDANCE[locale],
    channels,
    ...(selectedDesign ? { selectedDesign } : {}),
  });
}

async function persistDraftToGithub(
  env: McpEnv,
  repoPath: string,
  markdown: string,
  commitMessage: string,
): Promise<{ ok: true; commitSha: string; branch: string } | { ok: false; message: string }> {
  const token = env.GITHUB_TOKEN?.trim();
  const repo = env.GITHUB_REPO?.trim();
  const branch = (env.GITHUB_BRANCH?.trim() || 'main');

  if (!token || !repo || !GITHUB_REPO_RE.test(repo) || !GITHUB_BRANCH_RE.test(branch) || branch.includes('..')) {
    return { ok: false, message: 'Invalid or incomplete GitHub secret configuration.' };
  }

  const apiUrl = `https://api.github.com/repos/${repo}/contents/${repoPath}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'nekonail-mcp-server',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  let existingSha: string | undefined;
  try {
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string };
      if (typeof existing.sha === 'string') {
        existingSha = existing.sha;
      }
    } else if (getRes.status !== 404) {
      return { ok: false, message: `GitHub API lookup failed with HTTP ${getRes.status}.` };
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: commitMessage,
        content: encodeBase64Utf8(markdown),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });

    if (!putRes.ok) {
      return { ok: false, message: `GitHub API write failed with HTTP ${putRes.status}.` };
    }

    const result = (await putRes.json()) as { commit?: { sha?: string } };
    return {
      ok: true,
      commitSha: typeof result.commit?.sha === 'string' ? result.commit.sha : '',
      branch,
    };
  } catch {
    return { ok: false, message: 'GitHub API request failed or timed out.' };
  }
}

export async function handleCreateArticleDraft(
  args: Record<string, unknown>,
  env: McpEnv,
): Promise<McpToolCallResult> {
  if (!isValidSlug(args.slug)) {
    return errorResult('Invalid slug. Use lowercase ASCII letters, digits, and hyphens (max 80 chars).', 'INVALID_ARGUMENT');
  }

  const locale = parseLocale(args.locale);
  if (!locale) {
    return errorResult('Invalid locale. Supported: vi, en, ko, ja.', 'INVALID_ARGUMENT');
  }

  const intentId = assertNonEmptyString(args.intentId, 80);
  const title = assertNonEmptyString(args.title, 160);
  const description = assertNonEmptyString(args.description, 200);
  const coverAlt = assertNonEmptyString(args.coverAlt, 200);
  const body = assertNonEmptyString(args.body, MAX_BODY_CHARS);
  const author = args.author === undefined ? 'Neko Nail' : assertNonEmptyString(args.author, 80);
  const targetPath = typeof args.targetPath === 'string' ? args.targetPath.trim() : '';

  if (!intentId || !title || !description || !coverAlt || !body || !author) {
    return errorResult('Missing or oversized required article fields.', 'INVALID_ARGUMENT');
  }
  if (
    typeof args.category !== 'string' ||
    !(ARTICLE_CATEGORIES as readonly string[]).includes(args.category)
  ) {
    return errorResult(
      `Invalid category. Supported: ${ARTICLE_CATEGORIES.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }
  if (!isSafeInternalPath(targetPath)) {
    return errorResult('targetPath must be an internal path starting with a single /.', 'INVALID_ARGUMENT');
  }

  const sources: string[] = [];
  if (args.sources !== undefined) {
    if (!Array.isArray(args.sources) || args.sources.length > 20) {
      return errorResult('sources must be an array of at most 20 HTTPS URLs.', 'INVALID_ARGUMENT');
    }
    for (const item of args.sources) {
      if (typeof item !== 'string' || !isHttpsUrl(item.trim())) {
        return errorResult('Every source URL must be a valid https:// URL.', 'INVALID_ARGUMENT');
      }
      sources.push(item.trim());
    }
  }

  // Always force draft status — never allow auto-publishing via MCP.
  const markdown = formatArticleMarkdown({
    slug: args.slug,
    locale,
    intentId,
    title,
    description,
    category: args.category as ArticleCategory,
    author,
    coverAlt,
    sources,
    targetPath,
    body,
  });

  const filePath = `apps/website/src/content/articles/${locale}/${args.slug}.md`;

  if (env.DB) {
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO article_drafts (slug, locale, intent_id, title, description, category, author, cover_alt, sources_json, target_path, body, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)
       ON CONFLICT(locale, slug) DO UPDATE SET
         intent_id = excluded.intent_id,
         title = excluded.title,
         description = excluded.description,
         category = excluded.category,
         author = excluded.author,
         cover_alt = excluded.cover_alt,
         sources_json = excluded.sources_json,
         target_path = excluded.target_path,
         body = excluded.body,
         status = 'draft',
         updated_at = excluded.updated_at`,
    )
      .bind(
        args.slug,
        locale,
        intentId,
        title,
        description,
        args.category,
        author,
        coverAlt,
        JSON.stringify(sources),
        targetPath,
        body,
        nowIso,
      )
      .run();

    return jsonResult({
      persisted: true,
      backend: 'd1',
      status: 'draft',
      locale,
      slug: args.slug,
      filePath,
      updatedAt: nowIso,
    });
  }

  if (env.GITHUB_TOKEN?.trim() && env.GITHUB_REPO?.trim()) {
    const gh = await persistDraftToGithub(
      env,
      filePath,
      markdown,
      `chore(website): save article draft ${locale}/${args.slug}`,
    );
    if (!gh.ok) {
      return errorResult(gh.message, 'PERSISTENCE_ERROR');
    }
    return jsonResult({
      persisted: true,
      backend: 'github',
      status: 'draft',
      locale,
      slug: args.slug,
      filePath,
      branch: gh.branch,
      commitSha: gh.commitSha,
    });
  }

  return jsonResult({
    persisted: false,
    storageConfigured: false,
    status: 'draft',
    locale,
    slug: args.slug,
    filePath,
    markdown,
    message:
      'Draft validated with status=draft. Configure GITHUB_TOKEN + GITHUB_REPO or a D1 DB binding in Cloudflare Secrets to persist drafts.',
  });
}

function validateSectionChanges(
  section: (typeof UPDATE_SECTIONS)[number],
  changes: Record<string, unknown>,
): string | null {
  if (section === 'hours') {
    const keys = Object.keys(changes);
    if (keys.some((k) => k !== 'opens' && k !== 'closes')) {
      return 'hours section only accepts opens and closes keys.';
    }
    const opens = changes.opens;
    const closes = changes.closes;
    if (
      typeof opens !== 'string' ||
      typeof closes !== 'string' ||
      !TIME_HHMM_RE.test(opens) ||
      !TIME_HHMM_RE.test(closes)
    ) {
      return 'hours section requires opens and closes in HH:MM 24-hour format.';
    }
    if (opens >= closes) {
      return 'opens must be earlier than closes.';
    }
    return null;
  }

  if (section === 'social') {
    for (const [key, val] of Object.entries(changes)) {
      if (!STUDIO_INFO.socialLinks.some(link => link.id === key)) {
        return 'social section only accepts facebook, instagram, threads and tiktok keys.';
      }
      if (typeof val !== 'string' || val.length > 2048 || !isHttpsUrl(val)) {
        return `social.${key} must be a valid https:// URL (max 2048 chars).`;
      }
    }
    return null;
  }

  if (section === 'course') {
    for (const [key, value] of Object.entries(changes)) {
      if (!COURSE_OVERVIEW.pendingFields.includes(key)) {
        return 'course section only accepts sessionCount, sessionDuration, classSize, schedule, trialPolicy and deferralPolicy.';
      }
      if (key === 'sessionCount' || key === 'sessionDuration' || key === 'classSize') {
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
          return `course.${key} must be a positive integer.`;
        }
      } else if (
        !isPlainObject(value) ||
        Object.keys(value).length !== SUPPORTED_LOCALES.length ||
        !SUPPORTED_LOCALES.every(locale => assertNonEmptyString(value[locale], 500))
      ) {
        return `course.${key} must have non-empty VI, EN, KO and JA text (max 500 chars each).`;
      }
    }
    return null;
  }

  if (section === 'note') {
    if (
      Object.keys(changes).some(key => key !== 'text' && key !== 'locale') ||
      !assertNonEmptyString(changes.text, 1000) ||
      (changes.locale !== undefined && !parseLocale(changes.locale))
    ) {
      return 'note section requires text (max 1000 chars) and accepts an optional vi, en, ko or ja locale.';
    }
    return null;
  }

  if (section === 'pricing') {
    if (!Array.isArray(changes.items) || changes.items.length === 0 || changes.items.length > 50) {
      return 'pricing section requires a non-empty items array (max 50 entries).';
    }
    for (const item of changes.items) {
      if (
        !isPlainObject(item) ||
        !assertNonEmptyString(item.id, 64) ||
        !assertNonEmptyString(item.price, 64)
      ) {
        return 'Each pricing item must include non-empty string id and price (max 64 chars).';
      }
    }
    return null;
  }

  return null;
}

export async function handleUpdateStudioData(
  args: Record<string, unknown>,
  env: McpEnv,
): Promise<McpToolCallResult> {
  if (
    typeof args.section !== 'string' ||
    !(UPDATE_SECTIONS as readonly string[]).includes(args.section)
  ) {
    return errorResult(
      `Invalid section. Supported: ${UPDATE_SECTIONS.join(', ')}.`,
      'INVALID_ARGUMENT',
    );
  }

  const section = args.section as (typeof UPDATE_SECTIONS)[number];
  const summary = assertNonEmptyString(args.summary, 300);
  if (!summary) {
    return errorResult('summary is required (max 300 chars).', 'INVALID_ARGUMENT');
  }

  if (!isPlainObject(args.changes) || Object.keys(args.changes).length === 0) {
    return errorResult('changes must be a non-empty object.', 'INVALID_ARGUMENT');
  }

  if (hasForbiddenKeys(args.changes)) {
    return errorResult('Invalid keys in changes payload.', 'INVALID_ARGUMENT');
  }

  const serializedChanges = JSON.stringify(args.changes);
  if (serializedChanges.length > 16_384) {
    return errorResult('changes payload exceeds 16 KB limit.', 'INVALID_ARGUMENT');
  }

  const validationError = validateSectionChanges(section, args.changes);
  if (validationError) {
    return errorResult(validationError, 'INVALID_ARGUMENT');
  }

  const proposalId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO studio_data_proposals (id, section, summary, changes_json, status, created_at)
       VALUES (?, ?, ?, ?, 'pending_review', ?)`,
    )
      .bind(proposalId, section, summary, serializedChanges, createdAt)
      .run();

    return jsonResult({
      persisted: true,
      backend: 'd1',
      status: 'pending_review',
      proposalId,
      section,
      summary,
      createdAt,
    });
  }

  return jsonResult({
    persisted: false,
    storageConfigured: false,
    status: 'pending_review',
    proposalId,
    section,
    summary,
    validatedChanges: args.changes,
    createdAt,
    message:
      'Update proposal validated and queued as pending_review (production files are not mutated directly). Configure a D1 DB binding to persist proposals.',
  });
}

export async function dispatchToolCall(
  name: string,
  rawArgs: unknown,
  env: McpEnv,
  requestUrl: string,
): Promise<McpToolCallResult> {
  const args = rawArgs === undefined ? {} : rawArgs;
  if (!isPlainObject(args)) {
    return errorResult('Tool arguments must be a JSON object.', 'INVALID_ARGUMENT');
  }
  if (hasForbiddenKeys(args)) {
    return errorResult('Invalid keys in tool arguments.', 'INVALID_ARGUMENT');
  }

  switch (name) {
    case 'get_studio_info':
      return handleGetStudioInfo(args);
    case 'list_services':
      return handleListServices(args);
    case 'list_designs':
      return handleListDesigns(args);
    case 'list_articles':
      return handleListArticles(args, env, requestUrl);
    case 'get_article':
      return handleGetArticle(args, env, requestUrl);
    case 'get_course_overview':
      return handleGetCourseOverview(args);
    case 'get_booking_links':
      return handleGetBookingLinks(args);
    case 'create_article_draft':
      return handleCreateArticleDraft(args, env);
    case 'update_studio_data':
      return handleUpdateStudioData(args, env);
    default:
      return errorResult(`Unknown tool: ${name}`, 'UNKNOWN_TOOL');
  }
}
