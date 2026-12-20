import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import test from 'node:test';
import { hashPassword, validPassword, verifyPassword } from './password.ts';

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
