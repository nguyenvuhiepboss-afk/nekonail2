import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { handleAdminRequest } from './api.ts';
import { seedAdminTestSession } from './admin-test-harness.mjs';
import {
  ASSERTION_HEADER,
  ASSERTION_PURPOSE_LINK_VERIFY,
  ASSERTION_PURPOSE_SELF_READ,
  CUSTOMER_LINK_VERIFY_SCOPE,
  CUSTOMER_SELF_SCOPE,
  SELF_LOOKUP_DENIED_MESSAGE,
  hashOtpCode,
  signCustomerAssertion,
} from './customer-links.ts';
import { handleCustomerLinkConfirmRequest, handleMcpRequest } from './mcp.ts';

const execFileAsync = promisify(execFile);
const origin = 'https://preview.example.invalid';
const baseClock = new Date('2026-12-21T10:00:00.000Z');
const baseNow = Math.floor(baseClock.getTime() / 1000);
const testSecret = 'test-preview-assertion-secret-0123456789abcdef';
const allowedPageId = 'page_neko_001';
const cliPath = fileURLToPath(new URL('../scripts/mcp-token.mjs', import.meta.url));

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function makeDb(sqlite) {
  const prepare = (sql, values = []) => {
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

function loadMigrations(sqlite, maxPrefix = '0008') {
  sqlite.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).sort()) {
    if (name.slice(0, 4) <= maxPrefix) {
      sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
    }
  }
}

function setupSuite(t, { env = 'preview', now = () => baseClock, assertionSecret = testSecret, allowedMessengerPageIds = allowedPageId } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  loadMigrations(sqlite, '0009');
  sqlite.exec(readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  sqlite.exec(`
    INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)
    VALUES
      ('svc-self', 'Javis Self Read', 'svc-self@service.invalid', 'admin', 1, 1),
      ('svc-verify', 'Javis Link Verify', 'svc-verify@service.invalid', 'admin', 1, 1);
    INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
    VALUES
      ('cust-empty', 'Khách Chưa Có Lịch', 'khách chưa có lịch', '0988777666', '0988777666'),
      ('cust-unlinked', 'Khách Chưa Xác Minh', 'khách chưa xác minh', '0977666555', '0977666555');
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by)
    VALUES
      ('a-c1-future', 'c1', '2026-12-25', '17:00', 'ads', 50000, 'active', 'u0'),
      ('a-c1-future-2', 'c1', '2026-12-28', '10:30', 'organic', 0, 'active', 'u0');
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, created_by,
      booking_name, booking_name_search, profile_matches_booking)
    VALUES ('a-shared-phone', 'c1', '2026-12-29', '15:00', 'organic', 'u0', 'Tên khác', 'tên khác', 0);
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, cancelled_at, cancelled_by, created_by)
    VALUES
      ('a-c1-cancelled', 'c1', '2026-12-26', '10:00', 'organic', 0, 'cancelled', '2026-12-20T00:00:00Z', 'u0', 'u0'),
      ('a-empty-cancelled', 'cust-empty', '2026-12-27', '11:00', 'organic', 0, 'cancelled', '2026-12-20T00:00:00Z', 'u0', 'u0');
  `);

  const db = makeDb(sqlite);
  const adminCookie = seedAdminTestSession(sqlite, 'u0', now());

  function seedToken({
    id = randomUUID(),
    userId = 'svc-self',
    scopes = [CUSTOMER_SELF_SCOPE],
    tokenEnv = env,
    expiresAt = Math.floor(now().getTime() / 1000) + 30 * 86400,
    revokedAt = null,
  } = {}) {
    const prefix = tokenEnv === 'production' ? 'prod' : 'prev';
    const rawToken = `nk_mcp_${prefix}_${randomBytes(32).toString('hex')}`;
    sqlite.prepare(`
      INSERT INTO mcp_tokens (
        id, name, env, token_prefix, token_digest, user_id, scopes_json,
        expires_at, revoked_at, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'u0', ?)
    `).run(
      id,
      'tok-' + id.slice(0, 8),
      tokenEnv,
      rawToken.slice(0, 16),
      sha256(rawToken),
      userId,
      JSON.stringify(scopes),
      expiresAt,
      revokedAt,
      Math.floor(now().getTime() / 1000),
    );
    return { id, rawToken, userId };
  }

  function seedLink({
    id = randomUUID(),
    customerId,
    channel = 'messenger',
    pageId = allowedPageId,
    senderId,
    expiresAt = Math.floor(now().getTime() / 1000) + 90 * 86400,
    revokedAt = null,
    revokeReason = null,
  }) {
    const verifiedAt = Math.floor(now().getTime() / 1000) - 60;
    sqlite.prepare(`
      INSERT INTO customer_identity_links (
        id, customer_id, channel, page_id, sender_id, method, verified_by, verified_at, expires_at, revoked_at, revoke_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, 'staff_call_otp', 'u0', ?, ?, ?, ?, ?)
    `).run(id, customerId, channel, pageId, senderId, verifiedAt, expiresAt, revokedAt, revokeReason, verifiedAt);
    return { id };
  }

  async function makeAssertion(overrides = {}) {
    const nowSec = Math.floor(now().getTime() / 1000);
    const payload = {
      v: 1,
      purpose: ASSERTION_PURPOSE_SELF_READ,
      env,
      serviceUserId: 'svc-self',
      channel: 'messenger',
      pageId: allowedPageId,
      senderId: 'psid_customer_1',
      chatType: 'dm',
      iat: nowSec - 5,
      exp: nowSec + 60,
      jti: 'jti_' + randomBytes(12).toString('hex'),
      ...overrides,
    };
    return signCustomerAssertion(payload, assertionSecret ?? testSecret);
  }

  async function callMcp(body, { token, assertion, headers = {}, opts = {} } = {}) {
    const reqHeaders = new Headers({ 'Content-Type': 'application/json', ...headers });
    if (token) reqHeaders.set('Authorization', `Bearer ${token}`);
    if (assertion) reqHeaders.set(ASSERTION_HEADER, assertion);
    const response = await handleMcpRequest(
      new Request(origin + '/mcp', { method: 'POST', headers: reqHeaders, body: JSON.stringify(body) }),
      db,
      { enabled: true, env, now, assertionSecret, allowedMessengerPageIds, ...opts },
    );
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null };
  }

  async function callConfirm(body, { token, assertion, headers = {}, opts = {} } = {}) {
    const reqHeaders = new Headers({ 'Content-Type': 'application/json', ...headers });
    if (token) reqHeaders.set('Authorization', `Bearer ${token}`);
    if (assertion) reqHeaders.set(ASSERTION_HEADER, assertion);
    const response = await handleCustomerLinkConfirmRequest(
      new Request(origin + '/mcp/customer-links/confirm', { method: 'POST', headers: reqHeaders, body: JSON.stringify(body) }),
      db,
      { enabled: true, env, now, assertionSecret, allowedMessengerPageIds, ...opts },
    );
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null };
  }

  async function callAdmin(path, body, { cookie = adminCookie, headers = {}, opts = {} } = {}) {
    const reqHeaders = new Headers({
      Origin: origin,
      'Content-Type': 'application/json',
      ...headers,
    });
    if (cookie) reqHeaders.set('Cookie', cookie);
    const response = await handleAdminRequest(
      new Request(origin + path, { method: 'POST', headers: reqHeaders, body: JSON.stringify(body) }),
      db,
      () => Promise.resolve(new Response('shell')),
      { phase2: true, now, allowedMessengerPageIds, ...opts },
    );
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null };
  }

  return { sqlite, db, seedToken, seedLink, makeAssertion, callMcp, callConfirm, callAdmin, adminCookie };
}

