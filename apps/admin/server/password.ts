const iterations = 100_000;
const saltBytes = 16;
const keyBytes = 32;
// Cloudflare Workers Web Crypto caps PBKDF2 at 100,000 iterations; higher counts throw NotSupportedError.
const hashPattern = /^pbkdf2-sha256\$100000\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const dummySalt = '0'.repeat(saltBytes * 2);
const dummyDigest = '0'.repeat(keyBytes * 2);
const encoder = new TextEncoder();

export const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && !value.includes('\0')
    && [...value].length >= 15 && encoder.encode(value).length <= 256;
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

export async function hashPassword(password: string): Promise<string> {
  if (!validPassword(password)) throw new Error('Password must have at least 15 characters and at most 256 UTF-8 bytes');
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
