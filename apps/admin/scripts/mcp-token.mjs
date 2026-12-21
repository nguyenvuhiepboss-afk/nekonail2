import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const EMAIL_PATTERN = /^[^@\s']+@[^@\s']+$/;
export const MCP_ENV_LIMITS = Object.freeze({
  preview: Object.freeze({ prefix: 'prev', defaultDays: 30, maxDays: 30 }),
  production: Object.freeze({ prefix: 'prod', defaultDays: 90, maxDays: 90 }),
});

export const MCP_READ_SCOPES = Object.freeze([
  'crm.store.read',
  'crm.today.read',
  'crm.staff.read',
  'crm.appointments.read',
  'crm.bills.read',
  'crm.customers.read',
  'crm.reports.read',
]);

export const MCP_CUSTOMER_SCOPES = Object.freeze([
  'crm.customer_appointments.self.read',
  'crm.customer_links.verify',
]);

const READ_SCOPE_SET = new Set([...MCP_READ_SCOPES, ...MCP_CUSTOMER_SCOPES]);
const CUSTOMER_SCOPE_SET = new Set(MCP_CUSTOMER_SCOPES);
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const TOKEN_PREFIX_LENGTH = 16;

function assertScopeIsolation(scopes) {
  const hasCustomerScope = scopes.some((scope) => CUSTOMER_SCOPE_SET.has(scope));
  if (hasCustomerScope && scopes.length > 1) {
    throw new Error(
      'Invalid scopes: customer scopes (crm.customer_appointments.self.read, crm.customer_links.verify) must be issued alone and cannot be mixed with staff or other scopes.',
    );
  }
}

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function assertId(value, flag) {
  if (!ID_PATTERN.test(value ?? '')) {
    throw new Error(`Invalid ${flag}: expected 1-128 ASCII chars [A-Za-z0-9_-].`);
  }
  return value;
}

function assertEnv(value) {
  if (value !== 'preview' && value !== 'production') {
    throw new Error('Invalid --env: must be "preview" or "production".');
  }
  return value;
}

function assertLabel(value, flag) {
  if (typeof value !== 'string' || !value.trim() || value.length > 120 || CONTROL_CHAR_RE.test(value)) {
    throw new Error(`Invalid ${flag}: expected 1-120 printable characters.`);
  }
  return value.trim();
}

export function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateToken(env) {
  const config = MCP_ENV_LIMITS[assertEnv(env)];
  const rawToken = `nk_mcp_${config.prefix}_${randomBytes(32).toString('hex')}`;
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, TOKEN_PREFIX_LENGTH),
    tokenDigest: sha256Hex(rawToken),
  };
}

export function parseScopes(raw) {
  if (raw === undefined) return [...MCP_READ_SCOPES];
  const parts = raw.split(',').map((item) => item.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error('Invalid --scopes: must contain at least one scope.');
  const unique = [...new Set(parts)];
  for (const scope of unique) {
    if (!READ_SCOPE_SET.has(scope)) {
      throw new Error(`Scope not allowed in Phase 1 (read-only): ${scope}`);
    }
  }
  assertScopeIsolation(unique);
  return unique;
}

export function parseDays(raw, env) {
  const config = MCP_ENV_LIMITS[assertEnv(env)];
  if (raw === undefined) return config.defaultDays;
  if (!/^\d+$/.test(raw)) throw new Error('Invalid --days: must be a positive integer.');
  const days = Number(raw);
  if (!Number.isSafeInteger(days) || days < 1 || days > config.maxDays) {
    throw new Error(`Invalid --days for ${env}: must be between 1 and ${config.maxDays}.`);
  }
  return days;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = new Map();
  let dryRun = false;
  let createServiceUser = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--create-service-user') {
      createServiceUser = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const eqIndex = arg.indexOf('=');
    let key;
    let value;
    if (eqIndex !== -1) {
      key = arg.slice(0, eqIndex);
      value = arg.slice(eqIndex + 1);
    } else {
      key = arg;
      value = rest[++i];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`Missing value for ${key}`);
      }
    }
    if (flags.has(key)) throw new Error(`Duplicate flag: ${key}`);
    flags.set(key, value);
  }
  return { command, flags, dryRun, createServiceUser };
}