function captureLogs(t) {
  const entries = [];
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = (...args) => entries.push(args.join(' '));
  console.error = (...args) => entries.push(args.join(' '));
  t.after(() => {
    console.warn = origWarn;
    console.error = origError;
  });
  return entries;
}

test('migration 0008 applies cleanly on both 0001-0006 (live shape) and 0001-0007 with foreign_keys ON', (t) => {
  // 0001-0006 + 0008 (without 0007)
  const dbWithout0007 = new DatabaseSync(':memory:');
  t.after(() => dbWithout0007.close());
  loadMigrations(dbWithout0007, '0006');
  const mig0008 = readFileSync(new URL('../migrations/0008_customer_identity_links.sql', import.meta.url), 'utf8');
  dbWithout0007.exec(mig0008);
  assert.deepEqual(dbWithout0007.prepare('PRAGMA foreign_key_check').all(), []);

  // 0001-0008 (repo HEAD)
  const dbFull = new DatabaseSync(':memory:');
  t.after(() => dbFull.close());
  loadMigrations(dbFull, '0008');
  dbFull.exec(readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  assert.deepEqual(dbFull.prepare('PRAGMA foreign_key_check').all(), []);

  // At most 1 active link per (channel, page_id, sender_id).
  dbFull.prepare(`
    INSERT INTO customer_identity_links (
      id, customer_id, channel, page_id, sender_id, method, verified_by, verified_at, expires_at, created_at
    ) VALUES ('lnk-1', 'c1', 'messenger', 'p1', 's1', 'staff_call_otp', 'u0', 1000, 999999, 1000)
  `).run();
  assert.throws(() => {
    dbFull.prepare(`
      INSERT INTO customer_identity_links (
        id, customer_id, channel, page_id, sender_id, method, verified_by, verified_at, expires_at, created_at
      ) VALUES ('lnk-2', 'c2', 'messenger', 'p1', 's1', 'staff_call_otp', 'u0', 1000, 999999, 1000)
    `).run();
  });

  // Delete is blocked.
  assert.throws(() => dbFull.exec("DELETE FROM customer_identity_links WHERE id = 'lnk-1'"), /IDENTITY_LINK_HISTORY/);

  // Changing customer phone automatically revokes active link and in-flight challenge.
  dbFull.prepare(`
    INSERT INTO customer_link_challenges (
      id, customer_id, channel, page_id, sender_id, code_salt, code_digest, expires_at, created_by, created_at
    ) VALUES ('ch-1', 'c1', 'messenger', 'p1', 's2', ?, ?, 999999, 'u0', 1000)
  `).run('0'.repeat(32), 'a'.repeat(64));
  dbFull.prepare("UPDATE customers SET phone_raw = '0999888777', phone_normalized = '0999888777' WHERE id = 'c1'").run();
  const link = dbFull.prepare("SELECT revoked_at, revoke_reason FROM customer_identity_links WHERE id = 'lnk-1'").get();
  assert.ok(link.revoked_at !== null);
  assert.equal(link.revoke_reason, 'phone_changed');
  const ch = dbFull.prepare("SELECT revoked_at FROM customer_link_challenges WHERE id = 'ch-1'").get();
  assert.ok(ch.revoked_at !== null);
});

test('self-lookup covers all 4 cases: verified with bookings, verified empty, unverified, and cross-customer access', async (t) => {
  const logs = captureLogs(t);
  const { sqlite, seedToken, seedLink, makeAssertion, callMcp } = setupSuite(t);
  const selfToken = seedToken({ userId: 'svc-self', scopes: [CUSTOMER_SELF_SCOPE] });
  const staffToken = seedToken({ userId: 'svc-self', scopes: ['crm.appointments.read'] });
  const linkA = seedLink({ customerId: 'c1', senderId: 'psid_a' });
  seedLink({ customerId: 'cust-empty', senderId: 'psid_empty' });

  // tools/list only reveals crm_get_my_appointments; resources are empty.
  const toolsRes = await callMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: selfToken.rawToken });
  assert.equal(toolsRes.status, 200);
  assert.deepEqual(toolsRes.json.result.tools.map((tool) => tool.name), ['crm_get_my_appointments']);
  assert.deepEqual(toolsRes.json.result.tools[0].inputSchema, {
    type: 'object',
    properties: {},
    additionalProperties: false,
  });

  const resList = await callMcp({ jsonrpc: '2.0', id: 2, method: 'resources/list' }, { token: selfToken.rawToken });
  assert.deepEqual(resList.json.result.resources, []);
  const tplList = await callMcp({ jsonrpc: '2.0', id: 3, method: 'resources/templates/list' }, { token: selfToken.rawToken });
  assert.deepEqual(tplList.json.result.resourceTemplates, []);

  // Case 1: Verified customer WITH active appointments gets strictly 3 fields (no cancelled, no PII).
  const a1 = await makeAssertion({ senderId: 'psid_a' });
  const case1 = await callMcp(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: a1 },
  );
  assert.equal(case1.status, 200);
  assert.equal(case1.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(case1.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(case1.headers.get('Content-Security-Policy'), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(case1.json.result.isError, false);
  const data1 = case1.json.result.structuredContent.data;
  assert.equal(data1.timezone, 'Asia/Ho_Chi_Minh');
  assert.deepEqual(data1.appointments, [
    { appointmentDate: '2026-12-25', appointmentTime: '17:00', status: 'active' },
    { appointmentDate: '2026-12-28', appointmentTime: '10:30', status: 'active' },
  ]);
  for (const appt of data1.appointments) {
    assert.deepEqual(Object.keys(appt).sort(), ['appointmentDate', 'appointmentTime', 'status']);
    assert.equal(appt.status, 'active');
  }
  assert.equal(data1.appointments.some((a) => a.appointmentDate === '2026-12-19'), false);
  assert.equal(data1.appointments.some((a) => a.appointmentDate === '2026-12-26'), false);
  const rawPayload1 = JSON.stringify({
    content: case1.json.result.content,
    structuredContent: case1.json.result.structuredContent,
  });
  assert.equal(rawPayload1.includes('phone'), false);
  assert.equal(rawPayload1.includes('090'), false);
  assert.equal(rawPayload1.includes('c1'), false);
  assert.equal(rawPayload1.includes('deposit'), false);

  // Case 2: Verified customer with NO active appointments (only cancelled) gets [].
  const a2 = await makeAssertion({ senderId: 'psid_empty' });
  const case2 = await callMcp(
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: a2 },
  );
  assert.equal(case2.json.result.isError, false);
  assert.deepEqual(case2.json.result.structuredContent.data.appointments, []);

  // Case 3: Unverified customer gets unified ACCESS_DENIED.
  const a3 = await makeAssertion({ senderId: 'psid_unverified' });
  const case3 = await callMcp(
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: a3 },
  );
  assert.equal(case3.json.result.isError, true);
  assert.equal(case3.json.result.structuredContent.code, 'ACCESS_DENIED');
  assert.equal(case3.json.result.structuredContent.message, SELF_LOOKUP_DENIED_MESSAGE);

  // Case 4a: Passing customerId / appointmentId / phone / name to crm_get_my_appointments is blocked with SAME message.
  for (const args of [{ customerId: 'c2' }, { appointmentId: 'a2' }, { phone: '0900000002' }, { q: 'Khách' }]) {
    const a4 = await makeAssertion({ senderId: 'psid_a' });
    const res = await callMcp(
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: args } },
      { token: selfToken.rawToken, assertion: a4 },
    );
    assert.equal(res.json.result.isError, true);
    assert.equal(res.json.result.structuredContent.code, 'ACCESS_DENIED');
    assert.equal(res.json.result.structuredContent.message, SELF_LOOKUP_DENIED_MESSAGE);
  }

  // Case 4b: Self-read token cannot call other MCP tools or read resources.
  for (const toolName of ['crm_list_appointments', 'crm_get_appointment', 'crm_list_customers', 'crm_get_customer_history']) {
    const res = await callMcp(
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: toolName, arguments: toolName.includes('get_') ? { id: 'a1' } : {} } },
      { token: selfToken.rawToken },
    );
    assert.equal(res.json.result.isError, true);
    assert.equal(res.json.result.structuredContent.code, 'FORBIDDEN');
  }
  const resRead = await callMcp(
    { jsonrpc: '2.0', id: 9, method: 'resources/read', params: { uri: 'neko://crm/appointments/a1' } },
    { token: selfToken.rawToken },
  );
  assert.equal(resRead.json.error.code, -32001);

  // Case 4c: Staff token with crm.appointments.read alone cannot call crm_get_my_appointments.
  const aStaff = await makeAssertion({ senderId: 'psid_a' });
  const staffAttempt = await callMcp(
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: staffToken.rawToken, assertion: aStaff },
  );
  assert.equal(staffAttempt.json.result.isError, true);
  assert.equal(staffAttempt.json.result.structuredContent.code, 'FORBIDDEN');

  // Verify privacy-safe audit log & console logs.
  const audits = sqlite.prepare("SELECT actor_id, action, entity_type, entity_id, change_summary FROM audit_log WHERE action = 'mcp.self_read'").all();
  assert.equal(audits.length, 2);
  assert.equal(audits[0].entity_id, linkA.id);
  const allLogs = logs.join('\n') + JSON.stringify(audits);
  for (const sensitive of ['psid_a', 'psid_empty', 'psid_unverified', allowedPageId, selfToken.rawToken, '0900000002', '0988777666', 'Khách Chưa']) {
    assert.equal(allLogs.includes(sensitive), false, `log leaked sensitive value: ${sensitive}`);
  }
});

