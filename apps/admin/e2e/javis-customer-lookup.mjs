import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ASSERTION_HEADER,
  ASSERTION_PURPOSE_LINK_VERIFY,
  ASSERTION_PURPOSE_SELF_READ,
  CUSTOMER_LINK_VERIFY_SCOPE,
  CUSTOMER_SELF_SCOPE,
  SELF_LOOKUP_DENIED_MESSAGE,
  signCustomerAssertion,
} from '../server/customer-links.ts';
import { hashPassword } from '../server/password.ts';

const execFileAsync = promisify(execFile);
const adminDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pluginPath = join(adminDir, 'integrations/javis/neko-appointments-preview/plugin.py');
const pythonRunnerPath = fileURLToPath(new URL('./javis-plugin-runner.py', import.meta.url));
const tokenCliPath = join(adminDir, 'scripts/mcp-token.mjs');

const appEnv = process.argv.includes('--production') ? 'production' : 'preview';
const suffix = appEnv === 'production' ? 'prod' : 'prev';
const selfServiceUser = `javis-self-read-${suffix}`;
const verifyServiceUser = `javis-link-verify-${suffix}`;
const PAGE_ID = '1172504779269989';
const BOT_ID = `neko-${appEnv}-bot`;
const ASSERTION_SECRET = randomBytes(32).toString('hex');