export function buildIssueSql({
  env,
  name,
  userId,
  createdBy,
  scopes,
  days,
  createServiceUser = false,
  serviceUserName,
  serviceUserEmail,
  tokenId = randomUUID(),
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  assertEnv(env);
  const safeName = assertLabel(name, '--name');
  assertId(userId, '--user-id');
  assertId(createdBy, '--created-by');
  assertId(tokenId, 'tokenId');
  const maxDays = MCP_ENV_LIMITS[env].maxDays;
  if (!Number.isSafeInteger(days) || days < 1 || days > maxDays) {
    throw new Error(`Invalid days for ${env}: must be between 1 and ${maxDays}.`);
  }
  if (!Array.isArray(scopes) || scopes.length === 0 || !scopes.every((s) => READ_SCOPE_SET.has(s))) {
    throw new Error('Invalid scopes: Phase 1 allows read-only scopes only.');
  }
  assertScopeIsolation(scopes);

  const { rawToken, tokenPrefix, tokenDigest } = generateToken(env);
  const expiresAt = nowSeconds + days * 24 * 60 * 60;
  const lines = [];

  if (createServiceUser) {
    const uName = assertLabel(serviceUserName ?? safeName, '--service-name');
    const rawEmail = serviceUserEmail ?? `${userId}@service.invalid`;
    if (typeof rawEmail !== 'string' || CONTROL_CHAR_RE.test(rawEmail)) {
      throw new Error('Invalid --service-email.');
    }
    const uEmail = rawEmail.trim().toLowerCase();
    if (uEmail.length > 254 || CONTROL_CHAR_RE.test(uEmail) || !EMAIL_PATTERN.test(uEmail)) {
      throw new Error('Invalid --service-email.');
    }
    lines.push(
      `INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account)`,
      `VALUES (${sqlString(userId)}, ${sqlString(uName)}, ${sqlString(uEmail)}, 'admin', 1, 1)`,
      `ON CONFLICT(id) DO NOTHING;`,
      '',
    );
  }

  const scopesJson = JSON.stringify(scopes);
  lines.push(
    `INSERT INTO mcp_tokens (id, name, env, token_prefix, token_digest, user_id, scopes_json, expires_at, created_by, created_at)`,
    `SELECT ${sqlString(tokenId)}, ${sqlString(safeName)}, ${sqlString(env)}, ${sqlString(tokenPrefix)}, ${sqlString(tokenDigest)}, ${sqlString(userId)}, ${sqlString(scopesJson)}, ${expiresAt}, ${sqlString(createdBy)}, ${nowSeconds}`,
    `WHERE EXISTS (`,
    `    SELECT 1 FROM users`,
    `    WHERE id = ${sqlString(userId)} AND role = 'admin' AND is_active = 1 AND is_service_account = 1`,
    `      AND NOT EXISTS (SELECT 1 FROM admin_credentials WHERE user_id = ${sqlString(userId)})`,
    `) AND EXISTS (`,
    `    SELECT 1 FROM users`,
    `    WHERE id = ${sqlString(createdBy)} AND role = 'admin' AND is_active = 1 AND is_service_account = 0`,
    `);`,
  );

  return {
    sql: lines.join('\n') + '\n',
    rawToken,
    tokenId,
    tokenPrefix,
    env,
    scopes,
    days,
    expiresAt,
  };
}

export function buildRevokeSql({ env, tokenId, revokedBy, nowSeconds = Math.floor(Date.now() / 1000) }) {
  assertEnv(env);
  assertId(tokenId, '--id');
  assertId(revokedBy, '--revoked-by');
  return [
    `UPDATE mcp_tokens`,
    `SET revoked_at = ${nowSeconds}, revoked_by = ${sqlString(revokedBy)}`,
    `WHERE id = ${sqlString(tokenId)} AND env = ${sqlString(env)} AND revoked_at IS NULL`,
    `  AND EXISTS (`,
    `      SELECT 1 FROM users`,
    `      WHERE id = ${sqlString(revokedBy)} AND role = 'admin' AND is_active = 1 AND is_service_account = 0`,
    `  );`,
    '',
  ].join('\n');
}

export function buildListSql({ env } = {}) {
  const where = env ? `\nWHERE env = ${sqlString(assertEnv(env))}` : '';
  return [
    `SELECT id, name, env, token_prefix, user_id, scopes_json, expires_at, revoked_at, last_used_at, created_at`,
    `FROM mcp_tokens${where}`,
    `ORDER BY created_at DESC, id DESC;`,
    '',
  ].join('\n');
}

async function writePrivateSql(prefix, filename, sql) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  const file = join(dir, filename);
  await writeFile(file, sql, { mode: 0o600, flag: 'wx' });
  return file;
}