test('assertion security checks reject replay, expiry, wrong page, non-DM, wrong env/service/purpose, and missing config', async (t) => {
  const logs = captureLogs(t);
  const { sqlite, seedToken, seedLink, makeAssertion, callMcp } = setupSuite(t);
  const selfToken = seedToken({ userId: 'svc-self', scopes: [CUSTOMER_SELF_SCOPE] });
  const link = seedLink({ customerId: 'c1', senderId: 'psid_sec' });

  // Missing secret / too short / empty allowed page list -> 503 fail-closed.
  for (const badOpts of [
    { assertionSecret: undefined },
    { assertionSecret: 'too-short' },
    { allowedMessengerPageIds: '' },
  ]) {
    const a = await makeAssertion({ senderId: 'psid_sec' });
    const res = await callMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
      { token: selfToken.rawToken, assertion: a, opts: badOpts },
    );
    assert.equal(res.status, 503);
    assert.equal(res.json.error.code, 'UNAVAILABLE');
  }

  // Bad assertions all return unified ACCESS_DENIED.
  const badCases = [
    ['missing header', undefined],
    ['bad signature', await signCustomerAssertion({
      v: 1, purpose: ASSERTION_PURPOSE_SELF_READ, env: 'preview', serviceUserId: 'svc-self',
      channel: 'messenger', pageId: allowedPageId, senderId: 'psid_sec', chatType: 'dm',
      iat: baseNow - 5, exp: baseNow + 60, jti: 'jti_badsig_' + randomBytes(8).toString('hex'),
    }, 'wrong-secret-0123456789abcdef0123456789')],
    ['expired', await makeAssertion({ senderId: 'psid_sec', iat: baseNow - 90, exp: baseNow - 1 })],
    ['ttl > 120s', await makeAssertion({ senderId: 'psid_sec', iat: baseNow - 5, exp: baseNow + 300 })],
    ['future iat', await makeAssertion({ senderId: 'psid_sec', iat: baseNow + 60, exp: baseNow + 120 })],
    ['wrong pageId', await makeAssertion({ senderId: 'psid_sec', pageId: 'page_other_999' })],
    ['non-dm chat', await makeAssertion({ senderId: 'psid_sec', chatType: 'group' })],
    ['wrong env', await makeAssertion({ senderId: 'psid_sec', env: 'production' })],
    ['wrong serviceUserId', await makeAssertion({ senderId: 'psid_sec', serviceUserId: 'svc-other' })],
    ['wrong purpose', await makeAssertion({ senderId: 'psid_sec', purpose: ASSERTION_PURPOSE_LINK_VERIFY })],
    ['extra claim customerId', await makeAssertion({ senderId: 'psid_sec', customerId: 'c2' })],
  ];

  for (const [label, assertion] of badCases) {
    const res = await callMcp(
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
      { token: selfToken.rawToken, assertion },
    );
    assert.equal(res.status, 200, label);
    assert.equal(res.json.result.isError, true, label);
    assert.equal(res.json.result.structuredContent.code, 'ACCESS_DENIED', label);
    assert.equal(res.json.result.structuredContent.message, SELF_LOOKUP_DENIED_MESSAGE, label);
  }

  // Replay protection: first use succeeds, second use of exact same jti is rejected.
  const replayAssertion = await makeAssertion({ senderId: 'psid_sec' });
  const first = await callMcp(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: replayAssertion },
  );
  assert.equal(first.json.result.isError, false);
  const second = await callMcp(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: replayAssertion },
  );
  assert.equal(second.json.result.isError, true);
  assert.equal(second.json.result.structuredContent.code, 'ACCESS_DENIED');

  // Revoked link is immediately rejected.
  sqlite.prepare("UPDATE customer_identity_links SET revoked_at = ?, revoke_reason = 'manual' WHERE id = ?").run(baseNow, link.id);
  const afterRevoke = await callMcp(
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_sec' }) },
  );
  assert.equal(afterRevoke.json.result.isError, true);
  assert.equal(afterRevoke.json.result.structuredContent.code, 'ACCESS_DENIED');

  // Ensure no secrets or raw IDs leaked in logs.
  const joinedLogs = logs.join('\n');
  assert.equal(joinedLogs.includes('psid_sec'), false);
  assert.equal(joinedLogs.includes(testSecret), false);
  assert.equal(joinedLogs.includes(replayAssertion), false);
});

