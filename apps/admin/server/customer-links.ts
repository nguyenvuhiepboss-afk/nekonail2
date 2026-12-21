import type { AdminDatabase } from './d1.ts';
import { ApiProblem, digest, idPattern, invalid, jsonBody, missing } from './http.ts';
import { businessClock } from './phase2.ts';

export const CUSTOMER_SELF_SCOPE = 'crm.customer_appointments.self.read' as const;
export const CUSTOMER_LINK_VERIFY_SCOPE = 'crm.customer_links.verify' as const;

export const ASSERTION_HEADER = 'X-Neko-Customer-Assertion';
export const ASSERTION_PURPOSE_SELF_READ = 'customer_appointments.self.read' as const;
export const ASSERTION_PURPOSE_LINK_VERIFY = 'customer_links.verify' as const;
export const ASSERTION_MAX_TTL_SECONDS = 120;
export const ASSERTION_MAX_SKEW_SECONDS = 30;
export const ASSERTION_MIN_SECRET_BYTES = 32;
const ASSERTION_MAX_HEADER_LENGTH = 2048;

export const CHALLENGE_TTL_SECONDS = 600;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const CHALLENGE_ISSUE_LIMIT = 3;
export const CHALLENGE_VERIFY_LIMIT = 10;
export const CHALLENGE_RATE_WINDOW_SECONDS = 15 * 60;
export const LINK_TTL_SECONDS = 90 * 24 * 60 * 60;
export const SELF_LOOKUP_LIMIT_PER_MIN = 10;
export const SELF_LOOKUP_MAX_ITEMS = 20;

export const SELF_LOOKUP_DENIED_MESSAGE =
  'Không thể tra cứu lịch hẹn. Vui lòng xác minh danh tính hoặc liên hệ nhân viên.';
export const LINK_VERIFY_FAILED_MESSAGE = 'Không thể xác minh liên kết khách hàng.';

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const JTI_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const OTP_PATTERN = /^[0-9]{6}$/;
const ASSERTION_FORMAT_RE = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;
const ALLOWED_ASSERTION_KEYS = new Set([
  'v',
  'purpose',
  'env',
  'serviceUserId',
  'channel',
  'pageId',
  'senderId',
  'chatType',
  'iat',
  'exp',
  'jti',
]);
const ALLOWED_REVOKE_REASONS = new Set(['manual', 'owner_changed', 'customer_merged']);
const encoder = new TextEncoder();
const fatalDecoder = new TextDecoder('utf-8', { fatal: true });

export type AssertionPurpose =
  | typeof ASSERTION_PURPOSE_SELF_READ
  | typeof ASSERTION_PURPOSE_LINK_VERIFY;

export interface CustomerAssertionPayload {
  v: 1;
  purpose: AssertionPurpose;
  env: 'preview' | 'production';
  serviceUserId: string;
  channel: 'messenger';
  pageId: string;
  senderId: string;
  chatType: 'dm';
  iat: number;
  exp: number;
  jti: string;
}

export interface CustomerLinkConfig {
  assertionSecret?: string;
  allowedMessengerPageIds?: string;
  pilotMessengerAccounts?: string;
}

export interface CustomerSelfAppointment {
  appointmentDate: string;
  appointmentTime: string;
  status: 'active' | 'cancelled';
}

export interface VerifiedAssertionContext {
  channel: 'messenger';
  pageId: string;
  senderId: string;
  jti: string;
  exp: number;
}

export type SelfLookupOutcome =
  | { ok: true; timezone: 'Asia/Ho_Chi_Minh'; appointments: CustomerSelfAppointment[] }
  | { ok: false; status: 200 | 429 | 503; code: 'ACCESS_DENIED' | 'RATE_LIMITED' | 'UNAVAILABLE'; message: string; reasonCode: string; retryAfter?: number };

export type LinkConfirmOutcome =
  | { ok: true; verified: true; expiresAt: number }
  | { ok: false; status: 403 | 429 | 503; code: 'VERIFICATION_FAILED' | 'RATE_LIMITED' | 'UNAVAILABLE'; message: string; reasonCode: string; retryAfter?: number };

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(raw: string): Uint8Array<ArrayBuffer> | null {
  if (!raw || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  if (raw.length % 4 === 1) return null;
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return bytesToBase64Url(out) === raw ? out : null;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toUtf8Bytes(input: string): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(input);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return copy;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseAllowedPageIds(raw?: string): Set<string> {
  const pages = new Set<string>();
  if (!raw) return pages;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed && idPattern.test(trimmed)) {
      pages.add(trimmed);
    }
  }
  return pages;
}