function usage() {
  return [
    'Usage:',
    '  node scripts/mcp-token.mjs issue --env preview|production --name LABEL --user-id ID --created-by ADMIN_ID [--days N] [--scopes s1,s2] [--create-service-user [--service-name NAME] [--service-email EMAIL]] [--dry-run]',
  '    (scopes default to the 7 staff read scopes; pass --scopes crm.customer_appointments.self.read or --scopes crm.customer_links.verify explicitly for Javis customer lookup/linking)',
    '  node scripts/mcp-token.mjs revoke --env preview|production --id TOKEN_ID --revoked-by ADMIN_ID [--dry-run]',
    '  node scripts/mcp-token.mjs list [--env preview|production]',
  ].join('\n');
}

async function main() {
  const { command, flags, dryRun, createServiceUser } = parseArgs(process.argv.slice(2));
  if (command === 'issue') {
    const allowed = new Set([
      '--env', '--name', '--user-id', '--created-by', '--days', '--scopes', '--service-name', '--service-email',
    ]);
    for (const key of flags.keys()) {
      if (!allowed.has(key)) throw new Error(`Unknown flag for issue: ${key}`);
    }
    const env = assertEnv(flags.get('--env'));
    const days = parseDays(flags.get('--days'), env);
    const scopes = parseScopes(flags.get('--scopes'));
    const issued = buildIssueSql({
      env,
      name: flags.get('--name'),
      userId: flags.get('--user-id'),
      createdBy: flags.get('--created-by'),
      scopes,
      days,
      createServiceUser,
      serviceUserName: flags.get('--service-name'),
      serviceUserEmail: flags.get('--service-email'),
    });
    if (dryRun) {
      const redactedSql = issued.sql.replace(/'[a-f0-9]{64}'/, "'<sha256-digest-omitted-dry-run>'");
      process.stdout.write(JSON.stringify({
        dryRun: true,
        tokenId: issued.tokenId,
        tokenPrefix: issued.tokenPrefix,
        env: issued.env,
        scopes: issued.scopes,
        days: issued.days,
        expiresAt: issued.expiresAt,
      }, null, 2) + '\n');
      process.stdout.write(redactedSql);
      return;
    }
    const sqlFile = await writePrivateSql('neko-mcp-token-', 'issue-token.sql', issued.sql);
    process.stderr.write('Cảnh báo: token thô chỉ hiển thị một lần. Xóa tệp SQL quyền 0600 ngay sau khi nạp vào D1.\n');
    process.stdout.write(JSON.stringify({
      tokenId: issued.tokenId,
      tokenPrefix: issued.tokenPrefix,
      env: issued.env,
      scopes: issued.scopes,
      days: issued.days,
      expiresAt: issued.expiresAt,
      sqlFile,
      token: issued.rawToken,
    }, null, 2) + '\n');
    return;
  }

  if (command === 'revoke') {
    const allowed = new Set(['--env', '--id', '--revoked-by']);
    for (const key of flags.keys()) {
      if (!allowed.has(key)) throw new Error(`Unknown flag for revoke: ${key}`);
    }
    if (createServiceUser) throw new Error('Flag --create-service-user is only valid for issue.');
    const sql = buildRevokeSql({
      env: flags.get('--env'),
      tokenId: flags.get('--id'),
      revokedBy: flags.get('--revoked-by'),
    });
    if (dryRun) {
      process.stdout.write(sql);
      return;
    }
    const sqlFile = await writePrivateSql('neko-mcp-revoke-', 'revoke-token.sql', sql);
    process.stderr.write('Cảnh báo: xóa tệp SQL quyền 0600 ngay sau khi nạp vào D1.\n');
    process.stdout.write(JSON.stringify({ sqlFile }, null, 2) + '\n');
    return;
  }

  if (command === 'list') {
    for (const key of flags.keys()) {
      if (key !== '--env') throw new Error(`Unknown flag for list: ${key}`);
    }
    if (createServiceUser || dryRun) throw new Error('Unexpected flags for list.');
    const sql = buildListSql({ env: flags.get('--env') });
    process.stdout.write(sql);
    return;
  }

  throw new Error(usage());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