test('production limits lookup and verification to configured Messenger test accounts', async (t) => {
  captureLogs(t);
  const pageId = '1001';
  const senderId = '2001';
  const { seedToken, seedLink, makeAssertion, callMcp, callConfirm } = setupSuite(t, {
    env: 'production', allowedMessengerPageIds: `${pageId},1002`,
  });
  const reader = seedToken();
  const verifier = seedToken({ userId: 'svc-verify', scopes: [CUSTOMER_LINK_VERIFY_SCOPE] });
  seedLink({ customerId: 'c1', pageId, senderId });
  seedLink({ customerId: 'c1', pageId, senderId: '2002' });
  seedLink({ customerId: 'c1', pageId: '1002', senderId });
  const body = {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} },
  };
  const lookup = async (claims, pilotAccounts) => callMcp(body, {
    token: reader.rawToken,
    assertion: await makeAssertion({ pageId, senderId, ...claims }),
    opts: { pilotMessengerAccounts: pilotAccounts },
  });
  const confirm = async (claims, pilotAccounts) => callConfirm({ code: '123456' }, {
    token: verifier.rawToken,
    assertion: await makeAssertion({
      pageId, senderId, purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', ...claims,
    }),
    opts: { pilotMessengerAccounts: pilotAccounts },
  });
  const pilotAccounts = `${pageId}:${senderId}`;
  for (const invalidAccounts of [undefined, '', `${pilotAccounts},*`]) {
    assert.equal((await lookup({}, invalidAccounts)).status, 503);
    assert.equal((await confirm({}, invalidAccounts)).status, 503);
  }
  for (const claims of [{ senderId: '2002' }, { pageId: '1002' }]) {
    const denied = await lookup(claims, pilotAccounts);
    assert.equal(denied.json.result.structuredContent.code, 'ACCESS_DENIED');
    assert.equal(denied.json.result.structuredContent.data, undefined);
    assert.equal((await confirm(claims, pilotAccounts)).status, 403);
  }
  assert.equal((await lookup({}, pilotAccounts)).json.result.isError, false);
});

