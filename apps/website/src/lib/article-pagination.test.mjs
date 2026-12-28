import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEBSITE_ROOT = resolve(__dirname, '../..');

let tempDir;
let mod;

before(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'nekonail-blog-pagination-'));
  const bundlePath = join(tempDir, 'article-pagination.mjs');
  const esbuildBin = join(WEBSITE_ROOT, 'node_modules', '.bin', 'esbuild');
  execFileSync(
    esbuildBin,
    [
      join(__dirname, 'article-pagination.ts'),
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      '--target=es2022',
      `--outfile=${bundlePath}`,
    ],
    { cwd: WEBSITE_ROOT, stdio: 'pipe' },
  );
  mod = await import(pathToFileURL(bundlePath).href);
});

after(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

describe('Blog sorting and pagination helpers', () => {
  it('sorts newest publishedAt first, falls back to updatedAt, and breaks ties by updatedAt then slug', () => {
    const input = [
      { data: { slug: 'undated' } },
      { data: { slug: 'older-pub', publishedAt: new Date('2026-12-21') } },
      { data: { slug: 'older-pub-newer-upd', publishedAt: new Date('2026-12-21'), updatedAt: new Date('2026-12-28') } },
      { data: { slug: 'only-upd', updatedAt: new Date('2026-12-28') } },
      { data: { slug: 'newest-pub', publishedAt: new Date('2026-12-27') } },
      { data: { slug: 'same-day-b', publishedAt: new Date('2026-12-22') } },
      { data: { slug: 'same-day-a', publishedAt: new Date('2026-12-22') } },
    ];

    const sorted = mod.sortArticlesNewestFirst(input);
    assert.deepEqual(
      sorted.map(item => item.data.slug),
      ['only-upd', 'newest-pub', 'same-day-a', 'same-day-b', 'older-pub-newer-upd', 'older-pub', 'undated'],
    );
  });

  it('paginates at 15 articles per page', () => {
    assert.equal(mod.BLOG_PAGE_SIZE, 15);
    const items = Array.from({ length: 32 }, (_, index) => index + 1);

    const page1 = mod.paginateArticles(items, 1);
    assert.equal(page1.page, 1);
    assert.equal(page1.totalPages, 3);
    assert.equal(page1.totalItems, 32);
    assert.equal(page1.items.length, 15);
    assert.equal(page1.items[0], 1);
    assert.equal(page1.items[14], 15);

    const page2 = mod.paginateArticles(items, 2);
    assert.equal(page2.page, 2);
    assert.equal(page2.items.length, 15);
    assert.equal(page2.items[0], 16);
    assert.equal(page2.items[14], 30);

    const page3 = mod.paginateArticles(items, 3);
    assert.equal(page3.page, 3);
    assert.deepEqual(page3.items, [31, 32]);
  });
});
