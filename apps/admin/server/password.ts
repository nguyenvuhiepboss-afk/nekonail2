import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const iterations = 600_000;
const hashPattern = /^pbkdf2-sha256\$600000\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const dummySalt = '0'.repeat(32);
const dummyDigest = '0'.repeat(64);
const encoder = new TextEncoder();

export const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && !value.includes('\0')
    && [...value].length >= 15 && encoder.encode(value).length <= 256;
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    pbkdf2(password, Buffer.from(salt, 'hex'), iterations, 32, 'sha256',
      (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  if (!validPassword(password)) throw new Error('Password must have at least 15 characters and at most 256 UTF-8 bytes');
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt);
  return ['pbkdf2-sha256', iterations, salt, key.toString('hex')].join('$');
}

export async function verifyPassword(password: string, stored?: string): Promise<boolean> {
  const parsed = stored ? hashPattern.exec(stored) : null;
  const [, salt, expected] = parsed ?? ['', dummySalt, dummyDigest];
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex')) && parsed !== null;
}
