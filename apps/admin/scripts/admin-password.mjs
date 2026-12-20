import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import {
  DEFAULT_MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  MIN_PREVIEW_PASSWORD_LENGTH,
  hashPassword,
  parseMinPasswordLength,
  usernamePattern,
  validPassword,
} from '../server/password.ts';

function parseArgs(argv) {
  const usage = 'Usage: node --experimental-strip-types scripts/admin-password.mjs init|rotate USER_ID USERNAME [--min-length 9..256]';
  const positional = [];
  let minLengthRaw;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--min-length') {
      if (minLengthRaw !== undefined || i + 1 >= argv.length) throw new Error(usage);
      minLengthRaw = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--min-length=')) {
      if (minLengthRaw !== undefined) throw new Error(usage);
      minLengthRaw = arg.slice('--min-length='.length);
    } else if (arg.startsWith('--')) {
      throw new Error(usage);
    } else {
      positional.push(arg);
    }
  }
  const [operation, userId, username, extra] = positional;
  if (!['init', 'rotate'].includes(operation) || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId ?? '')
      || !usernamePattern.test(username ?? '') || extra !== undefined) {
    throw new Error(usage);
  }
  let minLength = DEFAULT_MIN_PASSWORD_LENGTH;
  if (minLengthRaw !== undefined) {
    const parsed = parseMinPasswordLength(minLengthRaw);
    if (parsed === null) {
      throw new Error(`Invalid --min-length: expected integer from ${MIN_PREVIEW_PASSWORD_LENGTH} to ${MAX_PASSWORD_BYTES}.`);
    }
    minLength = parsed;
  }
  return { operation, userId, username, minLength };
}

async function main() {
  const { operation, userId, username, minLength } = parseArgs(process.argv.slice(2));
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('Run in a private interactive terminal.');
  if (minLength < DEFAULT_MIN_PASSWORD_LENGTH) {
    process.stderr.write(`CẢNH BÁO: đang dùng ngưỡng tạm ${minLength} ký tự (chỉ dùng cho Preview, phải trả về ${DEFAULT_MIN_PASSWORD_LENGTH} trước khi lên Production).\n`);
  }
  const prompt = createInterface({
    input: process.stdin,
    output: new Writable({ write(_chunk, _encoding, done) { done(); } }),
    terminal: true,
    historySize: 0,
  });
  const cancelled = new AbortController();
  prompt.on('SIGINT', () => cancelled.abort());
  async function secret(label) {
    process.stderr.write(label);
    try {
      return await prompt.question('', { signal: cancelled.signal });
    } finally {
      process.stderr.write('\n');
    }
  }

  let passwordHash;
  try {
    const password = await secret('Mật khẩu mới: ');
    if (!validPassword(password, minLength)) {
      throw new Error(`Dùng ít nhất ${minLength} ký tự và tối đa ${MAX_PASSWORD_BYTES} byte UTF-8.`);
    }
    if (password !== await secret('Nhập lại mật khẩu: ')) throw new Error('Hai lần nhập mật khẩu chưa khớp.');
    passwordHash = await hashPassword(password, minLength);
  } finally {
    prompt.close();
  }

  // Inputs are restricted to ASCII identifiers; the hash contains only fixed ASCII syntax and hex.
  const activeAdmin = `EXISTS (SELECT 1 FROM users WHERE id = '${userId}' AND role = 'admin' AND is_active = 1)`;
  const sql = operation === 'init'
    ? `INSERT INTO admin_credentials (user_id, username, password_hash)
       SELECT '${userId}', '${username}', '${passwordHash}' WHERE ${activeAdmin};`
    : `UPDATE admin_credentials
       SET password_hash = '${passwordHash}', password_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE user_id = '${userId}' AND username = '${username}' AND ${activeAdmin};`;
  const directory = await mkdtemp(join(tmpdir(), 'neko-admin-password-'));
  const file = join(directory, 'credential.sql');
  await writeFile(file, sql + '\n', { mode: 0o600, flag: 'wx' });
  process.stdout.write(file + '\n');
}

main().catch((error) => {
  process.stderr.write(error.name === 'AbortError' ? 'Đã hủy.\n' : error.message + '\n');
  process.exitCode = 1;
});
