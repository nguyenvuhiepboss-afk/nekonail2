import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  MIN_PREVIEW_PASSWORD_LENGTH,
  hashPassword,
  parseMinPasswordLength,
  resolveMinPasswordLength,
  validPassword,
  verifyPassword,
} from './password.ts';

const validSample = 'mật-khẩu-quản-trị-an-toàn-2026';

test('hashPassword emits standard pbkdf2-sha256 format within Cloudflare 100k Web Crypto limit', async () => {
  const first = await hashPassword(validSample);
  const second = await hashPassword(validSample);
  assert.notEqual(first, second, 'each hash must use a fresh random salt');

  const parts = first.split('$');
  assert.equal(parts.length, 4);
  const [algo, iterText, salt, digest] = parts;
  assert.equal(algo, 'pbkdf2-sha256');
  assert.equal(iterText, '100000');
  assert.match(salt, /^[a-f0-9]{32}$/);
  assert.match(digest, /^[a-f0-9]{64}$/);

  const expected = pbkdf2Sync(validSample, Buffer.from(salt, 'hex'), 100_000, 32, 'sha256').toString('hex');
  assert.equal(digest, expected);
});

test('hashPassword and verifyPassword use Web Crypto deriveBits with at most 100000 iterations', async (t) => {
  const originalDeriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
  const calls = [];
  t.mock.method(crypto.subtle, 'deriveBits', async (algorithm, baseKey, length) => {
    calls.push({ name: algorithm.name, iterations: algorithm.iterations, hash: algorithm.hash, length });
    if (algorithm.name === 'PBKDF2' && algorithm.iterations > 100_000) {
      throw new DOMException('Pbkdf2 failed: iteration counts above 100000 are not supported', 'NotSupportedError');
    }
    return originalDeriveBits(algorithm, baseKey, length);
  });

  const stored = await hashPassword(validSample);
  assert.equal(await verifyPassword(validSample, stored), true);
  assert.equal(await verifyPassword(validSample + 'x', stored), false);
  assert.equal(await verifyPassword(validSample, undefined), false);

  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.equal(call.name, 'PBKDF2');
    assert.equal(call.hash, 'SHA-256');
    assert.equal(call.length, 256);
    assert.ok(call.iterations >= 1 && call.iterations <= 100_000);
  }
});

test('verifyPassword fails closed on legacy 600k, downgraded, DoS, or malformed hashes', async () => {
  const salt = randomBytes(16).toString('hex');
  const makeHash = (iter) =>
    ['pbkdf2-sha256', iter, salt, pbkdf2Sync(validSample, Buffer.from(salt, 'hex'), Math.min(iter, 600_000), 32, 'sha256').toString('hex')].join('$');
  const validStored = await hashPassword(validSample);
  const [, , storedSalt] = validStored.split('$');
  const flipped = validStored.slice(0, -1) + (validStored.endsWith('0') ? '1' : '0');

  for (const bad of [
    '',
    'test-only',
    makeHash(600_000),
    makeHash(1),
    makeHash(50_000),
    makeHash(99_999_999),
    validStored.toUpperCase(),
    validStored + '0',
    validStored.replace(`$${storedSalt}$`, `$${storedSalt.slice(2)}$`),
    flipped,
  ]) {
    assert.equal(await verifyPassword(validSample, bad), false, `expected false for ${bad}`);
  }
});

test('validPassword and hashPassword enforce length, byte, null, and well-formedness rules', async () => {
  assert.equal(validPassword('a'.repeat(15)), true);
  assert.equal(validPassword('é'.repeat(15)), true);
  assert.equal(validPassword('a'.repeat(256)), true);
  assert.equal(validPassword('😀'.repeat(15)), true);

  for (const bad of [
    'a'.repeat(14),
    'a'.repeat(257),
    'é'.repeat(129),
    'a'.repeat(14) + '\0',
    'a'.repeat(14) + '\uD800',
    null,
    undefined,
    123456789012345,
  ]) {
    assert.equal(validPassword(bad), false);
    if (typeof bad === 'string') {
      await assert.rejects(() => hashPassword(bad));
    }
  }
  await assert.rejects(() => hashPassword(null));
});