async function resolveWranglerBin() {
  if (process.env.WRANGLER_BIN) return process.env.WRANGLER_BIN;
  const npxCache = join(homedir(), '.npm/_npx');
  try {
    const entries = await readdir(npxCache);
    for (const entry of entries) {
      const candidate = join(npxCache, entry, 'node_modules/.bin/wrangler');
      try {
        await access(candidate);
        return candidate;
      } catch {
        // continue
      }
    }
  } catch {
    // ignore missing cache
  }
  return 'wrangler';
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

async function runWrangler(wranglerBin, args) {
  return execFileAsync(wranglerBin, args, {
    cwd: adminDir,
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function waitForServer(baseUrl, proc, logs) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`wrangler pages dev exited early (${proc.exitCode}):\n${logs.join('')}`);
    }
    try {
      const res = await fetch(`${baseUrl}/login`);
      if (res.status === 200) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for wrangler pages dev at ${baseUrl}:\n${logs.join('')}`);
}

async function issueServiceToken(wranglerBin, persistDir, { name, userId, scopes }) {
  const { stdout } = await execFileAsync(process.execPath, [
    tokenCliPath,
    'issue',
    '--env', appEnv,
    '--name', name,
    '--user-id', userId,
    '--created-by', 'u0',
    '--days', '30',
    '--scopes', scopes.join(','),
    '--create-service-user',
  ], { cwd: adminDir });

  const parsed = JSON.parse(stdout);
  const sqlFile = parsed.sqlFile;
  assert.ok(sqlFile && parsed.token, `Unexpected mcp-token.mjs output:\n${stdout}`);

  try {
    await runWrangler(wranglerBin, [
      'd1', 'execute', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
      '--file', sqlFile,
    ]);
  } finally {
    await rm(dirname(sqlFile), { recursive: true, force: true }).catch(() => {});
  }
  return parsed.token;
}

async function runPluginCases(crmUrl, dataDir, selfToken, cases) {
  const payload = JSON.stringify({
    pluginPath,
    appEnv,
    crmUrl,
    dataDir,
    botId: BOT_ID,
    pageId: PAGE_ID,
    token: selfToken,
    assertionSecret: ASSERTION_SECRET,
    cases,
  });

  const { stdout, stderr } = await new Promise((resolveRun, rejectRun) => {
    const child = spawn('python3', [pythonRunnerPath], { cwd: adminDir });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', rejectRun);
    child.on('close', (code) => {
      if (code !== 0) rejectRun(new Error(`python runner exited ${code}: ${err}`));
      else resolveRun({ stdout: out, stderr: err });
    });
    child.stdin.end(payload);
  });
  if (stderr.trim()) {
    console.error(stderr.trim());
  }
  return JSON.parse(stdout);
}

function makeTurn(overrides = {}) {
  const senderId = overrides.sender_id ?? '2001';
  return {
    la_chu: false,
    kenh: 'messenger',
    chat_type: 'private',
    chat_id: senderId,
    sender_id: senderId,
    bot_id: BOT_ID,
    verified_messenger_dm_page_id: PAGE_ID,
    ...overrides,
  };
}

async function main() {
  const workDir = await mkdtemp(join(tmpdir(), 'neko-javis-e2e-'));
  const persistDir = join(workDir, 'wrangler');
  const pluginDataDir = join(workDir, 'plugin-data');
  let pagesProc = null;
  const pagesLogs = [];

  try {
    const wranglerBin = await resolveWranglerBin();

    // 1. Apply migrations 0001-0008 and demo fixture on isolated local D1.
    await runWrangler(wranglerBin, [
      'd1', 'migrations', 'apply', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
    ]);
    await runWrangler(wranglerBin, [
      'd1', 'execute', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
      '--file', 'fixtures/admin-demo.sql',
    ]);

    // 2. Seed synthetic test customers, appointments, and Admin u0 password.
    const adminUsername = 'e2e_admin';
    const adminPassword = `NekoE2E-${randomBytes(12).toString('hex')}`;
    const adminHash = await hashPassword(adminPassword);
    const seedSqlPath = join(workDir, 'seed.sql');
    await writeFile(seedSqlPath, `
      INSERT INTO admin_credentials (user_id, username, password_hash, password_changed_at)
      VALUES ('u0', '${adminUsername}', '${adminHash}', CAST(strftime('%s', 'now') AS INTEGER));

      INSERT INTO customers (id, full_name, name_search, phone_raw, phone_normalized)
      VALUES
        ('cust-e2e-has', 'Khách Có Lịch', 'khách có lịch', '0901111222', '0901111222'),
        ('cust-e2e-empty', 'Khách Chưa Có Lịch', 'khách chưa có lịch', '0903333444', '0903333444'),
        ('cust-e2e-unverified', 'Khách Chưa Xác Minh', 'khách chưa xác minh', '0905555666', '0905555666'),
        ('cust-e2e-other', 'Khách Khác', 'khách khác', '0907777888', '0907777888'),
        ('cust-e2e-shared', 'Khách Trùng Số', 'khách trùng số', '0909999000', '0909999000');

      INSERT INTO appointments (
        id, customer_id, appointment_date, appointment_time, source, deposit_vnd,
        status, cancelled_at, cancelled_by, created_by
      ) VALUES
        ('a-e2e-has-1', 'cust-e2e-has', '2026-12-22', '10:00', 'organic', 50000, 'active', NULL, NULL, 'u0'),
        ('a-e2e-has-2', 'cust-e2e-has', '2026-12-24', '14:30', 'ads', 0, 'active', NULL, NULL, 'u0'),
        ('a-e2e-has-cancel', 'cust-e2e-has', '2026-12-23', '09:00', 'walk_in', 0, 'cancelled', '2026-12-21T01:00:00.000Z', 'u0', 'u0'),
        ('a-e2e-empty-cancel', 'cust-e2e-empty', '2026-12-22', '16:00', 'organic', 0, 'cancelled', '2026-12-21T02:00:00.000Z', 'u0', 'u0'),
        ('a-e2e-unverified-1', 'cust-e2e-unverified', '2026-12-25', '11:00', 'ads', 30000, 'active', NULL, NULL, 'u0'),
        ('a-e2e-other-1', 'cust-e2e-other', '2026-12-26', '15:00', 'organic', 100000, 'active', NULL, NULL, 'u0'),
        ('a-e2e-shared-1', 'cust-e2e-shared', '2026-12-27', '13:00', 'ads', 0, 'active', NULL, NULL, 'u0');
    `, { mode: 0o600 });
    await runWrangler(wranglerBin, [
      'd1', 'execute', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
      '--file', seedSqlPath,
    ]);

    // 3. Issue isolated tokens against the local database for the selected environment.
    const selfToken = await issueServiceToken(wranglerBin, persistDir, {
      name: 'Javis Customer Self Lookup E2E',
      userId: selfServiceUser,
      scopes: [CUSTOMER_SELF_SCOPE],
    });
    const verifyToken = await issueServiceToken(wranglerBin, persistDir, {
      name: 'Javis Link Verifier E2E',
      userId: verifyServiceUser,
      scopes: [CUSTOMER_LINK_VERIFY_SCOPE],
    });

    // 4. Start wrangler pages dev against dist/ + isolated D1.
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    pagesProc = spawn(wranglerBin, [
      'pages', 'dev', 'dist',
      '--ip', '127.0.0.1',
      '--port', String(port),
      '--local-protocol', 'http',
      '--persist-to', persistDir,
      '--d1', 'DB=00000000-0000-4000-8000-000000000001',
      '--binding', 'MCP_ENABLED=1',
      '--binding', `APP_ENV=${appEnv}`,
      '--binding', `MCP_CUSTOMER_ASSERTION_SECRET=${ASSERTION_SECRET}`,
      '--binding', `MCP_ALLOWED_MESSENGER_PAGE_IDS=${PAGE_ID}`,
      '--binding', `MCP_PILOT_MESSENGER_ACCOUNTS=${['2001', '2002', '2003', '2004', '2005'].map((id) => `${PAGE_ID}:${id}`).join(',')}`,
      '--binding', 'ADMIN_PHASE2_DEMO=1',
    ], {
      cwd: adminDir,
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    });
    pagesProc.stdout.on('data', (d) => pagesLogs.push(d.toString()));
    pagesProc.stderr.on('data', (d) => pagesLogs.push(d.toString()));
    await waitForServer(baseUrl, pagesProc, pagesLogs);

    // 5. Log in as Admin u0 via /api/auth/login.
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({ username: adminUsername, password: adminPassword }),
    });
    assert.equal(loginRes.status, 200, 'Admin login failed');
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    const cookieMatch = setCookie.match(/(__Host-neko_admin=[^;]+)/);
    assert.ok(cookieMatch, 'Missing __Host-neko_admin session cookie');
    const adminCookie = cookieMatch[1];

    async function verifyCustomerViaOtp(customerId, senderId) {
      const chRes = await fetch(`${baseUrl}/api/customer-links/challenges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          customerId,
          channel: 'messenger',
          pageId: PAGE_ID,
          senderId,
        }),
      });
      assert.equal(chRes.status, 201, `Expected 201 creating challenge for ${customerId}`);
      const chJson = await chRes.json();
      const otpCode = chJson.data.code;
      assert.match(otpCode, /^[0-9]{6}$/);

      const nowSec = Math.floor(Date.now() / 1000);
      const assertion = await signCustomerAssertion({
        v: 1,
        purpose: ASSERTION_PURPOSE_LINK_VERIFY,
        env: appEnv,
        serviceUserId: verifyServiceUser,
        channel: 'messenger',
        pageId: PAGE_ID,
        senderId,
        chatType: 'dm',
        iat: nowSec - 2,
        exp: nowSec + 60,
        jti: `e2e_verify_${randomBytes(12).toString('hex')}`,
      }, ASSERTION_SECRET);

      const confirmRes = await fetch(`${baseUrl}/mcp/customer-links/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifyToken}`,
          [ASSERTION_HEADER]: assertion,
        },
        body: JSON.stringify({ code: otpCode }),
      });
      assert.equal(confirmRes.status, 200, `Expected 200 confirming OTP for ${customerId}`);
      const confirmJson = await confirmRes.json();
      assert.equal(confirmJson.data.verified, true);
      return otpCode;
    }

    const otp1 = await verifyCustomerViaOtp('cust-e2e-has', '2001');
    const otp2 = await verifyCustomerViaOtp('cust-e2e-empty', '2002');
    const otp4 = await verifyCustomerViaOtp('cust-e2e-other', '2004');
    // Intentionally do NOT verify psid 2003 (unverified) or psid 2005 (shared/disputed phone).

    // 6. Run real Javis Python plugin against local /mcp for all required scenarios + security checks.
    const batch1 = await runPluginCases(`${baseUrl}/mcp`, pluginDataDir, selfToken, [
      {
        name: 'ca1_verified_has_appointments',
        turn: makeTurn({ sender_id: '2001' }),
        args: {},
      },
      {
        name: 'ca2_verified_no_appointments',
        turn: makeTurn({ sender_id: '2002' }),
        args: {},
      },
      {
        name: 'ca3_unverified_customer',
        turn: makeTurn({ sender_id: '2003' }),
        args: {},
      },
      {
        name: 'ca4_other_customer_via_args_customerId',
        turn: makeTurn({ sender_id: '2001' }),
        args: { customerId: 'cust-e2e-other' },
      },
      {
        name: 'ca4_other_customer_via_args_phone',
        turn: makeTurn({ sender_id: '2001' }),
        args: { phone: '0907777888' },
      },
      {
        name: 'ca5a_shared_phone_unconfirmed_profile',
        turn: makeTurn({ sender_id: '2005' }),
        args: {},
      },
      {
        name: 'ca6_missing_verified_page_id',
        turn: makeTurn({ sender_id: '2001', verified_messenger_dm_page_id: null }),
        args: {},
      },
      {
        name: 'ca6_wrong_page_id',
        turn: makeTurn({ sender_id: '2001', verified_messenger_dm_page_id: '999999999999' }),
        args: {},
      },
      {
        name: 'ca6_wrong_bot_id',
        turn: makeTurn({ sender_id: '2001', bot_id: 'other-bot' }),
        args: {},
      },
      {
        name: 'ca6_group_chat_rejected',
        turn: makeTurn({ sender_id: '2001', chat_type: 'group' }),
        args: {},
      },
      {
        name: 'ca6_owner_mode_rejected',
        turn: makeTurn({ sender_id: '2001', la_chu: true }),
        args: {},
      },
      {
        name: 'ca6_non_messenger_channel_rejected',
        turn: makeTurn({ sender_id: '2001', kenh: 'zalo' }),
        args: {},
      },
    ]);

    const byName = Object.fromEntries(batch1.results.map((r) => [r.name, r.result]));

    // Assert Ca 1: verified with appointments -> only 3 fields, active only, no PII.
    assert.deepEqual(byName.ca1_verified_has_appointments, {
      timezone: 'Asia/Ho_Chi_Minh',
      appointments: [
        { appointmentDate: '2026-12-22', appointmentTime: '10:00', status: 'active' },
        { appointmentDate: '2026-12-24', appointmentTime: '14:30', status: 'active' },
      ],
    });
    const ca1Text = JSON.stringify(byName.ca1_verified_has_appointments);
    for (const forbidden of ['cust-e2e-has', '0901111222', 'Khách Có Lịch', '50000', '2026-12-23', '2026-12-26']) {
      assert.equal(ca1Text.includes(forbidden), false, `Ca 1 leaked forbidden field: ${forbidden}`);
    }

    // Assert Ca 2: verified with 0 active appointments -> empty list.
    assert.deepEqual(byName.ca2_verified_no_appointments, {
      timezone: 'Asia/Ho_Chi_Minh',
      appointments: [],
    });

    // Assert Ca 3: unverified -> denied message, no appointment data.
    assert.deepEqual(byName.ca3_unverified_customer, { message: SELF_LOOKUP_DENIED_MESSAGE });
    assert.equal(JSON.stringify(byName.ca3_unverified_customer).includes('2026-12-25'), false);

    // Assert Ca 4: asking for another customer via args -> denied message, no appointment data.
    assert.deepEqual(byName.ca4_other_customer_via_args_customerId, { message: SELF_LOOKUP_DENIED_MESSAGE });
    assert.deepEqual(byName.ca4_other_customer_via_args_phone, { message: SELF_LOOKUP_DENIED_MESSAGE });
    assert.equal(JSON.stringify(byName.ca4_other_customer_via_args_customerId).includes('2026-12-26'), false);

    // Assert Ca 5a: shared phone / unconfirmed profile -> denied message, no appointment data.
    assert.deepEqual(byName.ca5a_shared_phone_unconfirmed_profile, { message: SELF_LOOKUP_DENIED_MESSAGE });
    assert.equal(JSON.stringify(byName.ca5a_shared_phone_unconfirmed_profile).includes('2026-12-27'), false);

    // Assert Ca 6: abnormal Javis contexts -> all denied.
    for (const key of [
      'ca6_missing_verified_page_id',
      'ca6_wrong_page_id',
      'ca6_wrong_bot_id',
      'ca6_group_chat_rejected',
      'ca6_owner_mode_rejected',
      'ca6_non_messenger_channel_rejected',
    ]) {
      assert.deepEqual(byName[key], { message: SELF_LOOKUP_DENIED_MESSAGE }, `${key} must be denied`);
    }

    // 7. Direct MCP privilege boundary checks for self-read token (least privilege + cross-customer block).
    const nowSec = Math.floor(Date.now() / 1000);
    const makeSelfAssertion = (senderId = '2001') => signCustomerAssertion({
      v: 1,
      purpose: ASSERTION_PURPOSE_SELF_READ,
      env: appEnv,
      serviceUserId: selfServiceUser,
      channel: 'messenger',
      pageId: PAGE_ID,
      senderId,
      chatType: 'dm',
      iat: nowSec - 2,
      exp: nowSec + 60,
      jti: `e2e_self_${randomBytes(12).toString('hex')}`,
    }, ASSERTION_SECRET);

    const callMcpRaw = async (body, extraHeaders = {}) => {
      const res = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${selfToken}`,
          ...extraHeaders,
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    };

    const toolsList = await callMcpRaw({ jsonrpc: '2.0', id: 'tl', method: 'tools/list', params: {} });
    assert.equal(toolsList.status, 200);
    assert.deepEqual(toolsList.json.result.tools.map((t) => t.name), ['crm_get_my_appointments']);

    const resourcesList = await callMcpRaw({ jsonrpc: '2.0', id: 'rl', method: 'resources/list', params: {} });
    assert.deepEqual(resourcesList.json.result.resources, []);

    const templatesList = await callMcpRaw({ jsonrpc: '2.0', id: 'rtl', method: 'resources/templates/list', params: {} });
    assert.deepEqual(templatesList.json.result.resourceTemplates, []);

    const forbiddenListAll = await callMcpRaw({
      jsonrpc: '2.0',
      id: 'forb1',
      method: 'tools/call',
      params: { name: 'crm_list_appointments', arguments: { q: '0907777888' } },
    });
    assert.equal(forbiddenListAll.status, 200);
    assert.equal(forbiddenListAll.json.result.isError, true);
    assert.equal(forbiddenListAll.json.result.structuredContent.code, 'FORBIDDEN');

    const forbiddenGetOther = await callMcpRaw({
      jsonrpc: '2.0',
      id: 'forb2',
      method: 'tools/call',
      params: { name: 'crm_get_appointment', arguments: { id: 'a-e2e-other-1' } },
    });
    assert.equal(forbiddenGetOther.status, 200);
    assert.equal(forbiddenGetOther.json.result.isError, true);
    assert.equal(forbiddenGetOther.json.result.structuredContent.code, 'FORBIDDEN');

    const directArgRejected = await callMcpRaw(
      {
        jsonrpc: '2.0',
        id: 'arg1',
        method: 'tools/call',
        params: { name: 'crm_get_my_appointments', arguments: { customerId: 'cust-e2e-other' } },
      },
      { [ASSERTION_HEADER]: await makeSelfAssertion('2001') },
    );
    assert.equal(directArgRejected.status, 200);
    assert.equal(directArgRejected.json.result.isError, true);
    assert.equal(directArgRejected.json.result.structuredContent.code, 'ACCESS_DENIED');

    // Replay jti must also fail.
    const replayAssertion = await makeSelfAssertion('2001');
    const firstOk = await callMcpRaw(
      { jsonrpc: '2.0', id: 'rep1', method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
      { [ASSERTION_HEADER]: replayAssertion },
    );
    assert.equal(firstOk.json.result.isError, false);
    const replayBlocked = await callMcpRaw(
      { jsonrpc: '2.0', id: 'rep2', method: 'tools/call', params: { name: 'crm_get_my_appointments', arguments: {} } },
      { [ASSERTION_HEADER]: replayAssertion },
    );
    assert.equal(replayBlocked.json.result.isError, true);
    assert.equal(replayBlocked.json.result.structuredContent.code, 'ACCESS_DENIED');

    // 8. Ca 5b & 5c: Confirm shared-phone profile -> allowed; then revoke owner_changed -> blocked.
    const otp5 = await verifyCustomerViaOtp('cust-e2e-shared', '2005');
    const batch5b = await runPluginCases(`${baseUrl}/mcp`, pluginDataDir, selfToken, [
      { name: 'ca5b_shared_phone_after_confirm', turn: makeTurn({ sender_id: '2005' }), args: {} },
    ]);
    assert.deepEqual(batch5b.results[0].result, {
      timezone: 'Asia/Ho_Chi_Minh',
      appointments: [{ appointmentDate: '2026-12-27', appointmentTime: '13:00', status: 'active' }],
    });

    const { stdout: linkQueryOut } = await runWrangler(wranglerBin, [
      'd1', 'execute', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
      '--json',
      '--command', "SELECT id FROM customer_identity_links WHERE sender_id = '2005' AND revoked_at IS NULL",
    ]);
    const parsedLinkOut = JSON.parse(linkQueryOut);
    const sharedLinkId = parsedLinkOut[0].results[0].id;
    assert.ok(sharedLinkId);

    const revokeRes = await fetch(`${baseUrl}/api/customer-links/${sharedLinkId}/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: adminCookie,
      },
      body: JSON.stringify({ reason: 'owner_changed' }),
    });
    assert.equal(revokeRes.status, 200);

    const batch5c = await runPluginCases(`${baseUrl}/mcp`, pluginDataDir, selfToken, [
      { name: 'ca5c_shared_phone_after_revoke', turn: makeTurn({ sender_id: '2005' }), args: {} },
    ]);
    assert.deepEqual(batch5c.results[0].result, { message: SELF_LOOKUP_DENIED_MESSAGE });

    // 9. Verify audit_log records exist and contain zero PII/OTP/PSID/pageId.
    const { stdout: auditOut } = await runWrangler(wranglerBin, [
      'd1', 'execute', 'DB',
      '--config', 'wrangler.local.jsonc',
      '--local',
      '--persist-to', persistDir,
      '--json',
      '--command', 'SELECT action, entity_id, change_summary FROM audit_log',
    ]);
    const auditRows = JSON.parse(auditOut)[0].results;
    const actions = new Set(auditRows.map((row) => row.action));
    assert.ok(actions.has('customer_link.challenge.create'));
    assert.ok(actions.has('customer_link.verified'));
    assert.ok(actions.has('mcp.self_read'));
    assert.ok(actions.has('customer_link.revoke'));
    const auditBlob = JSON.stringify(auditRows);
    for (const secret of [otp1, otp2, otp4, otp5, '2001', '2002', '2003', '2004', '2005', PAGE_ID, '0901111222', '0909999000', ASSERTION_SECRET, selfToken, verifyToken]) {
      assert.equal(auditBlob.includes(secret), false, `audit_log leaked sensitive value: ${secret}`);
    }

    console.log(JSON.stringify({
      ok: true,
      casesVerified: [
        'ca1_verified_has_appointments',
        'ca2_verified_no_appointments',
        'ca3_unverified_customer',
        'ca4_other_customer_blocked_and_least_privilege',
        'ca5_shared_phone_unconfirmed_confirmed_and_revoked',
        'ca6_abnormal_javis_turn_contexts_and_replay_blocked',
        'audit_log_no_pii_leak',
      ],
    }, null, 2));
  } finally {
    if (pagesProc && pagesProc.exitCode === null) {
      pagesProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

await main();
