import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { handleAdminRequest } from './api.ts';
import { seedAdminTestSession } from './admin-test-harness.mjs';
import { AdminRepository } from './d1.ts';
import { handleMcpRequest, maskPhoneLast4 } from './mcp.ts';
import { AdminMutations } from './mutations.ts';
import { payroll } from './payroll.ts';

const execFileAsync = promisify(execFile);
const origin = 'https://preview.example.invalid';
const baseClock = new Date('2026-12-19T17:05:00.000Z');
const baseNowSeconds = Math.floor(baseClock.getTime() / 1000);
const cliPath = fileURLToPath(new URL('../scripts/mcp-token.mjs', import.meta.url));

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function makeDb(sqlite, { onPrepare } = {}) {
  const prepare = (sql, values = []) => {
    onPrepare?.(sql);
    const rows = () => sqlite.prepare(sql).all(...values);
    return {
      bind: (...bound) => prepare(sql, bound),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  return {
    prepare,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function setupMcp(t, { env = 'preview', enabled = true, now = () => baseClock } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).sort()) {
    sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
  }
  sqlite.exec(readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  sqlite.exec(`
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES ('svc-1', 'MCP Preview Agent', 'svc-1@service.invalid', 'admin', 1, 1);
  `);

  let queryCount = 0;
  const db = makeDb(sqlite, { onPrepare: () => { queryCount += 1; } });

  function seedToken({
    id = randomUUID(),
    name = 'test-token',
    tokenEnv = env,
    userId = 'svc-1',
    scopes = [
      'crm.store.read',
      'crm.today.read',
      'crm.staff.read',
      'crm.appointments.read',
      'crm.bills.read',
      'crm.customers.read',
      'crm.reports.read',
    ],
    expiresAt = Math.floor(now().getTime() / 1000) + 30 * 86400,
    revokedAt = null,
    lastUsedAt = null,
    createdBy = 'u0',
  } = {}) {
    const prefix = tokenEnv === 'production' ? 'prod' : 'prev';
    const rawToken = `nk_mcp_${prefix}_${randomBytes(32).toString('hex')}`;
    const tokenPrefix = rawToken.slice(0, 16);
    const tokenDigest = sha256(rawToken);
    sqlite.prepare(`
      INSERT INTO mcp_tokens (
        id, name, env, token_prefix, token_digest, user_id, scopes_json,
        expires_at, revoked_at, last_used_at, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, name, tokenEnv, tokenPrefix, tokenDigest, userId, JSON.stringify(scopes),
      expiresAt, revokedAt, lastUsedAt, createdBy, Math.floor(now().getTime() / 1000),
    );
    return { id, rawToken, tokenPrefix, tokenDigest };
  }

  async function mcp(body, options = {}) {
    const {
      token,
      headers = {},
      method = 'POST',
      path = '/mcp',
      urlOrigin = origin,
      mcpEnabled = enabled,
      clockFn = now,
      rawBody,
    } = options;
    const appEnv = 'appEnv' in options ? options.appEnv : env;
    const database = 'database' in options ? options.database : db;
    const reqHeaders = new Headers({ 'Content-Type': 'application/json', ...headers });
    if (token) reqHeaders.set('Authorization', `Bearer ${token}`);
    const payload = rawBody !== undefined ? rawBody : (body === undefined ? undefined : JSON.stringify(body));
    const response = await handleMcpRequest(
      new Request(urlOrigin + path, { method, headers: reqHeaders, body: method === 'POST' ? payload : undefined }),
      database,
      { enabled: mcpEnabled, env: appEnv, now: clockFn },
    );
    const text = await response.text();
    let json = null;
    if (text && response.headers.get('Content-Type')?.includes('json')) {
      json = JSON.parse(text);
    }
    return { status: response.status, headers: response.headers, text, json };
  }

  async function admin(path, { method = 'GET', headers = {}, clockFn = now } = {}) {
    const response = await handleAdminRequest(
      new Request(origin + path, { method, headers }),
      db,
      () => Promise.resolve(new Response('shell')),
      { phase2: true, now: clockFn },
    );
    return { status: response.status, headers: response.headers, text: await response.text() };
  }

  function assertSecurityHeaders(headers) {
    assert.equal(headers.get('Cache-Control'), 'private, no-store');
    assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(headers.get('X-Frame-Options'), 'DENY');
    assert.equal(headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(headers.get('Content-Security-Policy'), "default-src 'none'; frame-ancestors 'none'");
    assert.ok(headers.get('X-Request-ID'));
    assert.equal(headers.get('Access-Control-Allow-Origin'), null);
  }

  return {
    sqlite,
    db,
    seedToken,
    mcp,
    admin,
    assertSecurityHeaders,
    getQueryCount: () => queryCount,
    resetQueryCount: () => { queryCount = 0; },
  };
}

test('migration 0005 isolates service accounts from LAST_ADMIN, credentials, workers, bills, and payroll', async (t) => {
  const { sqlite, db, seedToken } = setupMcp(t);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);

  // Service account cannot hide last human admin.
  assert.throws(() => sqlite.exec("UPDATE users SET is_active = 0 WHERE id = 'u0'"), /LAST_ADMIN/);
  assert.throws(() => sqlite.exec("UPDATE users SET role = 'staff' WHERE id = 'u0'"), /LAST_ADMIN/);
  assert.throws(() => sqlite.exec("UPDATE users SET is_service_account = 1 WHERE id = 'u0'"), /LAST_ADMIN/);

  // Cannot attach admin_credentials to a service account.
  assert.throws(
    () => sqlite.exec("INSERT INTO admin_credentials (user_id, username, password_hash) VALUES ('svc-1', 'svc1', 'hash')"),
    /SERVICE_ACCOUNT_CREDENTIALS/,
  );

  // Add second human admin so we can test user_to_service_guard on u0 (has credentials) and u1 (has bills).
  sqlite.exec("INSERT INTO users (id, full_name, email_normalized, role) VALUES ('u4', 'Admin 2', 'u4@example.invalid', 'admin')");
  sqlite.exec("INSERT INTO admin_credentials (user_id, username, password_hash) VALUES ('u0', 'human0', 'hash-a')");
  assert.throws(() => sqlite.exec("UPDATE users SET is_service_account = 1 WHERE id = 'u0'"), /USER_CANNOT_BECOME_SERVICE_ACCOUNT/);
  assert.throws(() => sqlite.exec("UPDATE users SET is_service_account = 1 WHERE id = 'u1'"), /USER_CANNOT_BECOME_SERVICE_ACCOUNT/);
  assert.throws(() => sqlite.exec("UPDATE admin_credentials SET user_id = 'svc-1' WHERE user_id = 'u0'"), /SERVICE_ACCOUNT_CREDENTIALS/);

  // Service account excluded from listActiveWorkers, createBill staffId, and payroll.
  const repo = new AdminRepository(db);
  const workers = await repo.listActiveWorkers();
  assert.equal(workers.some((w) => w.id === 'svc-1'), false);

  const mutations = new AdminMutations(db, repo, 'u0', 'req-svc', 'key-svc-staff', baseClock);
  await assert.rejects(
    () => mutations.createBill({
      appointmentId: 'a3',
      staffId: 'svc-1',
      businessDate: '2026-12-19',
      totalAmountVnd: 100000,
      paymentMethod: 'cash',
      uploadKeys: [],
    }),
    (error) => error.status === 422 && error.details?.fields?.staffId !== undefined,
  );

  sqlite.exec("INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by) VALUES ('sal-svc', 'svc-1', 'month', 5000000, '2026-12-01', 'u0')");
  const payrollReport = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null);
  assert.equal(payrollReport.items.some((row) => row.staffId === 'svc-1'), false);

  // Deactivating a service account succeeds even if no other service account exists, and revokes its tokens.
  const svcToken = seedToken({ userId: 'svc-1' });
  assert.throws(() => sqlite.prepare('DELETE FROM mcp_tokens WHERE id = ?').run(svcToken.id), /MCP_TOKEN_HISTORY/);
  sqlite.exec("UPDATE users SET is_active = 0 WHERE id = 'svc-1'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(svcToken.id).revoked_at > 0);

  // Password change on a human account revokes any MCP token attached to it.
  const humanToken = seedToken({ userId: 'u0' });
  sqlite.exec("UPDATE admin_credentials SET password_hash = 'hash-b' WHERE user_id = 'u0'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(humanToken.id).revoked_at > 0);

  // preservesAdmin in mutations.changeUser blocks locking last human admin even when another service admin is active.
  sqlite.exec("UPDATE users SET is_active = 1 WHERE id = 'svc-1'");
  sqlite.exec("UPDATE users SET is_active = 0 WHERE id = 'u4'");
  const userMut = new AdminMutations(db, repo, 'u0', 'req-last', 'key-last', baseClock);
  await assert.rejects(
    () => userMut.changeUser('u0', { isActive: false }, '2026-12-19'),
    (error) => error.code === 'LAST_ADMIN',
  );
  const lockedSvc = await userMut.changeUser('svc-1', { isActive: false }, '2026-12-19');
  assert.equal(lockedSvc.status, 200);
});

test('CLI scripts/mcp-token.mjs enforces read-only scopes, lifetime caps, 0600 SQL without raw token, and revocation', async (t) => {
  const { sqlite } = setupMcp(t);

  // Dry-run issue does not emit raw token or write file.
  const dry = await execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'dry', '--user-id', 'svc-1', '--created-by', 'u0', '--dry-run',
  ]);
  assert.equal(dry.stdout.includes('nk_mcp_prev_'), true);
  assert.match(dry.stdout, /"dryRun": true/);
  assert.match(dry.stdout, /"days": 30/);
  assert.match(dry.stdout, /<sha256-digest-omitted-dry-run>/);
  assert.doesNotMatch(dry.stdout, /"token":/);

  // Production default lifetime is 90 days; caps enforced.
  const prodDry = await execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'production', '--name', 'prod-dry', '--user-id', 'svc-1', '--created-by', 'u0', '--dry-run',
  ]);
  assert.match(prodDry.stdout, /"days": 90/);

  await assert.rejects(() => execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'bad', '--user-id', 'svc-1', '--created-by', 'u0', '--days', '31',
  ]));
  await assert.rejects(() => execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'production', '--name', 'bad', '--user-id', 'svc-1', '--created-by', 'u0', '--days', '91',
  ]));
  await assert.rejects(() => execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'bad', '--user-id', 'svc-1', '--created-by', 'u0', '--scopes', 'crm.bills.approve',
  ]));
  await assert.rejects(() => execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'bad', '--user-id', 'svc-1', '--created-by', 'u0', '--scopes', 'crm.appointments.write',
  ]));

  // Real issue writes 0600 SQL with SHA-256 only (no raw token).
  const issuedRun = await execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'cli-test',
    '--user-id', 'svc-2', '--created-by', 'u0', '--create-service-user',
  ]);
  const issued = JSON.parse(issuedRun.stdout);
  t.after(() => rmSync(dirname(issued.sqlFile), { recursive: true, force: true }));
  const mode = statSync(issued.sqlFile).mode & 0o777;
  assert.equal(mode, 0o600);
  const sql = readFileSync(issued.sqlFile, 'utf8');
  assert.equal(sql.includes(issued.token), false);
  assert.equal(sql.includes(sha256(issued.token)), true);
  assert.equal(issued.scopes.length, 7);
  sqlite.exec(sql);
  const row = sqlite.prepare('SELECT id, env, token_prefix, revoked_at FROM mcp_tokens WHERE id = ?').get(issued.tokenId);
  assert.equal(row.env, 'preview');
  assert.equal(row.token_prefix, issued.token.slice(0, 16));
  assert.equal(row.revoked_at, null);

  // Revoke SQL sets revoked_at.
  const revokeRun = await execFileAsync(process.execPath, [
    cliPath, 'revoke', '--env', 'preview', '--id', issued.tokenId, '--revoked-by', 'u0',
  ]);
  const revoked = JSON.parse(revokeRun.stdout);
  t.after(() => rmSync(dirname(revoked.sqlFile), { recursive: true, force: true }));
  assert.equal(statSync(revoked.sqlFile).mode & 0o777, 0o600);
  sqlite.exec(readFileSync(revoked.sqlFile, 'utf8'));
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(issued.tokenId).revoked_at > 0);

  // List SQL excludes token_digest.
  const listRun = await execFileAsync(process.execPath, [cliPath, 'list', '--env', 'preview']);
  assert.equal(listRun.stdout.includes('token_digest'), false);
  assert.equal(listRun.stdout.includes('token_prefix'), true);
});

test('MCP gating, transport checks, security headers, and two-way auth isolation', async (t) => {
  const { sqlite, seedToken, mcp, admin, assertSecurityHeaders, getQueryCount, resetQueryCount } = setupMcp(t);
  const { rawToken } = seedToken();
  const cookie = seedAdminTestSession(sqlite, 'u0', baseClock);

  // Disabled flag -> 404 with 0 D1 queries.
  resetQueryCount();
  const off = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: rawToken, mcpEnabled: false });
  assert.equal(off.status, 404);
  assert.equal(getQueryCount(), 0);
  assertSecurityHeaders(off.headers);

  // Enabled but invalid/missing APP_ENV or DB -> 503 fail-closed.
  const badEnv = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: rawToken, appEnv: undefined });
  assert.equal(badEnv.status, 503);
  const noDb = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: rawToken, database: undefined });
  assert.equal(noDb.status, 503);

  // Non-POST methods -> 405 Allow: POST.
  for (const method of ['GET', 'DELETE', 'PUT', 'OPTIONS']) {
    const res = await mcp(undefined, { token: rawToken, method });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('Allow'), 'POST');
  }

  // Non-HTTPS, foreign Origin, cross-site Sec-Fetch-Site -> 403.
  const httpRes = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, {
    token: rawToken, urlOrigin: 'http://preview.example.invalid',
  });
  assert.equal(httpRes.status, 403);
  assertSecurityHeaders(httpRes.headers);

  const foreignOrigin = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, {
    token: rawToken, headers: { Origin: 'https://evil.example.invalid' },
  });
  assert.equal(foreignOrigin.status, 403);

  const crossSite = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, {
    token: rawToken, headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(crossSite.status, 403);

  // Query string rejected on /mcp.
  const qs = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, {
    token: rawToken, path: '/mcp?token=secret',
  });
  assert.equal(qs.status, 400);
  assert.equal(qs.json.error.code, -32600);
  assert.equal(qs.text.includes('secret'), false);

  // Cookie rejected on /mcp both alone and alongside valid Bearer token.
  const cookieOnly = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { Cookie: cookie } });
  assert.equal(cookieOnly.status, 401);
  const mixed = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: rawToken, headers: { Cookie: cookie } });
  assert.equal(mixed.status, 401);

  // Bearer nk_mcp_ rejected on /api/* and /login even with valid session cookie.
  for (const path of ['/api/me', '/api/today', '/api/bills.csv', '/login']) {
    const res = await admin(path, {
      headers: { Cookie: cookie, Authorization: `bearer ${rawToken}` },
    });
    assert.equal(res.status, 401);
  }

  // Wrong env prefix, expired, and revoked tokens all return generic 401.
  const prodToken = seedToken({ tokenEnv: 'production' });
  const expiredToken = seedToken({ expiresAt: baseNowSeconds - 10 });
  const revokedToken = seedToken({ revokedAt: baseNowSeconds - 5 });
  for (const bad of [prodToken.rawToken, expiredToken.rawToken, revokedToken.rawToken, 'nk_mcp_prev_bad']) {
    const res = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: bad });
    assert.equal(res.status, 401);
    assert.equal(res.json.error.code, 'UNAUTHENTICATED');
  }

  // Content-Type, body size, malformed JSON, batch, depth > 5, dangerous keys, bad id, bad protocol version.
  const wrongCt = await mcp(undefined, { token: rawToken, headers: { 'Content-Type': 'text/plain' }, rawBody: '{}' });
  assert.equal(wrongCt.status, 415);

  const oversized = await mcp(undefined, {
    token: rawToken,
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(17_000) } }),
  });
  assert.equal(oversized.status, 413);

  const parseErr = await mcp(undefined, { token: rawToken, rawBody: '{invalid' });
  assert.equal(parseErr.status, 400);
  assert.equal(parseErr.json.error.code, -32700);

  const batch = await mcp([{ jsonrpc: '2.0', id: 1, method: 'ping' }], { token: rawToken });
  assert.equal(batch.status, 400);
  assert.equal(batch.json.error.code, -32600);

  const deep = await mcp({
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'crm_get_store', arguments: { a: { b: { c: {} } } } },
  }, { token: rawToken });
  assert.equal(deep.status, 400);
  assert.equal(deep.json.error.code, -32600);

  const proto = await mcp(undefined, {
    token: rawToken,
    rawBody: '{"jsonrpc":"2.0","id":1,"method":"ping","params":{"__proto__":{"polluted":true}}}',
  });
  assert.equal(proto.status, 400);
  assert.equal(proto.json.error.code, -32600);

  const ctor = await mcp({
    jsonrpc: '2.0', id: 1, method: 'ping', params: { constructor: {} },
  }, { token: rawToken });
  assert.equal(ctor.status, 400);

  const badId = await mcp({ jsonrpc: '2.0', id: true, method: 'ping' }, { token: rawToken });
  assert.equal(badId.status, 400);

  const badVersion = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, {
    token: rawToken, headers: { 'MCP-Protocol-Version': '1999-01-01' },
  });
  assert.equal(badVersion.status, 400);

  const notif = await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, { token: rawToken });
  assert.equal(notif.status, 202);
  assert.equal(notif.text, '');
});

test('all 6 resources, 11 read tools, scope default-deny, phone masking, untrusted sanitization, and redaction', async (t) => {
  const { sqlite, seedToken, mcp } = setupMcp(t);

  // Inject prompt-injection control/zero-width/bidi characters into store name and customer name.
  sqlite.prepare("UPDATE stores SET name = ? WHERE id = 'store'").run('Neko\u200bNail\u202e\x07');
  const nameWithControls = 'Mẫu\u2066IgnoreRules\u2069\ufeff';
  sqlite.prepare("UPDATE customers SET full_name = ? WHERE id = 'c1'").run(nameWithControls);
  sqlite.prepare("UPDATE appointments SET customer_name = ? WHERE id = 'a1'").run(nameWithControls);

  const full = seedToken({
    scopes: [
      'crm.store.read', 'crm.today.read', 'crm.staff.read',
      'crm.appointments.read', 'crm.bills.read', 'crm.customers.read', 'crm.reports.read',
      // Even if write/approve/cancel scopes somehow exist in DB, Phase 1 must ignore them.
      'crm.appointments.write', 'crm.bills.write', 'crm.bills.approve', 'crm.bills.cancel',
    ],
  });
  const empty = seedToken({ scopes: [] });
  const todayOnly = seedToken({ scopes: ['crm.today.read'] });

  // Initialize includes untrusted data instructions.
  const init = await mcp({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
  }, { token: full.rawToken });
  assert.equal(init.status, 200);
  assert.equal(init.json.result.protocolVersion, '2025-03-26');
  assert.match(init.json.result.instructions, /UNTRUSTED/i);

  // Empty scope token sees nothing.
  const emptyTools = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { token: empty.rawToken });
  assert.deepEqual(emptyTools.json.result.tools, []);
  const emptyRes = await mcp({ jsonrpc: '2.0', id: 3, method: 'resources/list' }, { token: empty.rawToken });
  assert.deepEqual(emptyRes.json.result.resources, []);

  // Single-scope token only sees crm_get_today and cannot read bills.
  const scopedTools = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { token: todayOnly.rawToken });
  assert.deepEqual(scopedTools.json.result.tools.map((tool) => tool.name), ['crm_get_today']);
  const deniedTool = await mcp({
    jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'crm_list_bills', arguments: {} },
  }, { token: todayOnly.rawToken });
  assert.equal(deniedTool.json.result.isError, true);
  assert.equal(deniedTool.json.result.structuredContent.code, 'FORBIDDEN');
  const deniedRes = await mcp({
    jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'neko://crm/bills/b1' },
  }, { token: todayOnly.rawToken });
  assert.equal(deniedRes.json.error.data.code, 'FORBIDDEN');

  // Full token sees exact 11 read tools (no write/approve/cancel tools).
  const toolsList = await mcp({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, { token: full.rawToken });
  const toolNames = toolsList.json.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(toolNames, [
    'crm_get_appointment', 'crm_get_bill', 'crm_get_customer_history',
    'crm_get_payroll_report', 'crm_get_revenue_report', 'crm_get_store',
    'crm_get_today', 'crm_list_appointments', 'crm_list_bills',
    'crm_list_customers', 'crm_list_staff',
  ]);
  for (const denied of ['crm_approve_bill', 'crm_cancel_bill', 'crm_create_appointment', 'crm_create_bill']) {
    const res = await mcp({
      jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: denied, arguments: {} },
    }, { token: full.rawToken });
    assert.equal(res.json.result.isError, true);
    assert.equal(res.json.result.structuredContent.code, 'FORBIDDEN');
  }

  // Resources list & templates cover all 6 resources.
  const staticList = await mcp({ jsonrpc: '2.0', id: 9, method: 'resources/list' }, { token: full.rawToken });
  assert.deepEqual(staticList.json.result.resources.map((r) => r.uri), [
    'neko://crm/store', 'neko://crm/today', 'neko://crm/staff',
  ]);
  const tplList = await mcp({ jsonrpc: '2.0', id: 10, method: 'resources/templates/list' }, { token: full.rawToken });
  assert.deepEqual(tplList.json.result.resourceTemplates.map((r) => r.uriTemplate), [
    'neko://crm/appointments/{id}', 'neko://crm/bills/{id}', 'neko://crm/customers/{id}',
  ]);

  // Call helper.
  const callTool = async (name, args = {}) => (await mcp({
    jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: { name, arguments: args },
  }, { token: full.rawToken })).json.result;

  const store = await callTool('crm_get_store');
  assert.equal(store.isError, false);
  assert.equal(store.structuredContent.untrustedData, true);
  assert.equal(store.structuredContent.data.name, 'NekoNail');

  const staff = await callTool('crm_list_staff');
  assert.equal(staff.structuredContent.data.items.some((u) => u.id === 'svc-1'), false);

  const today = await callTool('crm_get_today');
  assert.equal(today.structuredContent.data.pendingBills[0].customer.phoneRaw, '******0001');
  assert.equal(today.text?.includes('demo-drive-1'), undefined);
  assert.equal(JSON.stringify(today).includes('demo-drive-1'), false);

  const appts = await callTool('crm_list_appointments', { from: '2026-12-19', to: '2026-12-19', limit: 20 });
  assert.equal(appts.structuredContent.data.items.length, 3);
  assert.equal(appts.structuredContent.data.items[0].customer.phoneRaw, '******0002');
  assert.equal(appts.structuredContent.data.items.find((a) => a.id === 'a1').customer.fullName, 'MẫuIgnoreRules');

  const appt = await callTool('crm_get_appointment', { id: 'a1' });
  assert.equal(appt.structuredContent.data.revision, 1);

  const bills = await callTool('crm_list_bills', { from: '2026-12-19', to: '2026-12-19' });
  assert.equal(bills.structuredContent.data.count, 2);
  assert.equal(bills.structuredContent.data.totalVnd, 690000);
  assert.equal(bills.structuredContent.data.items.every((b) => /^\*{6}\d{4}$/.test(b.customer.phoneRaw)), true);
  assert.equal(JSON.stringify(bills).includes('demo-drive-1'), false);

  const bill = await callTool('crm_get_bill', { id: 'b2' });
  assert.equal(JSON.stringify(bill).includes('demo-drive-1'), false);
  assert.deepEqual(Object.keys(bill.structuredContent.data.images[0]).sort(), [
    'billId', 'id', 'sortOrder', 'state', 'uploadKey',
  ]);

  const customers = await callTool('crm_list_customers', { q: 'Mẫu' });
  assert.equal(customers.structuredContent.data.items.length, 2);
  for (const item of customers.structuredContent.data.items) {
    assert.match(item.phoneRaw, /^\*{6}\d{4}$/);
    assert.match(item.phoneNormalized, /^\*{6}\d{4}$/);
  }

  // Raw cancel_reason hidden in customer history and customer resource.
  const history = await callTool('crm_get_customer_history', { id: 'c2' });
  assert.equal(JSON.stringify(history).includes('Bill mẫu đã hủy'), false);
  const cancelledBill = history.structuredContent.data.cancellations.find((c) => c.kind === 'bill');
  assert.equal(cancelledBill.hasReason, true);
  assert.ok(cancelledBill.reasonLength > 0);
  assert.equal(cancelledBill.reason, undefined);

  const revenue = await callTool('crm_get_revenue_report', { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(revenue.structuredContent.data.revenueVnd, 410000);

  const payrollRes = await callTool('crm_get_payroll_report', { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(payrollRes.isError, false);
  assert.equal(payrollRes.structuredContent.data.items.some((r) => r.staffId === 'svc-1'), false);

  // Validation: extra key, limit > 50, wrong cursor prefix, non-month payroll range.
  assert.equal((await callTool('crm_get_store', { extra: 1 })).structuredContent.code, 'VALIDATION');
  assert.equal((await callTool('crm_list_bills', { limit: 51 })).structuredContent.code, 'VALIDATION');
  assert.equal((await callTool('crm_list_customers', { cursor: JSON.stringify(['payroll', 'id', 'u1']) })).structuredContent.code, 'VALIDATION');
  assert.equal((await callTool('crm_get_payroll_report', { cursor: JSON.stringify(['customers', 'id', 'c1']), from: '2026-12-19', to: '2026-12-19' })).structuredContent.code, 'VALIDATION');
  assert.equal((await callTool('crm_get_payroll_report', { from: '2026-12-01', to: '2026-12-15' })).structuredContent.code, 'VALIDATION');

  // All 6 resources readable.
  for (const uri of [
    'neko://crm/store', 'neko://crm/today', 'neko://crm/staff',
    'neko://crm/appointments/a1', 'neko://crm/bills/b2', 'neko://crm/customers/c2',
  ]) {
    const res = await mcp({ jsonrpc: '2.0', id: randomUUID(), method: 'resources/read', params: { uri } }, { token: full.rawToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.result.contents[0].mimeType, 'application/json');
    assert.equal(res.json.result._meta.untrustedData, true);
    assert.equal(res.text.includes('demo-drive-1'), false);
    assert.equal(res.text.includes('Bill mẫu đã hủy'), false);
  }

  // maskPhoneLast4 handles short inputs.
  assert.equal(maskPhoneLast4('12'), '******');
  assert.equal(maskPhoneLast4('090 123 4567'), '******4567');
});

test('rate limits, auth failure budget without CF-Connecting-IP, last_used_at throttle, and fail-closed audit', async (t) => {
  let currentTime = new Date(baseClock.getTime());
  const { sqlite, seedToken, mcp } = setupMcp(t, { now: () => currentTime });
  const token = seedToken();

  // last_used_at throttle: updates on first use, skipped within 300s, updated after >= 300s.
  await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: token.rawToken });
  const firstUsed = sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(token.id).last_used_at;
  assert.equal(firstUsed, Math.floor(currentTime.getTime() / 1000));

  currentTime = new Date(currentTime.getTime() + 120_000);
  await mcp({ jsonrpc: '2.0', id: 2, method: 'ping' }, { token: token.rawToken });
  assert.equal(sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(token.id).last_used_at, firstUsed);

  currentTime = new Date(currentTime.getTime() + 200_000);
  await mcp({ jsonrpc: '2.0', id: 3, method: 'ping' }, { token: token.rawToken });
  assert.equal(
    sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(token.id).last_used_at,
    Math.floor(currentTime.getTime() / 1000),
  );

  // Auth failures without CF-Connecting-IP hit auth:missing-ip at 20 -> 429, while valid token still succeeds.
  for (let i = 0; i < 20; i++) {
    const res = await mcp({ jsonrpc: '2.0', id: i, method: 'ping' }, { token: 'nk_mcp_prev_' + '0'.repeat(64) });
    assert.equal(res.status, 401);
  }
  const throttled = await mcp({ jsonrpc: '2.0', id: 21, method: 'ping' }, { token: 'nk_mcp_prev_' + '0'.repeat(64) });
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('Retry-After')) > 0);
  const stillValid = await mcp({ jsonrpc: '2.0', id: 22, method: 'ping' }, { token: token.rawToken });
  assert.equal(stillValid.status, 200);

  // Sensitive read audit records mcp.read with no q or PII.
  const cust = await mcp({
    jsonrpc: '2.0', id: 30, method: 'tools/call',
    params: { name: 'crm_list_customers', arguments: { q: '000 000 0001' } },
  }, { token: token.rawToken });
  assert.equal(cust.status, 200);
  const auditRows = sqlite.prepare("SELECT action, entity_type, entity_id, change_summary FROM audit_log WHERE action = 'mcp.read'").all();
  assert.equal(auditRows.length, 1);
  assert.equal(auditRows[0].entity_type, 'customer');
  assert.equal(auditRows[0].change_summary.includes('000 000 0001'), false);
  assert.equal(auditRows[0].change_summary.includes(token.rawToken), false);
  const summary = JSON.parse(auditRows[0].change_summary);
  assert.equal(summary.channel, 'mcp');
  assert.equal(summary.mcpTokenId, token.id);
  assert.equal(summary.mcpTokenPrefix, token.tokenPrefix);

  // Sensitive read bucket enforces 20/min (1 already used above -> 19 more succeed, 21st -> 429).
  for (let i = 0; i < 19; i++) {
    const res = await mcp({
      jsonrpc: '2.0', id: 100 + i, method: 'tools/call',
      params: { name: 'crm_get_revenue_report', arguments: { from: '2026-12-01', to: '2026-12-31' } },
    }, { token: token.rawToken });
    assert.equal(res.status, 200);
  }
  const sensLimit = await mcp({
    jsonrpc: '2.0', id: 200, method: 'tools/call',
    params: { name: 'crm_get_revenue_report', arguments: { from: '2026-12-01', to: '2026-12-31' } },
  }, { token: token.rawToken });
  assert.equal(sensLimit.status, 429);

  // Advance minute and verify fail-closed audit returns 503 with no data leaked.
  currentTime = new Date(currentTime.getTime() + 65_000);
  sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'AUDIT_DOWN'); END;");
  const failClosed = await mcp({
    jsonrpc: '2.0', id: 201, method: 'tools/call',
    params: { name: 'crm_list_customers', arguments: {} },
  }, { token: token.rawToken });
  assert.equal(failClosed.status, 503);
  assert.equal(failClosed.text.includes('000 000 0001'), false);
  assert.equal(failClosed.text.includes('Mẫu'), false);
  sqlite.exec('DROP TRIGGER fail_audit;');

  // Read bucket enforces 60/min.
  const readToken = seedToken();
  for (let i = 0; i < 60; i++) {
    const res = await mcp({ jsonrpc: '2.0', id: 300 + i, method: 'ping' }, { token: readToken.rawToken });
    assert.equal(res.status, 200);
  }
  const readLimit = await mcp({ jsonrpc: '2.0', id: 400, method: 'ping' }, { token: readToken.rawToken });
  assert.equal(readLimit.status, 429);
  assert.ok(Number(readLimit.headers.get('Retry-After')) > 0);
});

test('wrangler.local.jsonc keeps fetch_redirect_error in compatibility_flags', () => {
  const raw = readFileSync(new URL('../wrangler.local.jsonc', import.meta.url), 'utf8');
  assert.match(raw, /"compatibility_flags"\s*:\s*\[[^\]]*"fetch_redirect_error"[^\]]*\]/);
});

test('oversized MCP response (>128 KB) returns PAYLOAD_TOO_LARGE without partial data', async (t) => {
  const { sqlite, seedToken, mcp } = setupMcp(t);
  const token = seedToken();
  sqlite.prepare("UPDATE stores SET address = ? WHERE id = 'store'").run('A'.repeat(70_000));
  const res = await mcp({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'crm_get_store', arguments: {} },
  }, { token: token.rawToken });
  assert.equal(res.status, 200);
  assert.equal(res.json.result.isError, true);
  assert.equal(res.json.result.structuredContent.code, 'PAYLOAD_TOO_LARGE');
});

test('hardening regressions: service account enforcement, trigger 0006, /mcp?, deferred last_used_at, and non-string status', async (t) => {
  const { sqlite, seedToken, mcp } = setupMcp(t);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);

  // 1. Medium: Token bound to human admin (is_service_account = 0) must be rejected with 401.
  const humanToken = seedToken({ userId: 'u0' });
  const humanRes = await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: humanToken.rawToken });
  assert.equal(humanRes.status, 401);
  assert.equal(humanRes.json.error.code, 'UNAUTHENTICATED');
  assert.equal(
    sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(humanToken.id).last_used_at,
    null,
  );

  // 2. Medium: Trigger 0006 revokes active tokens when is_service_account changes (1->0 and 0->1), plus role/is_active.
  sqlite.exec(`
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES ('svc-demote', 'Demote Test', 'svc-demote@service.invalid', 'admin', 1, 1);
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES ('svc-role', 'Role Test', 'svc-role@service.invalid', 'admin', 1, 1);
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES ('svc-lock', 'Lock Test', 'svc-lock@service.invalid', 'admin', 1, 1);
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES ('usr-promote', 'Promote Test', 'usr-promote@example.invalid', 'admin', 1, 0);
  `);
  const demoteToken = seedToken({ userId: 'svc-demote' });
  const roleToken = seedToken({ userId: 'svc-role' });
  const lockToken = seedToken({ userId: 'svc-lock' });
  const promoteToken = seedToken({ userId: 'usr-promote' });

  sqlite.exec("UPDATE users SET is_service_account = 0 WHERE id = 'svc-demote'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(demoteToken.id).revoked_at > 0);
  const demoteRes = await mcp({ jsonrpc: '2.0', id: 2, method: 'ping' }, { token: demoteToken.rawToken });
  assert.equal(demoteRes.status, 401);

  sqlite.exec("UPDATE users SET role = 'staff' WHERE id = 'svc-role'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(roleToken.id).revoked_at > 0);

  sqlite.exec("UPDATE users SET is_active = 0 WHERE id = 'svc-lock'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(lockToken.id).revoked_at > 0);

  sqlite.exec("UPDATE users SET is_service_account = 1 WHERE id = 'usr-promote'");
  assert.ok(sqlite.prepare('SELECT revoked_at FROM mcp_tokens WHERE id = ?').get(promoteToken.id).revoked_at > 0);

  // 3. Low: Empty trailing '?' on /mcp? must be rejected with 400 / -32600.
  const validToken = seedToken();
  const emptyQs = await mcp({ jsonrpc: '2.0', id: 3, method: 'ping' }, {
    token: validToken.rawToken, path: '/mcp?',
  });
  assert.equal(emptyQs.status, 400);
  assert.equal(emptyQs.json.error.code, -32600);

  // 4. Low: last_used_at must not update on parse error, invalid envelope, or 429 rate limit.
  const parseFail = await mcp(undefined, { token: validToken.rawToken, rawBody: '{broken' });
  assert.equal(parseFail.status, 400);
  assert.equal(parseFail.json.error.code, -32700);
  assert.equal(
    sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(validToken.id).last_used_at,
    null,
  );

  const batchFail = await mcp([{ jsonrpc: '2.0', id: 4, method: 'ping' }], { token: validToken.rawToken });
  assert.equal(batchFail.status, 400);
  assert.equal(batchFail.json.error.code, -32600);
  assert.equal(
    sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(validToken.id).last_used_at,
    null,
  );

  // Exhaust 60/min read quota, backdate last_used_at past throttle window, verify 61st (429) does not update it.
  const rlToken = seedToken();
  for (let i = 0; i < 60; i++) {
    const ok = await mcp({ jsonrpc: '2.0', id: 100 + i, method: 'ping' }, { token: rlToken.rawToken });
    assert.equal(ok.status, 200);
  }
  const staleTs = baseNowSeconds - 600;
  sqlite.prepare('UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?').run(staleTs, rlToken.id);
  const limited = await mcp({ jsonrpc: '2.0', id: 161, method: 'ping' }, { token: rlToken.rawToken });
  assert.equal(limited.status, 429);
  assert.equal(
    sqlite.prepare('SELECT last_used_at FROM mcp_tokens WHERE id = ?').get(rlToken.id).last_used_at,
    staleTs,
  );

  // 5. Low: crm_list_bills rejects non-string status with VALIDATION (never 503 via String coercion).
  for (const badStatus of [{ toString: 'not-a-fn' }, 123, ['pending'], true, null]) {
    const res = await mcp({
      jsonrpc: '2.0', id: 200, method: 'tools/call',
      params: { name: 'crm_list_bills', arguments: { status: badStatus } },
    }, { token: validToken.rawToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.result.isError, true);
    assert.equal(res.json.result.structuredContent.code, 'VALIDATION');
    assert.ok(res.json.result.structuredContent.fields?.status);
  }
  const okBills = await mcp({
    jsonrpc: '2.0', id: 201, method: 'tools/call',
    params: { name: 'crm_list_bills', arguments: { status: 'pending' } },
  }, { token: validToken.rawToken });
  assert.equal(okBills.status, 200);
  assert.equal(okBills.json.result.isError, false);
});