test('parseMinPasswordLength and resolveMinPasswordLength fail closed outside Preview', () => {
  assert.equal(DEFAULT_MIN_PASSWORD_LENGTH, 15);
  assert.equal(MIN_PREVIEW_PASSWORD_LENGTH, 9);
  assert.equal(MAX_PASSWORD_BYTES, 256);

  assert.equal(parseMinPasswordLength(9), 9);
  assert.equal(parseMinPasswordLength('9'), 9);
  assert.equal(parseMinPasswordLength(' 9 '), 9);
  assert.equal(parseMinPasswordLength('14'), 14);
  assert.equal(parseMinPasswordLength(15), 15);
  assert.equal(parseMinPasswordLength('256'), 256);

  for (const invalid of [8, '8', 0, -1, 257, '257', 9.5, '9.5', '9px', '', '   ', null, undefined, NaN, Infinity, {}]) {
    assert.equal(parseMinPasswordLength(invalid), null, `expected null for ${String(invalid)}`);
    assert.equal(resolveMinPasswordLength(invalid, 'preview'), 15, `expected default 15 in preview for ${String(invalid)}`);
    assert.equal(resolveMinPasswordLength(invalid, 'production'), 15, `expected default 15 in production for ${String(invalid)}`);
  }

  assert.equal(resolveMinPasswordLength('9', 'preview'), 9);
  assert.equal(resolveMinPasswordLength(9, 'preview'), 9);
  assert.equal(resolveMinPasswordLength('14', 'preview'), 14);
  for (const env of [undefined, '', 'production', 'PREVIEW', 'staging', 'local']) {
    assert.equal(resolveMinPasswordLength('9', env), 15, `must stay 15 when APP_ENV=${String(env)}`);
    assert.equal(resolveMinPasswordLength('14', env), 15, `must stay 15 when APP_ENV=${String(env)}`);
  }
  assert.equal(resolveMinPasswordLength('16', 'production'), 16);
  assert.equal(resolveMinPasswordLength('256', undefined), 256);
});

test('configurable minLength accepts 9 and rejects 8 while default and invalid minLength stay at 15', async () => {
  // Explicit Preview minimum = 9: boundary 8 rejected, 9 accepted (ASCII, accented, emoji code points).
  for (const bad of ['a'.repeat(8), 'é'.repeat(8), '😀'.repeat(8), 'a'.repeat(257), 'é'.repeat(129), 'a'.repeat(8) + '\0', 'a'.repeat(8) + '\uD800']) {
    assert.equal(validPassword(bad, 9), false);
    await assert.rejects(() => hashPassword(bad, 9));
  }
  for (const ok of ['a'.repeat(9), 'é'.repeat(9), '😀'.repeat(9), 'a'.repeat(14)]) {
    assert.equal(validPassword(ok, 9), true);
  }
  const sample9 = 'p'.repeat(9);
  const hash9 = await hashPassword(sample9, 9);
  assert.equal(await verifyPassword(sample9, hash9), true);
  assert.equal(await verifyPassword('p'.repeat(8), hash9), false);

  // Default (omitted minLength) still enforces 15.
  assert.equal(validPassword('a'.repeat(9)), false);
  assert.equal(validPassword('a'.repeat(14)), false);
  assert.equal(validPassword('a'.repeat(15)), true);
  await assert.rejects(() => hashPassword('a'.repeat(9)));
  await assert.rejects(() => hashPassword('a'.repeat(14)));

  // Invalid minLength values fail closed to 15.
  for (const badMin of [8, 0, -5, 257, 9.5, NaN]) {
    assert.equal(validPassword('a'.repeat(9), badMin), false, `expected minLength=${String(badMin)} to fall back to 15`);
    assert.equal(validPassword('a'.repeat(14), badMin), false, `expected minLength=${String(badMin)} to fall back to 15`);
    assert.equal(validPassword('a'.repeat(15), badMin), true, `expected minLength=${String(badMin)} to accept 15`);
    await assert.rejects(() => hashPassword('a'.repeat(14), badMin));
  }
});

test('admin-password CLI validates --min-length bounds and rejects invalid flags', () => {
  const scriptPath = fileURLToPath(new URL('../scripts/admin-password.mjs', import.meta.url));
  const run = (args) => spawnSync(process.execPath, ['--experimental-strip-types', scriptPath, ...args], {
    encoding: 'utf8',
    env: { ...process.env },
  });

  // Invalid --min-length values fail with argument error (not TTY error).
  for (const args of [
    ['init', 'hiep', 'hiep', '--min-length', '8'],
    ['init', 'hiep', 'hiep', '--min-length=8'],
    ['init', 'hiep', 'hiep', '--min-length', '257'],
    ['init', 'hiep', 'hiep', '--min-length', '9.5'],
    ['init', 'hiep', 'hiep', '--min-length', 'abc'],
    ['init', 'hiep', 'hiep', '--min-length'],
    ['init', 'hiep', 'hiep', '--min-length', '9', '--min-length=10'],
    ['init', 'hiep', 'hiep', '--unknown', '9'],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1, `expected failure for ${args.join(' ')}`);
    assert.doesNotMatch(result.stderr, /private interactive terminal/, `expected arg error for ${args.join(' ')}`);
  }

  // Valid --min-length=9 and --min-length 9 pass arg parsing and hit the non-TTY guard.
  for (const args of [
    ['init', 'hiep', 'hiep', '--min-length', '9'],
    ['init', 'hiep', 'hiep', '--min-length=9'],
    ['rotate', 'hiep', 'hiep', '--min-length', '15'],
    ['init', 'hiep', 'hiep'],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /private interactive terminal/, `expected TTY guard for ${args.join(' ')}`);
  }
});