function hasValidAssertionConfig(config: CustomerLinkConfig, env: CustomerAssertionPayload['env']): {
  ok: true;
  secret: string;
  allowedPageIds: Set<string>;
  pilotAccounts?: ReadonlySet<string>;
} | {
  ok: false;
} {
  const secret = config.assertionSecret;
  if (typeof secret !== 'string' || CONTROL_CHAR_RE.test(secret)) return { ok: false };
  if (encoder.encode(secret).byteLength < ASSERTION_MIN_SECRET_BYTES) return { ok: false };
  const allowedPageIds = parseAllowedPageIds(config.allowedMessengerPageIds);
  if (allowedPageIds.size === 0) return { ok: false };
  if (env === 'production') {
    const accounts = (config.pilotMessengerAccounts ?? '').split(',').map((account) => account.trim());
    if (!accounts.every((account) => /^[0-9]{1,128}:[0-9]{1,128}$/.test(account)
      && allowedPageIds.has(account.split(':', 1)[0]))) return { ok: false };
    return { ok: true, secret, allowedPageIds, pilotAccounts: new Set(accounts) };
  }
  return { ok: true, secret, allowedPageIds };
}

async function importHmacKey(secret: string, usage: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toUtf8Bytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usage,
  );
}

export async function signCustomerAssertion(
  payload: CustomerAssertionPayload,
  secret: string,
): Promise<string> {
  const bodyB64 = bytesToBase64Url(toUtf8Bytes(JSON.stringify(payload)));
  const signingInput = `v1.${bodyB64}`;
  const key = await importHmacKey(secret, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, toUtf8Bytes(signingInput)));
  return `${signingInput}.${bytesToBase64Url(sig)}`;
}

