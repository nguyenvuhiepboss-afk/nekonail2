import type { AdminDatabase, User } from './d1.ts';
import { ApiProblem, digest, invalid, jsonBody, readBody } from './http.ts';
import {
  DEFAULT_MIN_PASSWORD_LENGTH,
  hashPassword,
  usernamePattern,
  validPassword,
  verifyPassword,
} from './password.ts';

export const sessionCookie = '__Host-neko_admin';
const lifetime = 8 * 60 * 60;
const attemptWindow = 15 * 60;
const tokenPattern = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();

type SessionUser = Omit<User, 'isActive'> & { isActive: number; expiresAt: number };
export interface ActiveSession {
  user: User;
  expiresAt: number;
  refreshCookie: string | null;
}
interface Credential {
  userId: string;
  passwordHash: string;
}

function header(token: string, maxAge: number) {
  return `${sessionCookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function sessionCleared() {
  return header('', 0);
}

function sessionToken(request: Request) {
  const matches = (request.headers.get('Cookie') ?? '').split(';')
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(sessionCookie + '='));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(sessionCookie.length + 1);
  return tokenPattern.test(value) ? value : null;
}

async function sessionDigest(request: Request) {
  const token = sessionToken(request);
  return token ? digest(encoder.encode(token)) : null;
}

export async function readSession(request: Request, db: AdminDatabase, now: number): Promise<ActiveSession | null> {
  const tokenValue = sessionToken(request);
  if (!tokenValue) return null;
  const token = await digest(encoder.encode(tokenValue));
  const row = await db.prepare(`
    SELECT u.id, u.full_name AS fullName, u.email_normalized AS email, u.role, u.is_active AS isActive,
      s.expires_at AS expiresAt
    FROM admin_sessions s JOIN admin_credentials c ON c.user_id = s.user_id
    JOIN users u ON u.id = c.user_id
    WHERE s.token_digest = ? AND s.expires_at > ? AND u.is_service_account = 0
  `).bind(token, now).first<SessionUser>();
  if (!row) return null;
  const user: User = {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    role: row.role,
    isActive: row.isActive === 1,
  };
  const remaining = Math.min(lifetime, Math.floor(row.expiresAt - now));
  const refreshCookie = user.role === 'admin' && user.isActive && remaining > 0
    ? header(tokenValue, remaining)
    : null;
  return { user, expiresAt: row.expiresAt, refreshCookie };
}

export async function revokeSession(request: Request, db: AdminDatabase) {
  const token = await sessionDigest(request);
  if (token) await db.prepare('DELETE FROM admin_sessions WHERE token_digest = ?').bind(token).all();
}

async function credentials(request: Request, form: boolean, minPasswordLength = DEFAULT_MIN_PASSWORD_LENGTH) {
  const fields = ['username', 'password'];
  let body: Record<string, unknown>;
  if (form) {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
      invalid('body');
    }
    const raw = await readBody(request, 2048);
    const values = new URLSearchParams(new TextDecoder().decode(raw));
    if (values.size !== 2 || fields.some((field) => values.getAll(field).length !== 1)) invalid('body');
    body = Object.fromEntries(values);
  } else {
    body = await jsonBody(request, fields);
  }
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const validUsername = usernamePattern.test(username);
  const password = body.password;
  const passwordIsValid = validPassword(password, minPasswordLength);
  if (!validUsername || !passwordIsValid) {
    if (!form) invalid('credentials');
    const message = 'Dữ liệu không hợp lệ.';
    const invalidFields: Record<string, string> = {};
    if (!validUsername) invalidFields.username = message;
    if (!passwordIsValid) invalidFields.password = message;
    throw new ApiProblem(422, 'VALIDATION', message, { fields: invalidFields });
  }
  return { username, password };
}

// Check and consume both budgets in one D1 write. Concurrent requests cannot
// admit extra password checks, and rejected requests never extend a lockout.
async function consumeAttempt(db: AdminDatabase, account: string, ip: string, now: number, prefix = '') {
  const [userKey, ipKey] = await Promise.all([digest(encoder.encode(account)), digest(encoder.encode(ip))]);
  const { results } = await db.prepare(`
    WITH budget(bucket, maximum) AS (VALUES (?, 5), (?, 20))
    INSERT INTO admin_login_limits (bucket, attempts, expires_at)
    SELECT bucket, 1, ? FROM budget
    WHERE NOT EXISTS (
      SELECT 1 FROM budget JOIN admin_login_limits USING (bucket)
      WHERE expires_at > ? AND attempts >= maximum
    )
    ON CONFLICT(bucket) DO UPDATE SET
      attempts = CASE WHEN admin_login_limits.expires_at <= ? THEN 1 ELSE attempts + 1 END,
      expires_at = CASE WHEN admin_login_limits.expires_at <= ? THEN excluded.expires_at
                        ELSE admin_login_limits.expires_at END
    RETURNING bucket
  `).bind(prefix + 'user:' + userKey, prefix + 'ip:' + ipKey,
    now + attemptWindow, now, now, now).all<{ bucket: string }>();
  if (results.length === 0) {
    throw new ApiProblem(429, 'LOGIN_THROTTLED', 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.',
      undefined, { 'Retry-After': String(attemptWindow) });
  }
}

export async function login(
  request: Request,
  db: AdminDatabase,
  now: number,
  form: boolean,
  minPasswordLength = DEFAULT_MIN_PASSWORD_LENGTH,
) {
  const { username, password } = await credentials(request, form, minPasswordLength);
  await consumeAttempt(db, username, request.headers.get('CF-Connecting-IP') ?? 'unknown', now);
  const current = await db.prepare(`
    SELECT c.user_id AS userId, c.password_hash AS passwordHash
    FROM admin_credentials c JOIN users u ON u.id = c.user_id
    WHERE c.username = ? AND u.role = 'admin' AND u.is_active = 1 AND u.is_service_account = 0
  `).bind(username).first<Credential>();
  const denied = () => new ApiProblem(401, 'INVALID_CREDENTIALS', 'Tên đăng nhập hoặc mật khẩu không đúng.');
  await db.prepare(`
    DELETE FROM admin_login_limits WHERE bucket IN (
      SELECT bucket FROM admin_login_limits WHERE expires_at <= ? ORDER BY expires_at LIMIT 120
    )
  `).bind(now).all();
  if (!await verifyPassword(password, current?.passwordHash) || !current) throw denied();

  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const tokenHash = await digest(encoder.encode(token));
  const previous = await sessionDigest(request);
  const [created] = await db.batch<{ user_id: string }>([
    db.prepare(`
      INSERT INTO admin_sessions (token_digest, user_id, expires_at)
      SELECT ?, c.user_id, ? FROM admin_credentials c JOIN users u ON u.id = c.user_id
      WHERE c.user_id = ? AND c.username = ? AND c.password_hash = ?
        AND u.role = 'admin' AND u.is_active = 1 AND u.is_service_account = 0
      RETURNING user_id
    `).bind(tokenHash, now + lifetime, current.userId, username, current.passwordHash),
    db.prepare(`
      DELETE FROM admin_sessions WHERE token_digest = ?
        AND EXISTS (SELECT 1 FROM admin_sessions WHERE token_digest = ?)
    `).bind(previous, tokenHash),
    db.prepare(`
      DELETE FROM admin_sessions WHERE token_digest IN (
        SELECT token_digest FROM admin_sessions WHERE expires_at <= ? ORDER BY expires_at LIMIT 120
      )
    `).bind(now),
  ]);
  if (created.results.length !== 1) throw denied();
  return { cookie: header(token, lifetime), userId: current.userId };
}

export async function changePassword(
  request: Request,
  db: AdminDatabase,
  userId: string,
  now: number,
  minPasswordLength = DEFAULT_MIN_PASSWORD_LENGTH,
) {
  const { currentPassword, newPassword } = await jsonBody(request, ['currentPassword', 'newPassword']);
  if (!validPassword(currentPassword, minPasswordLength)) invalid('currentPassword');
  if (!validPassword(newPassword, minPasswordLength) || newPassword === currentPassword) invalid('newPassword');

  const expired = () => new ApiProblem(401, 'UNAUTHENTICATED', 'Cần đăng nhập.');
  const token = await sessionDigest(request);
  const credential = await db.prepare(`
    SELECT c.password_hash AS passwordHash FROM admin_credentials c
    JOIN admin_sessions s ON s.user_id = c.user_id
    JOIN users u ON u.id = c.user_id
    WHERE c.user_id = ? AND s.token_digest = ? AND s.expires_at > ?
      AND u.role IN ('admin', 'staff') AND u.is_active = 1 AND u.is_service_account = 0
  `).bind(userId, token, now).first<{ passwordHash: string }>();
  if (!credential) throw expired();

  await consumeAttempt(db, userId, request.headers.get('CF-Connecting-IP') ?? 'unknown', now, 'password:');
  if (!await verifyPassword(currentPassword, credential.passwordHash)) {
    throw new ApiProblem(422, 'INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không đúng.');
  }
  const newHash = await hashPassword(newPassword, minPasswordLength);
  // The migration trigger revokes every session in the same write as the password change.
  const updated = await db.prepare(`
    UPDATE admin_credentials
    SET password_hash = ?, password_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE user_id = ? AND password_hash = ? AND EXISTS (
      SELECT 1 FROM admin_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = admin_credentials.user_id AND s.token_digest = ? AND s.expires_at > ?
        AND u.role IN ('admin', 'staff') AND u.is_active = 1 AND u.is_service_account = 0
    )
    RETURNING user_id
  `).bind(newHash, userId, credential.passwordHash, token, now).first();
  if (!updated) throw expired();
}