test('OTP linking flow enforces scope isolation, lockout, one-time use, rate limits, and revocation', async (t) => {
  const logs = captureLogs(t);
  const { sqlite, seedToken, makeAssertion, callMcp, callConfirm, callAdmin } = setupSuite(t);
  const selfToken = seedToken({ userId: 'svc-self', scopes: [CUSTOMER_SELF_SCOPE] });
  const verifyToken = seedToken({ userId: 'svc-verify', scopes: [CUSTOMER_LINK_VERIFY_SCOPE] });

  // Bearer MCP token cannot call Admin challenge API.
  const bearerAdminAttempt = await callAdmin(
    '/api/customer-links/challenges',
    { customerId: 'c1', channel: 'messenger', pageId: allowedPageId, senderId: 'psid_otp' },
    { cookie: null, headers: { Authorization: `Bearer ${verifyToken.rawToken}` } },
  );
  assert.equal(bearerAdminAttempt.status, 401);

  // Admin creates challenge (returns 6-digit OTP once, D1 stores salted digest only).
  const challengeRes = await callAdmin('/api/customer-links/challenges', {
    customerId: 'c1',
    channel: 'messenger',
    pageId: allowedPageId,
    senderId: 'psid_otp',
  });
  assert.equal(challengeRes.status, 201);
  assert.equal(challengeRes.headers.get('Cache-Control'), 'private, no-store');
  const { challengeId, code } = challengeRes.json.data;
  assert.match(code, /^[0-9]{6}$/);
  const stored = sqlite.prepare('SELECT code_salt, code_digest FROM customer_link_challenges WHERE id = ?').get(challengeId);
  assert.equal(stored.code_digest, await hashOtpCode(stored.code_salt, code));
  assert.equal(JSON.stringify(stored).includes(code), false);

  // Self-read token cannot confirm OTP links.
  const wrongScopeConfirm = await callConfirm(
    { code },
    {
      token: selfToken.rawToken,
      assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-self', senderId: 'psid_otp' }),
    },
  );
  assert.equal(wrongScopeConfirm.status, 403);
  assert.equal(wrongScopeConfirm.json.error.code, 'FORBIDDEN');

  // Wrong code increments attempts and rejects uniformly.
  const wrongCode = code === '000000' ? '999999' : '000000';
  const badConfirm = await callConfirm(
    { code: wrongCode },
    {
      token: verifyToken.rawToken,
      assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', senderId: 'psid_otp' }),
    },
  );
  assert.equal(badConfirm.status, 403);
  assert.equal(badConfirm.json.error.code, 'VERIFICATION_FAILED');

  // Correct code confirms link ONCE and returns no PII.
  const okConfirm = await callConfirm(
    { code },
    {
      token: verifyToken.rawToken,
      assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', senderId: 'psid_otp' }),
    },
  );
  assert.equal(okConfirm.status, 200);
  assert.equal(okConfirm.json.data.verified, true);
  assert.equal(JSON.stringify(okConfirm.json).includes('c1'), false);

  // Reusing same OTP fails.
  const reuseConfirm = await callConfirm(
    { code },
    {
      token: verifyToken.rawToken,
      assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', senderId: 'psid_otp' }),
    },
  );
  assert.equal(reuseConfirm.status, 403);

  // Now the newly linked sender can read their active appointments!
  const lookup = await callMcp(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_otp' }) },
  );
  assert.equal(lookup.json.result.isError, false);
  assert.ok(lookup.json.result.structuredContent.data.appointments.length >= 2);

  // Admin manual revoke immediately blocks further lookup.
  const activeLink = sqlite.prepare("SELECT id FROM customer_identity_links WHERE sender_id = 'psid_otp' AND revoked_at IS NULL").get();
  const revokeRes = await callAdmin(`/api/customer-links/${activeLink.id}/revoke`, { reason: 'manual' });
  assert.equal(revokeRes.status, 200);
  const blockedAfterRevoke = await callMcp(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_otp' }) },
  );
  assert.equal(blockedAfterRevoke.json.result.isError, true);
  assert.equal(blockedAfterRevoke.json.result.structuredContent.code, 'ACCESS_DENIED');

  // Lockout after 5 wrong attempts even if the 6th attempt uses the right code.
  const ch2 = await callAdmin('/api/customer-links/challenges', {
    customerId: 'c1',
    channel: 'messenger',
    pageId: allowedPageId,
    senderId: 'psid_lockout',
  });
  const code2 = ch2.json.data.code;
  const wrong2 = code2 === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) {
    const r = await callConfirm(
      { code: wrong2 },
      {
        token: verifyToken.rawToken,
        assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', senderId: 'psid_lockout' }),
      },
    );
    assert.equal(r.status, 403);
  }
  const lockedAttempt = await callConfirm(
    { code: code2 },
    {
      token: verifyToken.rawToken,
      assertion: await makeAssertion({ purpose: ASSERTION_PURPOSE_LINK_VERIFY, serviceUserId: 'svc-verify', senderId: 'psid_lockout' }),
    },
  );
  assert.equal(lockedAttempt.status, 403);

  // Neither OTP code nor senderId appears in logs or audit_log.
  const auditText = JSON.stringify(sqlite.prepare('SELECT action, entity_id, change_summary FROM audit_log').all());
  const allText = logs.join('\n') + auditText;
  for (const secretVal of [code, code2, 'psid_otp', 'psid_lockout', allowedPageId]) {
    assert.equal(allText.includes(secretVal), false, `leaked: ${secretVal}`);
  }
});