export async function verifyCustomerAssertion(
  headerValue: string | null,
  secret: string,
  expected: {
    purpose: AssertionPurpose;
    env: 'preview' | 'production';
    serviceUserId: string;
    allowedPageIds: ReadonlySet<string>;
    pilotAccounts?: ReadonlySet<string>;
    nowSeconds: number;
  },
): Promise<{ ok: true; assertion: VerifiedAssertionContext } | { ok: false; reasonCode: string }> {
  if (!headerValue || headerValue.length > ASSERTION_MAX_HEADER_LENGTH || CONTROL_CHAR_RE.test(headerValue)) {
    return { ok: false, reasonCode: 'assertion_missing_or_malformed' };
  }
  const match = headerValue.match(ASSERTION_FORMAT_RE);
  if (!match) return { ok: false, reasonCode: 'assertion_bad_format' };

  const [, bodyB64, sigB64] = match;
  const bodyBytes = base64UrlToBytes(bodyB64);
  const sigBytes = base64UrlToBytes(sigB64);
  if (!bodyBytes || !sigBytes || sigBytes.byteLength !== 32) {
    return { ok: false, reasonCode: 'assertion_bad_encoding' };
  }

  const key = await importHmacKey(secret, ['verify']);
  const sigValid = await crypto.subtle.verify('HMAC', key, sigBytes, toUtf8Bytes(`v1.${bodyB64}`));
  if (!sigValid) return { ok: false, reasonCode: 'assertion_bad_signature' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(fatalDecoder.decode(bodyBytes));
  } catch {
    return { ok: false, reasonCode: 'assertion_bad_json' };
  }
  if (!isPlainObject(parsed)) return { ok: false, reasonCode: 'assertion_bad_payload' };

  const keys = Object.getOwnPropertyNames(parsed);
  if (keys.length !== ALLOWED_ASSERTION_KEYS.size || !keys.every((k) => ALLOWED_ASSERTION_KEYS.has(k))) {
    return { ok: false, reasonCode: 'assertion_unexpected_claims' };
  }

  if (parsed.v !== 1) return { ok: false, reasonCode: 'assertion_bad_version' };
  if (parsed.purpose !== expected.purpose) return { ok: false, reasonCode: 'assertion_wrong_purpose' };
  if (parsed.env !== expected.env) return { ok: false, reasonCode: 'assertion_wrong_env' };
  if (typeof parsed.serviceUserId !== 'string' || !constantTimeEqual(parsed.serviceUserId, expected.serviceUserId)) {
    return { ok: false, reasonCode: 'assertion_wrong_service' };
  }
  if (parsed.channel !== 'messenger') return { ok: false, reasonCode: 'assertion_wrong_channel' };
  if (parsed.chatType !== 'dm') return { ok: false, reasonCode: 'assertion_non_dm' };

  if (typeof parsed.pageId !== 'string' || !idPattern.test(parsed.pageId) || !expected.allowedPageIds.has(parsed.pageId)) {
    return { ok: false, reasonCode: 'assertion_page_not_allowed' };
  }
  if (typeof parsed.senderId !== 'string' || !idPattern.test(parsed.senderId)) {
    return { ok: false, reasonCode: 'assertion_bad_sender' };
  }
  if (expected.pilotAccounts && !expected.pilotAccounts.has(`${parsed.pageId}:${parsed.senderId}`)) {
    return { ok: false, reasonCode: 'assertion_sender_not_in_pilot' };
  }
  if (typeof parsed.jti !== 'string' || !JTI_PATTERN.test(parsed.jti)) {
    return { ok: false, reasonCode: 'assertion_bad_jti' };
  }

  const { iat, exp } = parsed;
  if (typeof iat !== 'number' || typeof exp !== 'number' || !Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) {
    return { ok: false, reasonCode: 'assertion_bad_timestamps' };
  }
  if (exp <= iat || exp - iat > ASSERTION_MAX_TTL_SECONDS) {
    return { ok: false, reasonCode: 'assertion_ttl_exceeded' };
  }
  if (iat > expected.nowSeconds + ASSERTION_MAX_SKEW_SECONDS) {
    return { ok: false, reasonCode: 'assertion_not_yet_valid' };
  }
  if (exp <= expected.nowSeconds) {
    return { ok: false, reasonCode: 'assertion_expired' };
  }

  return {
    ok: true,
    assertion: {
      channel: 'messenger',
      pageId: parsed.pageId,
      senderId: parsed.senderId,
      jti: parsed.jti,
      exp,
    },
  };
}

async function consumeAssertionNonce(
  db: AdminDatabase,
  serviceUserId: string,
  jti: string,
  expiresAt: number,
  nowSeconds: number,
): Promise<boolean> {
  const jtiDigest = await digest(toUtf8Bytes(`${serviceUserId}:${jti}`));
  const inserted = await db.prepare(`
    INSERT INTO mcp_assertion_nonces (jti_digest, service_user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(jti_digest) DO NOTHING
    RETURNING jti_digest AS jtiDigest
  `).bind(jtiDigest, serviceUserId, expiresAt, nowSeconds).first<{ jtiDigest: string }>();
  await db.prepare(`
    DELETE FROM mcp_assertion_nonces WHERE jti_digest IN (
      SELECT jti_digest FROM mcp_assertion_nonces WHERE expires_at <= ? ORDER BY expires_at LIMIT 120
    )
  `).bind(nowSeconds).all();
  return inserted !== null;
}

async function consumeHashedWindowLimit(
  db: AdminDatabase,
  prefix: string,
  rawKey: string,
  windowSeconds: number,
  maxRequests: number,
  nowSeconds: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const keyHash = (await digest(toUtf8Bytes(rawKey))).slice(0, 32);
  const bucket = `${prefix}:${keyHash}`;
  const windowId = Math.floor(nowSeconds / windowSeconds);
  const expiresAt = (windowId + 2) * windowSeconds;
  const row = await db.prepare(`
    INSERT INTO mcp_rate_windows (bucket, minute, requests, expires_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET
      minute = max(excluded.minute, minute),
      requests = CASE WHEN excluded.minute > minute THEN 1 ELSE requests + 1 END,
      expires_at = CASE WHEN excluded.minute > minute THEN excluded.expires_at ELSE expires_at END
    WHERE excluded.minute > minute OR requests < ?
    RETURNING requests
  `).bind(bucket, windowId, expiresAt, maxRequests).first<{ requests: number }>();
  await db.prepare(`
    DELETE FROM mcp_rate_windows WHERE bucket IN (
      SELECT bucket FROM mcp_rate_windows WHERE expires_at <= ? ORDER BY expires_at LIMIT 120
    )
  `).bind(nowSeconds).all();
  if (!row) {
    const retryAfter = Math.max(1, windowSeconds - (nowSeconds % windowSeconds));
    return { allowed: false, retryAfter };
  }
  return { allowed: true, retryAfter: 0 };
}

function randomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateOtpCode(): string {
  // Unbiased 6-digit decimal OTP via rejection sampling on uint32.
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return String(buf[0] % 1_000_000).padStart(6, '0');
    }
  }
}

export async function hashOtpCode(salt: string, code: string): Promise<string> {
  return digest(toUtf8Bytes(`${salt}:${code}`));
}

export async function lookupVerifiedCustomerAppointments(
  db: AdminDatabase,
  auth: { tokenId: string; tokenPrefix: string; userId: string },
  appEnv: 'preview' | 'production',
  assertionHeader: string | null,
  config: CustomerLinkConfig,
  requestId: string,
  nowSeconds: number,
): Promise<SelfLookupOutcome> {
  const cfg = hasValidAssertionConfig(config, appEnv);
  if (!cfg.ok) {
    return {
      ok: false,
      status: 503,
      code: 'UNAVAILABLE',
      message: 'Dịch vụ tạm thời không khả dụng.',
      reasonCode: 'missing_assertion_config',
    };
  }

  const verified = await verifyCustomerAssertion(assertionHeader, cfg.secret, {
    purpose: ASSERTION_PURPOSE_SELF_READ,
    env: appEnv,
    serviceUserId: auth.userId,
    allowedPageIds: cfg.allowedPageIds,
    pilotAccounts: cfg.pilotAccounts,
    nowSeconds,
  });
  if (!verified.ok) {
    return {
      ok: false,
      status: 200,
      code: 'ACCESS_DENIED',
      message: SELF_LOOKUP_DENIED_MESSAGE,
      reasonCode: verified.reasonCode,
    };
  }

  const { channel, pageId, senderId, jti, exp } = verified.assertion;
  const nonceAccepted = await consumeAssertionNonce(db, auth.userId, jti, exp, nowSeconds);
  if (!nonceAccepted) {
    return {
      ok: false,
      status: 200,
      code: 'ACCESS_DENIED',
      message: SELF_LOOKUP_DENIED_MESSAGE,
      reasonCode: 'assertion_replayed',
    };
  }

  const senderLimit = await consumeHashedWindowLimit(
    db,
    'self_lookup',
    `${channel}:${pageId}:${senderId}`,
    60,
    SELF_LOOKUP_LIMIT_PER_MIN,
    nowSeconds,
  );
  if (!senderLimit.allowed) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Có quá nhiều yêu cầu tra lịch.',
      reasonCode: 'rate_limit_sender',
      retryAfter: senderLimit.retryAfter,
    };
  }

  const link = await db.prepare(`
    SELECT l.id AS linkId, l.customer_id AS customerId
    FROM customer_identity_links l
    JOIN customers c ON c.id = l.customer_id
    WHERE l.channel = ? AND l.page_id = ? AND l.sender_id = ?
      AND l.revoked_at IS NULL AND l.expires_at > ?
  `).bind(channel, pageId, senderId, nowSeconds).first<{ linkId: string; customerId: string }>();

  if (!link) {
    return {
      ok: false,
      status: 200,
      code: 'ACCESS_DENIED',
      message: SELF_LOOKUP_DENIED_MESSAGE,
      reasonCode: 'customer_unverified_or_expired',
    };
  }

  const todayVn = businessClock(new Date(nowSeconds * 1000)).day;
  const { results } = await db.prepare(`
    SELECT a.appointment_date AS appointmentDate,
           a.appointment_time AS appointmentTime,
           a.status AS status
    FROM appointments a
    WHERE a.customer_id = ? AND a.profile_matches_booking = 1 AND a.status = 'active' AND a.appointment_date >= ?
    ORDER BY a.appointment_date ASC, a.appointment_time ASC, a.id ASC
    LIMIT ?
  `).bind(link.customerId, todayVn, SELF_LOOKUP_MAX_ITEMS).all<CustomerSelfAppointment>();

  // Explicit 3-field projection (defense-in-depth).
  const appointments: CustomerSelfAppointment[] = results.map((row) => ({
    appointmentDate: row.appointmentDate,
    appointmentTime: row.appointmentTime,
    status: row.status,
  }));

  const changeSummary = JSON.stringify({
    channel: 'mcp',
    mcpTokenId: auth.tokenId,
    mcpTokenPrefix: auth.tokenPrefix,
    tool: 'crm_get_my_appointments',
    itemCount: appointments.length,
  });
  try {
    await db.prepare(`
      INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
      VALUES (?, ?, 'mcp.self_read', 'customer_identity_link', ?, ?, ?)
    `).bind(crypto.randomUUID(), auth.userId, link.linkId, requestId, changeSummary).all();
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'UNAVAILABLE',
      message: 'Dịch vụ tạm thời không khả dụng.',
      reasonCode: 'audit_write_failed',
    };
  }

  return {
    ok: true,
    timezone: 'Asia/Ho_Chi_Minh',
    appointments,
  };
}

