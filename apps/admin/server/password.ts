const iterations = 100_000;
const saltBytes = 16;
const keyBytes = 32;
// Cloudflare Workers Web Crypto caps PBKDF2 at 100,000 iterations; higher counts throw NotSupportedError.
const hashPattern = /^pbkdf2-sha256\$100000\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const dummySalt = '0'.repeat(saltBytes * 2);
const dummyDigest = '0'.repeat(keyBytes * 2);
const encoder = new TextEncoder();

export const DEFAULT_MIN_PASSWORD_LENGTH = 15;
// TEMPORARY (Preview only): allow lowering min password length down to 9 when APP_ENV === 'preview'.
// Must restore PASSWORD_MIN_LENGTH to 15 (or unset) and remove any Preview override before Production.
export const MIN_PREVIEW_PASSWORD_LENGTH = 9;
export const MAX_PASSWORD_BYTES = 256;

export const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function parseMinPasswordLength(raw: unknown): number | null {
  let parsed: number;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    parsed = Number(trimmed);
  } else if (typeof raw === 'number') {
    parsed = raw;
  } else {
    return null;
  }
  if (!Number.isSafeInteger(parsed) || parsed < MIN_PREVIEW_PASSWORD_LENGTH || parsed > MAX_PASSWORD_BYTES) {
    return null;
  }
  return parsed;
}

export function resolveMinPasswordLength(raw: unknown, appEnv?: string): number {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return DEFAULT_MIN_PASSWORD_LENGTH;
  }
  const parsed = parseMinPasswordLength(raw);
  if (parsed === null) return DEFAULT_MIN_PASSWORD_LENGTH;
  // Fail closed: never allow lowering below 15 outside Preview.
  if (parsed < DEFAULT_MIN_PASSWORD_LENGTH && appEnv !== 'preview') {
    return DEFAULT_MIN_PASSWORD_LENGTH;
  }
  return parsed;
}

function effectiveMinPasswordLength(minLength: unknown): number {
  const parsed = parseMinPasswordLength(minLength);
  return parsed ?? DEFAULT_MIN_PASSWORD_LENGTH;
}

export function validPassword(value: unknown, minLength: number = DEFAULT_MIN_PASSWORD_LENGTH): value is string {
  const min = effectiveMinPasswordLength(minLength);
  return typeof value === 'string' && value.isWellFormed() && !value.includes('\0')
    && [...value].length >= min && encoder.encode(value).length <= MAX_PASSWORD_BYTES;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derive(password: string, saltHex: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(saltHex), iterations, hash: 'SHA-256' },
    key,
    keyBytes * 8,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, minLength: number = DEFAULT_MIN_PASSWORD_LENGTH): Promise<string> {
  const min = effectiveMinPasswordLength(minLength);
  if (!validPassword(password, min)) {
    throw new Error(`Password must have at least ${min} characters and at most ${MAX_PASSWORD_BYTES} UTF-8 bytes`);
  }
  const salt = toHex(crypto.getRandomValues(new Uint8Array(saltBytes)));
  const key = await derive(password, salt);
  return ['pbkdf2-sha256', iterations, salt, toHex(key)].join('$');
}

export async function verifyPassword(password: string, stored?: string): Promise<boolean> {
  const parsed = typeof stored === 'string' ? hashPattern.exec(stored) : null;
  const [, salt, expected] = parsed ?? ['', dummySalt, dummyDigest];
  const actual = await derive(password, salt);
  return constantTimeEqual(actual, fromHex(expected)) && parsed !== null;
}