test('per-sender rate limit blocks noisy sender without blocking other customers, and audit failure fails closed', async (t) => {
  captureLogs(t);
  const { sqlite, seedToken, seedLink, makeAssertion, callMcp } = setupSuite(t);
  const selfToken = seedToken({ userId: 'svc-self', scopes: [CUSTOMER_SELF_SCOPE] });
  seedLink({ customerId: 'c1', senderId: 'psid_noisy' });
  seedLink({ customerId: 'cust-empty', senderId: 'psid_other' });

  for (let i = 0; i < 10; i++) {
    const res = await callMcp(
      { jsonrpc: '2.0', id: i, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
      { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_noisy' }) },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.result.isError, false);
  }
  const throttled = await callMcp(
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_noisy' }) },
  );
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('Retry-After')) >= 1);

  // Other verified customer is still allowed.
  const otherOk = await callMcp(
    { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_other' }) },
  );
  assert.equal(otherOk.status, 200);
  assert.equal(otherOk.json.result.isError, false);

  // Audit write failure fails closed with 503.
  sqlite.exec("CREATE TRIGGER block_self_audit BEFORE INSERT ON audit_log WHEN NEW.action = 'mcp.self_read' BEGIN SELECT RAISE(ABORT, 'AUDIT_DOWN'); END;");
  const failedAudit = await callMcp(
    { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_other' }) },
  );
  assert.equal(failedAudit.status, 503);
  assert.equal(failedAudit.json.error.code, 'UNAVAILABLE');
});

test('CLI scripts/mcp-token.mjs allows explicit customer self-read and verify scopes without expanding default scopes', async () => {
  const { stdout: selfOut } = await execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'preview', '--name', 'Javis Self', '--user-id', 'javis-self',
    '--created-by', 'u0', '--scopes', CUSTOMER_SELF_SCOPE, '--dry-run',
  ]);
  const selfJson = JSON.parse(selfOut.slice(0, selfOut.indexOf('\n}') + 2));
  assert.deepEqual(selfJson.scopes, [CUSTOMER_SELF_SCOPE]);

  const { stdout: verifyOut } = await execFileAsync(process.execPath, [
    cliPath, 'issue', '--env', 'production', '--name', 'Javis Verify', '--user-id', 'javis-verify',
    '--created-by', 'u0', '--scopes', CUSTOMER_LINK_VERIFY_SCOPE, '--dry-run',
  ]);
  const verifyJson = JSON.parse(verifyOut.slice(0, verifyOut.indexOf('\n}') + 2));
  assert.deepEqual(verifyJson.scopes, [CUSTOMER_LINK_VERIFY_SCOPE]);
});

test('security regressions: upcoming-only Asia/Ho_Chi_Minh filter, fail-closed empty page list, rate window cleanup', async (t) => {
  captureLogs(t);
  // 2026-12-20T18:00:00Z is 2026-12-21 01:00 in Asia/Ho_Chi_Minh.
  const vnMidnightClock = () => new Date('2026-12-20T18:00:00.000Z');
  const { sqlite, seedToken, seedLink, makeAssertion, callMcp, callAdmin } = setupSuite(t, { now: vnMidnightClock });
  const selfToken = seedToken({ userId: 'svc-self', scopes: [CUSTOMER_SELF_SCOPE] });

  sqlite.prepare(`
    INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
    VALUES ('cust-history', 'Khách Lâu Năm', 'khách lâu năm', '0911222333', '0911222333')
  `).run();
  const insertAppt = sqlite.prepare(`
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by)
    VALUES (?, 'cust-history', ?, '10:00', 'organic', 0, 'active', 'u0')
  `);
  for (let day = 1; day <= 20; day++) {
    insertAppt.run(`a-past-${day}`, `2026-01-${String(day).padStart(2, '0')}`);
  }
  insertAppt.run('a-yesterday-vn', '2026-12-20');
  insertAppt.run('a-today-vn', '2026-12-21');
  insertAppt.run('a-future-vn', '2026-12-25');
  seedLink({ customerId: 'cust-history', senderId: 'psid_history' });

  // Seed an expired mcp_rate_windows row to confirm cleanup runs.
  const nowSec = Math.floor(vnMidnightClock().getTime() / 1000);
  sqlite.prepare(`
    INSERT INTO mcp_rate_windows (bucket, minute, requests, expires_at)
    VALUES ('self_lookup:expired_row', 1, 1, ?)
  `).run(nowSec - 10);

  const res = await callMcp(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
    { token: selfToken.rawToken, assertion: await makeAssertion({ senderId: 'psid_history' }) },
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.result.isError, false);
  assert.deepEqual(res.json.result.structuredContent.data.appointments, [
    { appointmentDate: '2026-12-21', appointmentTime: '10:00', status: 'active' },
    { appointmentDate: '2026-12-25', appointmentTime: '10:00', status: 'active' },
  ]);

  const expiredRemaining = sqlite.prepare("SELECT COUNT(*) AS n FROM mcp_rate_windows WHERE bucket = 'self_lookup:expired_row'").get();
  assert.equal(expiredRemaining.n, 0);

  // Admin challenge creation must fail closed (503) when MCP_ALLOWED_MESSENGER_PAGE_IDS is empty.
  const emptyListRes = await callAdmin(
    '/api/customer-links/challenges',
    { customerId: 'c1', channel: 'messenger', pageId: 'arbitrary_unlisted_page', senderId: 'psid_any' },
    { opts: { allowedMessengerPageIds: '' } },
  );
  assert.equal(emptyListRes.status, 503);
  assert.equal(emptyListRes.json.error.code, 'UNAVAILABLE');
});

test('CLI scripts/mcp-token.mjs forbids mixing customer scopes with staff/verify scopes and rejects control chars in --service-email', async () => {
  const { buildIssueSql, parseScopes } = await import('../scripts/mcp-token.mjs');

  for (const mixed of [
    `${CUSTOMER_SELF_SCOPE},crm.appointments.read`,
    `${CUSTOMER_SELF_SCOPE},${CUSTOMER_LINK_VERIFY_SCOPE}`,
    `${CUSTOMER_LINK_VERIFY_SCOPE},crm.customers.read`,
  ]) {
    assert.throws(() => parseScopes(mixed), /mix|separate|alone|isolate/i);
    await assert.rejects(
      execFileAsync(process.execPath, [
        cliPath, 'issue', '--env', 'preview', '--name', 'Mixed', '--user-id', 'javis-mix',
        '--created-by', 'u0', '--scopes', mixed, '--dry-run',
      ]),
    );
  }

  assert.throws(() => buildIssueSql({
    env: 'preview',
    name: 'Mixed Direct',
    userId: 'javis-mix-2',
    createdBy: 'u0',
    scopes: [CUSTOMER_SELF_SCOPE, 'crm.appointments.read'],
    days: 30,
  }), /mix|separate|alone|isolate/i);

  assert.throws(() => buildIssueSql({
    env: 'preview',
    name: 'Ctrl Email',
    userId: 'javis-ctrl',
    createdBy: 'u0',
    scopes: [CUSTOMER_SELF_SCOPE],
    days: 30,
    createServiceUser: true,
    serviceUserEmail: 'svc\r\n@service.invalid',
  }), /email/i);
});
