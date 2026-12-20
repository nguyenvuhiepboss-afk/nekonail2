import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEBSITE_ROOT = resolve(__dirname, '../..');
const TEST_ADMIN_TOKEN = 'synthetic-test-token-not-a-real-secret-01';

let tempDir;
let mcp;

function createMockAssets(snapshot) {
  return {
    async fetch(input) {
      const url = input instanceof URL ? input : new URL(String(input));
      if (url.pathname === '/data/articles.json' && snapshot !== undefined) {
        return new Response(JSON.stringify(snapshot), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    },
  };
}

function createMockDb() {
  const drafts = [];
  const proposals = [];
  return {
    drafts,
    proposals,
    prepare(query) {
      return {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async run() {
          if (query.includes('article_drafts')) {
            drafts.push({ query, values: this.values });
          } else if (query.includes('studio_data_proposals')) {
            proposals.push({ query, values: this.values });
          }
          return { success: true };
        },
        async first() {
          return null;
        },
      };
    },
  };
}

function makeRequest(body, { headers = {}, ip = '198.51.100.1', method = 'POST' } = {}) {
  const reqHeaders = new Headers({
    'Content-Type': 'application/json',
    'cf-connecting-ip': ip,
    ...headers,
  });
  return new Request('https://nekonail.vn/mcp', {
    method,
    headers: reqHeaders,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function callRpc(payload, env = {}, opts = {}) {
  const res = await mcp.onRequestPost({
    request: makeRequest(payload, opts),
    env,
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text ? JSON.parse(text) : null,
  };
}

function parseToolPayload(rpcResponse) {
  const text = rpcResponse.body.result.content[0].text;
  return JSON.parse(text);
}

const SAMPLE_SNAPSHOT = {
  generatedAt: '2026-12-20T00:00:00.000Z',
  articles: [
    {
      slug: 'mot-bo-mong-mot-cau-chuyen',
      locale: 'vi',
      intentId: 'cam-hung-nail-art',
      title: 'Một bộ móng, một câu chuyện riêng',
      description: 'Từ màu thạch đến những đường xoắn.',
      category: 'Mẫu nail',
      author: 'Neko Nail',
      publishedAt: '2026-12-19',
      coverAlt: 'Móng hồng thạch',
      sources: ['https://www.instagram.com/p/DgZ9Rz4o-7O/?img_index=1'],
      targetPath: '/lam-nail-chua-boc/',
      url: 'https://nekonail.vn/cam-nang/mot-bo-mong-mot-cau-chuyen/',
      body: '## Bắt đầu từ màu và bề mặt\n\nNội dung bài mẫu đã xuất bản.',
      status: 'published',
    },
    {
      slug: 'bai-nhap-bi-mat',
      locale: 'vi',
      intentId: 'secret-draft',
      title: 'Bài nháp không được lộ',
      description: 'Không bao giờ trả về qua MCP.',
      category: 'Học nail',
      author: 'Neko Nail',
      coverAlt: 'Draft',
      sources: [],
      targetPath: '/dao-tao-nail-ha-noi/',
      url: 'https://nekonail.vn/cam-nang/bai-nhap-bi-mat/',
      body: 'Secret draft content',
      status: 'draft',
    },
    {
      slug: 'bai-dang-review',
      locale: 'vi',
      intentId: 'in-review',
      title: 'Bài đang duyệt',
      description: 'Không trả về.',
      category: 'Chăm sóc móng',
      author: 'Neko Nail',
      coverAlt: 'Review',
      sources: [],
      targetPath: '/lam-nail-chua-boc/',
      url: 'https://nekonail.vn/cam-nang/bai-dang-review/',
      body: 'Review content',
      status: 'review',
    },
  ],
};

before(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'nekonail-mcp-test-'));
  const bundlePath = join(tempDir, 'mcp.bundle.mjs');
  const esbuildBin = join(WEBSITE_ROOT, 'node_modules', '.bin', 'esbuild');
  execFileSync(
    esbuildBin,
    [
      join(WEBSITE_ROOT, 'functions', 'mcp.ts'),
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      '--target=es2022',
      `--outfile=${bundlePath}`,
    ],
    { cwd: WEBSITE_ROOT, stdio: 'pipe' },
  );
  mcp = await import(pathToFileURL(bundlePath).href);
});

after(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('Neko Nail Remote MCP Server (/mcp)', () => {
  it('handles OPTIONS, GET, and DELETE per stateless Streamable HTTP', () => {
    const opt = mcp.onRequestOptions();
    assert.equal(opt.status, 204);
    assert.equal(opt.headers.get('X-Content-Type-Options'), 'nosniff');

    const getRes = mcp.onRequestGet();
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('Allow'), 'POST, OPTIONS');

    const delRes = mcp.onRequestDelete();
    assert.equal(delRes.status, 405);
  });

  it('supports initialize, notifications/initialized, and ping', async () => {
    const init = await callRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1.0' } },
    });
    assert.equal(init.status, 200);
    assert.equal(init.body.result.protocolVersion, '2025-03-26');
    assert.equal(init.body.result.serverInfo.name, 'nekonail-mcp');

    const notif = await callRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(notif.status, 202);
    assert.equal(notif.body, null);

    const ping = await callRpc({ jsonrpc: '2.0', id: 2, method: 'ping' });
    assert.equal(ping.status, 200);
    assert.deepEqual(ping.body.result, {});
  });

  it('lists exact 7 public read-only tools and 2 admin write tools', async () => {
    const res = await callRpc({ jsonrpc: '2.0', id: 'list', method: 'tools/list' });
    assert.equal(res.status, 200);
    const names = res.body.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'create_article_draft',
      'get_article',
      'get_booking_links',
      'get_course_overview',
      'get_studio_info',
      'list_articles',
      'list_designs',
      'list_services',
      'update_studio_data',
    ]);
  });

  it('rejects bad Content-Type, oversized payload, invalid JSON, and unknown method/tool', async () => {
    const badCt = await callRpc('{"jsonrpc":"2.0","id":1,"method":"ping"}', {}, {
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(badCt.status, 415);

    const big = await callRpc('x'.repeat(65 * 1024));
    assert.equal(big.status, 413);

    const badJson = await callRpc('{broken json');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.error.code, -32700);

    const badRpc = await callRpc({ hello: 'world' });
    assert.equal(badRpc.status, 400);
    assert.equal(badRpc.body.error.code, -32600);

    const unknownMethod = await callRpc({ jsonrpc: '2.0', id: 3, method: 'nope/method' });
    assert.equal(unknownMethod.status, 404);

    const unknownTool = await callRpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'does_not_exist' },
    });
    assert.equal(unknownTool.status, 404);
  });

  it('get_studio_info returns verified address and 09:00-19:30 hours across locales', async () => {
    const res = await callRpc({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'get_studio_info', arguments: { locale: 'ja' } },
    });
    assert.equal(res.status, 200);
    const data = parseToolPayload(res);
    assert.equal(data.name, 'Neko Nail');
    assert.equal(data.address, '11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội');
    assert.equal(data.opens, '09:00');
    assert.equal(data.closes, '19:30');
    assert.equal(data.locale, 'ja');
    assert.equal(data.socialLinks.length, 4);
    assert.equal(JSON.stringify(data).includes('20:30'), false);
  });

  it('list_services returns all 17 VND items and filters by category', async () => {
    const all = await callRpc({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'list_services' },
    });
    const allData = parseToolPayload(all);
    assert.equal(allData.totalItems, 17);
    assert.equal(allData.currency, 'VND');
    assert.equal(allData.groups.length, 4);

    const counts = Object.fromEntries(allData.groups.map((g) => [g.category, g.items.length]));
    assert.deepEqual(counts, { basic: 5, ext: 4, design: 5, charm: 3 });

    const extOnly = await callRpc({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'list_services', arguments: { category: 'ext', locale: 'ko' } },
    });
    const extData = parseToolPayload(extOnly);
    assert.equal(extData.totalItems, 4);
    assert.equal(extData.groups[0].category, 'ext');
  });

  it('list_designs returns 6 approved designs in exact order', async () => {
    const res = await callRpc({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'list_designs', arguments: { locale: 'en' } },
    });
    const data = parseToolPayload(res);
    assert.equal(data.totalDesigns, 6);
    assert.deepEqual(
      data.designs.map((d) => d.id),
      ['pastel-pearl', 'cherry-flower', 'pearl-flower', 'fig-red', 'amber-brown', 'smoky-flower'],
    );
    assert.deepEqual(
      data.designs.map((d) => d.order),
      [1, 2, 3, 4, 5, 6],
    );
  });

  it('list_articles and get_article return published articles only and never leak drafts', async () => {
    const env = { ASSETS: createMockAssets(SAMPLE_SNAPSHOT) };

    const listRes = await callRpc(
      { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'list_articles' } },
      env,
    );
    const listData = parseToolPayload(listRes);
    assert.equal(listData.snapshotAvailable, true);
    assert.equal(listData.totalArticles, 1);
    assert.equal(listData.articles[0].slug, 'mot-bo-mong-mot-cau-chuyen');

    const getOk = await callRpc(
      {
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: 'mot-bo-mong-mot-cau-chuyen' } },
      },
      env,
    );
    assert.equal(getOk.body.result.isError, undefined);
    const artData = parseToolPayload(getOk);
    assert.equal(artData.relatedServiceUrl, 'https://nekonail.vn/lam-nail-chua-boc/');

    const getDraft = await callRpc(
      {
        jsonrpc: '2.0',
        id: 16,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: 'bai-nhap-bi-mat' } },
      },
      env,
    );
    assert.equal(getDraft.body.result.isError, true);

    const traversal = await callRpc(
      {
        jsonrpc: '2.0',
        id: 17,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: '../etc/passwd' } },
      },
      env,
    );
    assert.equal(traversal.body.result.isError, true);

    // Empty snapshot (0 published articles): valid empty list and NOT_FOUND (not SNAPSHOT_UNAVAILABLE).
    const emptyEnv = {
      ASSETS: createMockAssets({ generatedAt: '2026-12-20T00:00:00.000Z', articles: [] }),
    };
    const emptyList = await callRpc(
      { jsonrpc: '2.0', id: 181, method: 'tools/call', params: { name: 'list_articles' } },
      emptyEnv,
    );
    assert.equal(emptyList.body.result.isError, undefined);
    const emptyListData = parseToolPayload(emptyList);
    assert.equal(emptyListData.snapshotAvailable, true);
    assert.equal(emptyListData.generatedAt, '2026-12-20T00:00:00.000Z');
    assert.equal(emptyListData.totalArticles, 0);
    assert.deepEqual(emptyListData.articles, []);

    const emptyGet = await callRpc(
      {
        jsonrpc: '2.0',
        id: 182,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: 'bai-nhap-bi-mat' } },
      },
      emptyEnv,
    );
    assert.equal(emptyGet.body.result.isError, true);
    assert.equal(parseToolPayload(emptyGet).error.code, 'NOT_FOUND');

    // Graceful behavior when snapshot is not yet generated.
    const noSnap = await callRpc(
      { jsonrpc: '2.0', id: 18, method: 'tools/call', params: { name: 'list_articles' } },
      { ASSETS: createMockAssets(undefined) },
    );
    const noSnapData = parseToolPayload(noSnap);
    assert.equal(noSnapData.snapshotAvailable, false);
    assert.equal(noSnapData.totalArticles, 0);

    const noSnapGet = await callRpc(
      {
        jsonrpc: '2.0',
        id: 183,
        method: 'tools/call',
        params: { name: 'get_article', arguments: { slug: 'mot-bo-mong-mot-cau-chuyen' } },
      },
      { ASSETS: createMockAssets(undefined) },
    );
    assert.equal(noSnapGet.body.result.isError, true);
    assert.equal(parseToolPayload(noSnapGet).error.code, 'SNAPSHOT_UNAVAILABLE');
  });

  it('get_course_overview reports pending fields and keeps tuition out of the public payload', async () => {
    const res = await callRpc({
      jsonrpc: '2.0',
      id: 19,
      method: 'tools/call',
      params: { name: 'get_course_overview', arguments: { locale: 'vi' } },
    });
    const data = parseToolPayload(res);
    assert.equal(data.tracks.length, 2);
    assert.equal(data.practiceStages.length, 3);
    assert.doesNotMatch(JSON.stringify(data), /tuition|học phí/i);
    assert.ok(data.pendingFields.includes('schedule'));
  });

  it('get_booking_links enforces exact order: Facebook, Instagram, Threads', async () => {
    const res = await callRpc({
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: { name: 'get_booking_links', arguments: { designId: 'cherry-flower' } },
    });
    const data = parseToolPayload(res);
    assert.deepEqual(
      data.channels.map((c) => [c.order, c.id, c.url]),
      [
        [1, 'facebook', 'https://facebook.com/nekonailchuaboc'],
        [2, 'instagram', 'https://www.instagram.com/neko.nail_art'],
        [3, 'threads', 'https://www.threads.net/@neko.nail_art'],
      ],
    );
    assert.equal(data.selectedDesign.id, 'cherry-flower');
  });

  it('admin write tools fail closed when MCP_ADMIN_TOKEN is unset or blank', async () => {
    const noSecret = await callRpc(
      {
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: { name: 'create_article_draft', arguments: {} },
      },
      {},
      { ip: '203.0.113.10' },
    );
    assert.equal(noSecret.status, 503);

    const blankSecret = await callRpc(
      {
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: { name: 'update_studio_data', arguments: {} },
      },
      { MCP_ADMIN_TOKEN: '   ' },
      { ip: '203.0.113.11' },
    );
    assert.equal(blankSecret.status, 503);
  });

  it('admin write tools return 401 when Bearer token is missing or wrong', async () => {
    const env = { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN };

    const missing = await callRpc(
      {
        jsonrpc: '2.0',
        id: 32,
        method: 'tools/call',
        params: { name: 'create_article_draft', arguments: {} },
      },
      env,
      { ip: '203.0.113.20' },
    );
    assert.equal(missing.status, 401);
    assert.match(missing.headers.get('WWW-Authenticate') ?? '', /^Bearer /);

    const wrong = await callRpc(
      {
        jsonrpc: '2.0',
        id: 33,
        method: 'tools/call',
        params: { name: 'update_studio_data', arguments: {} },
      },
      env,
      { ip: '203.0.113.21', headers: { Authorization: 'Bearer wrong-token' } },
    );
    assert.equal(wrong.status, 401);
    assert.match(wrong.headers.get('WWW-Authenticate') ?? '', /invalid_token/);
  });

  it('create_article_draft forces draft status, escapes YAML, and persists to D1 when bound', async () => {
    const db = createMockDb();
    const env = { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN, DB: db };
    const authHeaders = { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` };

    const badSource = await callRpc(
      {
        jsonrpc: '2.0',
        id: 40,
        method: 'tools/call',
        params: {
          name: 'create_article_draft',
          arguments: {
            slug: 'cham-soc-mong',
            intentId: 'care',
            title: 'Chăm sóc móng',
            description: 'Hướng dẫn cơ bản',
            category: 'Chăm sóc móng',
            coverAlt: 'Ảnh minh họa',
            targetPath: '/lam-nail-chua-boc/',
            sources: ['http://insecure.example/x'],
            body: 'Nội dung',
          },
        },
      },
      env,
      { ip: '203.0.113.30', headers: authHeaders },
    );
    assert.equal(badSource.body.result.isError, true);

    const ok = await callRpc(
      {
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: {
          name: 'create_article_draft',
          arguments: {
            slug: 'cham-soc-mong',
            intentId: 'care',
            title: 'Chăm sóc móng: "bền"\nstatus: published',
            description: 'Hướng dẫn chăm sóc móng nhẹ nhàng.',
            category: 'Chăm sóc móng',
            coverAlt: 'Ảnh minh họa chăm sóc móng',
            targetPath: '/lam-nail-chua-boc/',
            sources: ['https://www.instagram.com/neko.nail_art'],
            body: '## Giữ nền móng khỏe\n\nNội dung nháp.',
          },
        },
      },
      env,
      { ip: '203.0.113.31', headers: authHeaders },
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.result.isError, undefined);
    const data = parseToolPayload(ok);
    assert.equal(data.persisted, true);
    assert.equal(data.backend, 'd1');
    assert.equal(data.status, 'draft');
    assert.equal(db.drafts.length, 1);

    // Without DB/GitHub secrets, returns honest unpersisted draft preview with safe YAML escaping.
    const dryRun = await callRpc(
      {
        jsonrpc: '2.0',
        id: 42,
        method: 'tools/call',
        params: {
          name: 'create_article_draft',
          arguments: {
            slug: 'cham-soc-mong',
            intentId: 'care',
            title: 'Title\nstatus: published',
            description: 'Safe YAML test.',
            category: 'Chăm sóc móng',
            coverAlt: 'Cover alt',
            targetPath: '/lam-nail-chua-boc/',
            body: 'Draft body.',
          },
        },
      },
      { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN },
      { ip: '203.0.113.32', headers: authHeaders },
    );
    const dryData = parseToolPayload(dryRun);
    assert.equal(dryData.persisted, false);
    assert.equal(dryData.status, 'draft');
    assert.match(dryData.markdown, /title: "Title\\nstatus: published"/);
    assert.match(dryData.markdown, /^status: "draft"$/m);

    // GitHub Contents API persistence path (mocked fetch, no real network/secret).
    const origFetch = globalThis.fetch;
    const seenRequests = [];
    globalThis.fetch = async (url, init = {}) => {
      seenRequests.push({ url: String(url), method: init.method ?? 'GET', body: init.body });
      if ((init.method ?? 'GET') === 'GET') {
        return new Response('Not found', { status: 404 });
      }
      return new Response(JSON.stringify({ commit: { sha: 'abc123def456' } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    try {
      const ghRes = await callRpc(
        {
          jsonrpc: '2.0',
          id: 43,
          method: 'tools/call',
          params: {
            name: 'create_article_draft',
            arguments: {
              slug: 'bai-viet-mau-moi',
              intentId: 'new-draft',
              title: 'Bài viết mẫu mới',
              description: 'Kiểm thử lưu draft qua GitHub API.',
              category: 'Mẫu nail',
              coverAlt: 'Ảnh nail pastel',
              targetPath: '/lam-nail-chua-boc/',
              body: 'Nội dung tiếng Việt có dấu.',
            },
          },
        },
        {
          MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN,
          GITHUB_TOKEN: 'synthetic-github-token',
          GITHUB_REPO: 'example-org/example-repo',
          GITHUB_BRANCH: 'drafts/mcp',
        },
        { ip: '203.0.113.33', headers: authHeaders },
      );
      const ghData = parseToolPayload(ghRes);
      assert.equal(ghData.persisted, true);
      assert.equal(ghData.backend, 'github');
      assert.equal(ghData.status, 'draft');
      assert.equal(ghData.commitSha, 'abc123def456');
      assert.equal(seenRequests.length, 2);
      assert.equal(seenRequests[1].method, 'PUT');
      const putBody = JSON.parse(seenRequests[1].body);
      assert.equal(putBody.branch, 'drafts/mcp');
      assert.match(Buffer.from(putBody.content, 'base64').toString('utf8'), /^status: "draft"$/m);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('update_studio_data validates inputs, blocks prototype pollution, and stores pending_review', async () => {
    const db = createMockDb();
    const env = { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN, DB: db };
    const authHeaders = { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` };

    const badHours = await callRpc(
      {
        jsonrpc: '2.0',
        id: 50,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: {
            section: 'hours',
            summary: 'Invalid hours',
            changes: { opens: '20:00', closes: '09:00' },
          },
        },
      },
      env,
      { ip: '203.0.113.40', headers: authHeaders },
    );
    assert.equal(badHours.body.result.isError, true);

    const protoPollution = await callRpc(
      {
        jsonrpc: '2.0',
        id: 51,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: {
            section: 'note',
            summary: 'Proto test',
            changes: JSON.parse('{"__proto__":{"polluted":true}}'),
          },
        },
      },
      env,
      { ip: '203.0.113.41', headers: authHeaders },
    );
    assert.equal(protoPollution.body.result.isError, true);

    const valid = await callRpc(
      {
        jsonrpc: '2.0',
        id: 52,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: {
            section: 'hours',
            summary: 'Confirm 09:00-19:30',
            changes: { opens: '09:00', closes: '19:30' },
          },
        },
      },
      env,
      { ip: '203.0.113.42', headers: authHeaders },
    );
    assert.equal(valid.status, 200);
    const data = parseToolPayload(valid);
    assert.equal(data.persisted, true);
    assert.equal(data.status, 'pending_review');
    assert.equal(db.proposals.length, 1);
  });

  it('validates course, note and social proposal fields before writing them', async () => {
    const db = createMockDb();
    const env = { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN, DB: db };
    const headers = { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` };
    const schedule = { vi: 'Liên hệ', en: 'Contact us', ko: '문의', ja: 'お問い合わせ' };
    const cases = [
      ['course', { sessionCount: 4, schedule }, true],
      ['note', { text: 'Review the new course copy.', locale: 'en' }, true],
      ['social', { tiktok: 'https://www.tiktok.com/@neko.nail' }, true],
      ['course', { sessionCount: 'four' }, false],
      ['course', { schedule: { vi: 'Liên hệ' } }, false],
      ['course', { extra: 'Unrecognized field' }, false],
      ['note', { text: 'Review', locale: 'fr' }, false],
      ['note', { text: ' ' }, false],
      ['social', { newsletter: 'https://example.org' }, false],
    ];
    for (const [index, [section, changes, valid]] of cases.entries()) {
      const result = await callRpc({
        jsonrpc: '2.0',
        id: 100 + index,
        method: 'tools/call',
        params: { name: 'update_studio_data', arguments: { section, changes, summary: 'Review update' } },
      }, env, { ip: `203.0.113.${100 + index}`, headers });
      assert.equal(Boolean(result.body.result.isError), !valid, `${section}: ${JSON.stringify(changes)}`);
    }
    assert.equal(db.proposals.length, 3);
  });

  it('enforces HTTP 429 with Retry-After on read and write rate-limit buckets', async () => {
    const readEnv = { MCP_RATE_LIMIT_READ: '5' };
    for (let i = 0; i < 5; i += 1) {
      const r = await callRpc(
        { jsonrpc: '2.0', id: i, method: 'ping' },
        readEnv,
        { ip: '192.0.2.50' },
      );
      assert.equal(r.status, 200);
    }
    const blockedRead = await callRpc(
      { jsonrpc: '2.0', id: 99, method: 'ping' },
      readEnv,
      { ip: '192.0.2.50' },
    );
    assert.equal(blockedRead.status, 429);
    assert.ok(Number(blockedRead.headers.get('Retry-After')) >= 1);
    assert.equal(blockedRead.headers.get('X-RateLimit-Remaining'), '0');

    // Different IP still allowed
    const otherIp = await callRpc(
      { jsonrpc: '2.0', id: 100, method: 'ping' },
      readEnv,
      { ip: '192.0.2.51' },
    );
    assert.equal(otherIp.status, 200);

    // Write bucket stricter than read bucket
    const writeEnv = {
      MCP_RATE_LIMIT_READ: '20',
      MCP_RATE_LIMIT_WRITE: '2',
      MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN,
    };
    for (let i = 0; i < 2; i += 1) {
      const r = await callRpc(
        {
          jsonrpc: '2.0',
          id: i,
          method: 'tools/call',
          params: { name: 'update_studio_data', arguments: {} },
        },
        writeEnv,
        { ip: '192.0.2.60' },
      );
      assert.equal(r.status, 401);
    }
    const blockedWrite = await callRpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'update_studio_data', arguments: {} },
      },
      writeEnv,
      { ip: '192.0.2.60' },
    );
    assert.equal(blockedWrite.status, 429);
    assert.ok(Number(blockedWrite.headers.get('Retry-After')) >= 1);
  });

  it('rejects spoofed Content-Type, deep prototype pollution, unsafe paths/URLs, extra hours keys, and long echoed labels', async () => {
    const db = createMockDb();
    const env = { MCP_ADMIN_TOKEN: TEST_ADMIN_TOKEN, DB: db };
    const authHeaders = { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` };

    const spoofedCt = await callRpc('{"jsonrpc":"2.0","id":1,"method":"ping"}', env, {
      ip: '198.51.100.70',
      headers: { 'Content-Type': 'text/plain; x=application/json' },
    });
    assert.equal(spoofedCt.status, 415);

    const opt = mcp.onRequestOptions();
    assert.equal(opt.headers.get('X-Frame-Options'), 'DENY');
    assert.equal(opt.headers.get('Referrer-Policy'), 'no-referrer');

    const longMethod = 'm'.repeat(120);
    const longMethodRes = await callRpc(
      { jsonrpc: '2.0', id: 70, method: longMethod },
      env,
      { ip: '198.51.100.71' },
    );
    assert.equal(longMethodRes.status, 404);
    assert.ok(longMethodRes.body.error.message.length < 100);

    const deepProto = JSON.parse(
      '{"a":{"b":{"c":{"d":{"e":{"f":{"g":{"h":{"i":{"__proto__":{"polluted":true}}}}}}}}}}}',
    );
    const deepProtoRes = await callRpc(
      {
        jsonrpc: '2.0',
        id: 71,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: { section: 'note', summary: 'Deep test', changes: deepProto },
        },
      },
      env,
      { ip: '198.51.100.72', headers: authHeaders },
    );
    assert.equal(deepProtoRes.body.result.isError, true);

    const extraHoursRes = await callRpc(
      {
        jsonrpc: '2.0',
        id: 72,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: {
            section: 'hours',
            summary: 'Extra key',
            changes: { opens: '09:00', closes: '19:30', unexpected: true },
          },
        },
      },
      env,
      { ip: '198.51.100.73', headers: authHeaders },
    );
    assert.equal(extraHoursRes.body.result.isError, true);

    const badPricingRes = await callRpc(
      {
        jsonrpc: '2.0',
        id: 73,
        method: 'tools/call',
        params: {
          name: 'update_studio_data',
          arguments: {
            section: 'pricing',
            summary: 'Empty item fields',
            changes: { items: [{ id: '   ', price: '90.000đ' }] },
          },
        },
      },
      env,
      { ip: '198.51.100.74', headers: authHeaders },
    );
    assert.equal(badPricingRes.body.result.isError, true);

    const traversalPathRes = await callRpc(
      {
        jsonrpc: '2.0',
        id: 74,
        method: 'tools/call',
        params: {
          name: 'create_article_draft',
          arguments: {
            slug: 'test-path',
            intentId: 'test',
            title: 'Test',
            description: 'Test',
            category: 'Mẫu nail',
            coverAlt: 'Alt',
            targetPath: '/cam-nang/../admin',
            body: 'Body',
          },
        },
      },
      env,
      { ip: '198.51.100.75', headers: authHeaders },
    );
    assert.equal(traversalPathRes.body.result.isError, true);

    const credUrlRes = await callRpc(
      {
        jsonrpc: '2.0',
        id: 75,
        method: 'tools/call',
        params: {
          name: 'create_article_draft',
          arguments: {
            slug: 'test-url',
            intentId: 'test',
            title: 'Test',
            description: 'Test',
            category: 'Mẫu nail',
            coverAlt: 'Alt',
            targetPath: '/lam-nail-chua-boc/',
            sources: ['https://user:pass@example.com/page'],
            body: 'Body',
          },
        },
      },
      env,
      { ip: '198.51.100.76', headers: authHeaders },
    );
    assert.equal(credUrlRes.body.result.isError, true);

    const chunkedBig = new Request('https://nekonail.vn/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '198.51.100.77',
      },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('a'.repeat(70 * 1024)));
          controller.close();
        },
      }),
      duplex: 'half',
    });
    const chunkedRes = await mcp.onRequestPost({ request: chunkedBig, env });
    assert.equal(chunkedRes.status, 413);
  });
});