export async function confirmCustomerLinkOtp(
  db: AdminDatabase,
  auth: { tokenId: string; tokenPrefix: string; userId: string },
  appEnv: 'preview' | 'production',
  assertionHeader: string | null,
  rawCode: unknown,
  config: CustomerLinkConfig,
  requestId: string,
  nowSeconds: number,
): Promise<LinkConfirmOutcome> {
  const cfg = hasValidAssertionConfig(config, appEnv);
  if (!cfg.ok) {
    return {
      ok: false,
      status: 503,
      code: 'UNAVAILABLE',
      message: 'Dịch vụ tạm thời không khả dụng.',
      reasonCode: 'missing_assertion_config',
    };
  }

  const verified = await verifyCustomerAssertion(assertionHeader, cfg.secret, {
    purpose: ASSERTION_PURPOSE_LINK_VERIFY,
    env: appEnv,
    serviceUserId: auth.userId,
    allowedPageIds: cfg.allowedPageIds,
    pilotAccounts: cfg.pilotAccounts,
    nowSeconds,
  });
  if (!verified.ok) {
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: verified.reasonCode,
    };
  }

  const { channel, pageId, senderId, jti, exp } = verified.assertion;
  const nonceAccepted = await consumeAssertionNonce(db, auth.userId, jti, exp, nowSeconds);
  if (!nonceAccepted) {
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: 'assertion_replayed',
    };
  }

  const verifyLimit = await consumeHashedWindowLimit(
    db,
    'link_verify',
    `${channel}:${pageId}:${senderId}`,
    CHALLENGE_RATE_WINDOW_SECONDS,
    CHALLENGE_VERIFY_LIMIT,
    nowSeconds,
  );
  if (!verifyLimit.allowed) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Có quá nhiều lần thử xác minh.',
      reasonCode: 'rate_limit_link_verify',
      retryAfter: verifyLimit.retryAfter,
    };
  }

  if (typeof rawCode !== 'string' || !OTP_PATTERN.test(rawCode)) {
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: 'invalid_otp_format',
    };
  }

  const challenge = await db.prepare(`
    SELECT id, customer_id AS customerId, code_salt AS codeSalt, code_digest AS codeDigest,
           attempts, max_attempts AS maxAttempts, created_by AS createdBy
    FROM customer_link_challenges
    WHERE channel = ? AND page_id = ? AND sender_id = ?
      AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?
      AND attempts < max_attempts
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).bind(channel, pageId, senderId, nowSeconds).first<{
    id: string;
    customerId: string;
    codeSalt: string;
    codeDigest: string;
    attempts: number;
    maxAttempts: number;
    createdBy: string;
  }>();

  if (!challenge) {
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: 'no_active_challenge',
    };
  }

  const candidateDigest = await hashOtpCode(challenge.codeSalt, rawCode);
  if (!constantTimeEqual(candidateDigest, challenge.codeDigest)) {
    const failedSummary = JSON.stringify({
      channel: 'mcp',
      mcpTokenId: auth.tokenId,
      mcpTokenPrefix: auth.tokenPrefix,
    });
    await db.batch([
      db.prepare(`
        UPDATE customer_link_challenges
        SET attempts = attempts + 1,
            revoked_at = CASE WHEN attempts + 1 >= max_attempts THEN ? ELSE revoked_at END
        WHERE id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND attempts < max_attempts
      `).bind(nowSeconds, challenge.id, nowSeconds),
      db.prepare(`
        INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
        VALUES (?, ?, 'customer_link.verify_failed', 'customer_link_challenge', ?, ?, ?)
      `).bind(crypto.randomUUID(), auth.userId, challenge.id, requestId, failedSummary),
    ]);
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: 'otp_mismatch',
    };
  }

  const linkId = crypto.randomUUID();
  const expiresAt = nowSeconds + LINK_TTL_SECONDS;
  const verifiedSummary = JSON.stringify({
    channel: 'mcp',
    mcpTokenId: auth.tokenId,
    mcpTokenPrefix: auth.tokenPrefix,
    method: 'staff_call_otp',
  });

  const batchResults = await db.batch<{ id: string; expiresAt: number }>([
    db.prepare(`
      UPDATE customer_link_challenges
      SET consumed_at = ?, consumed_request_id = ?
      WHERE id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?
        AND attempts < max_attempts AND code_digest = ?
    `).bind(nowSeconds, requestId, challenge.id, nowSeconds, candidateDigest),
    db.prepare(`
      UPDATE customer_identity_links
      SET revoked_at = ?, revoke_reason = 'expired_rotated'
      WHERE channel = ? AND page_id = ? AND sender_id = ? AND revoked_at IS NULL
        AND EXISTS (
          SELECT 1 FROM customer_link_challenges WHERE id = ? AND consumed_request_id = ?
        )
    `).bind(nowSeconds, channel, pageId, senderId, challenge.id, requestId),
    db.prepare(`
      INSERT INTO customer_identity_links (
        id, customer_id, channel, page_id, sender_id, method, verified_by, verified_at, expires_at, created_at
      )
      SELECT ?, ?, ?, ?, ?, 'staff_call_otp', ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM customer_link_challenges WHERE id = ? AND consumed_request_id = ?
      )
    `).bind(
      linkId,
      challenge.customerId,
      channel,
      pageId,
      senderId,
      challenge.createdBy,
      nowSeconds,
      expiresAt,
      nowSeconds,
      challenge.id,
      requestId,
    ),
    db.prepare(`
      INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
      SELECT ?, ?, 'customer_link.verified', 'customer_identity_link', ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM customer_link_challenges WHERE id = ? AND consumed_request_id = ?
      )
    `).bind(crypto.randomUUID(), auth.userId, linkId, requestId, verifiedSummary, challenge.id, requestId),
    db.prepare(`
      SELECT id, expires_at AS expiresAt FROM customer_identity_links WHERE id = ?
    `).bind(linkId),
  ]);

  const created = batchResults.at(-1)?.results[0];
  if (!created) {
    return {
      ok: false,
      status: 403,
      code: 'VERIFICATION_FAILED',
      message: LINK_VERIFY_FAILED_MESSAGE,
      reasonCode: 'challenge_consume_conflict',
    };
  }

  return { ok: true, verified: true, expiresAt: created.expiresAt };
}

export async function handleCustomerLinkAdminRoute(
  request: Request,
  path: string,
  db: AdminDatabase,
  actorId: string,
  requestId: string,
  config: CustomerLinkConfig,
  now: Date,
): Promise<Response | null> {
  const nowSeconds = Math.floor(now.getTime() / 1000);

  if (path === '/api/customer-links/challenges') {
    if (request.method !== 'POST') {
      throw new ApiProblem(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', undefined, { Allow: 'POST' });
    }
    const body = await jsonBody(request, ['customerId', 'channel', 'pageId', 'senderId']);
    const customerId = body.customerId;
    const channel = body.channel;
    const pageId = body.pageId;
    const senderId = body.senderId;
    if (typeof customerId !== 'string' || !idPattern.test(customerId)) invalid('customerId');
    if (channel !== 'messenger') invalid('channel');
    if (typeof pageId !== 'string' || !idPattern.test(pageId)) invalid('pageId');
    if (typeof senderId !== 'string' || !idPattern.test(senderId)) invalid('senderId');

    const allowedPages = parseAllowedPageIds(config.allowedMessengerPageIds);
    if (allowedPages.size === 0) {
      throw new ApiProblem(503, 'UNAVAILABLE', 'Cấu hình danh sách Trang Messenger chưa sẵn sàng.');
    }
    if (!allowedPages.has(pageId)) {
      invalid('pageId');
    }

    const customer = await db.prepare('SELECT id FROM customers WHERE id = ?').bind(customerId).first<{ id: string }>();
    if (!customer) missing();

    const issueLimit = await consumeHashedWindowLimit(
      db,
      'link_issue',
      `${customerId}:${channel}:${pageId}:${senderId}`,
      CHALLENGE_RATE_WINDOW_SECONDS,
      CHALLENGE_ISSUE_LIMIT,
      nowSeconds,
    );
    if (!issueLimit.allowed) {
      throw new ApiProblem(429, 'RATE_LIMITED', 'Đã tạo quá nhiều mã xác minh. Vui lòng thử lại sau.', undefined, {
        'Retry-After': String(issueLimit.retryAfter),
      });
    }

    const challengeId = crypto.randomUUID();
    const code = generateOtpCode();
    const codeSalt = randomHex(16);
    const codeDigest = await hashOtpCode(codeSalt, code);
    const expiresAt = nowSeconds + CHALLENGE_TTL_SECONDS;
    const auditSummary = JSON.stringify({ method: 'staff_call_otp', channel: 'messenger' });

    await db.batch([
      db.prepare(`
        UPDATE customer_link_challenges
        SET revoked_at = ?
        WHERE channel = ? AND page_id = ? AND sender_id = ?
          AND consumed_at IS NULL AND revoked_at IS NULL
      `).bind(nowSeconds, channel, pageId, senderId),
      db.prepare(`
        INSERT INTO customer_link_challenges (
          id, customer_id, channel, page_id, sender_id, code_salt, code_digest,
          attempts, max_attempts, expires_at, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      `).bind(
        challengeId,
        customerId,
        channel,
        pageId,
        senderId,
        codeSalt,
        codeDigest,
        CHALLENGE_MAX_ATTEMPTS,
        expiresAt,
        actorId,
        nowSeconds,
      ),
      db.prepare(`
        INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
        VALUES (?, ?, 'customer_link.challenge.create', 'customer_link_challenge', ?, ?, ?)
      `).bind(crypto.randomUUID(), actorId, challengeId, requestId, auditSummary),
    ]);

    return Response.json(
      { data: { challengeId, expiresAt, maxAttempts: CHALLENGE_MAX_ATTEMPTS, code } },
      { status: 201 },
    );
  }

  const revokeMatch = path.match(/^\/api\/customer-links\/([^/]+)\/revoke$/);
  if (revokeMatch) {
    if (request.method !== 'POST') {
      throw new ApiProblem(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', undefined, { Allow: 'POST' });
    }
    const linkId = revokeMatch[1];
    if (!idPattern.test(linkId)) missing();
    const body = await jsonBody(request, ['reason']);
    const reason = body.reason === undefined ? 'manual' : body.reason;
    if (typeof reason !== 'string' || !ALLOWED_REVOKE_REASONS.has(reason)) invalid('reason');

    const existing = await db.prepare(
      'SELECT id, revoked_at AS revokedAt FROM customer_identity_links WHERE id = ?',
    ).bind(linkId).first<{ id: string; revokedAt: number | null }>();
    if (!existing) missing();

    if (existing.revokedAt === null) {
      await db.batch([
        db.prepare(`
          UPDATE customer_identity_links
          SET revoked_at = ?, revoked_by = ?, revoke_reason = ?
          WHERE id = ? AND revoked_at IS NULL
        `).bind(nowSeconds, actorId, reason, linkId),
        db.prepare(`
          INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id, change_summary)
          VALUES (?, ?, 'customer_link.revoke', 'customer_identity_link', ?, ?, ?)
        `).bind(crypto.randomUUID(), actorId, linkId, requestId, JSON.stringify({ reason })),
      ]);
    }

    return Response.json({ data: { id: linkId, revoked: true, reason } });
  }

  return null;
}
