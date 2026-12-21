import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const COOKIE_NAME = '__Host-neko_admin';
const DEFAULT_TIMEOUT_MS = 10_000;
const MIN_PERSISTENT_LEAD_SECONDS = 60;

const base = new URL(process.env.AUTH_E2E_URL ?? 'https://127.0.0.1:8788');
assert.equal(base.protocol, 'https:', 'AUTH_E2E_URL must use https:');
const isLocalHost = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
if (!isLocalHost) {
  assert.equal(
    process.env.AUTH_E2E_ALLOW_REMOTE,
    '1',
    'Set AUTH_E2E_ALLOW_REMOTE=1 explicitly when targeting a non-local deployment',
  );
}

const minTtlSeconds = parseOptionalPositiveInt(process.env.AUTH_E2E_MIN_TTL_SECONDS);
const maxTtlSeconds = parseOptionalPositiveInt(process.env.AUTH_E2E_MAX_TTL_SECONDS);
const expectedSameSite = process.env.AUTH_E2E_EXPECTED_SAMESITE;
if (expectedSameSite !== undefined) {
  assert.ok(['Lax', 'Strict'].includes(expectedSameSite), 'AUTH_E2E_EXPECTED_SAMESITE must be Lax or Strict');
}

function parseOptionalPositiveInt(raw) {
  if (!raw) return undefined;
  assert.match(raw, /^\d+$/, 'Expected positive integer seconds');
  const value = Number(raw);
  assert.ok(Number.isSafeInteger(value) && value > 0, 'Expected safe positive integer');
  return value;
}

async function readSecretFile(filePath, label) {
  assert.ok(filePath, `Missing ${label} password file path`);
  if (process.platform !== 'win32' && process.env.AUTH_E2E_STRICT_FILE_MODE !== '0') {
    const info = await stat(filePath);
    assert.equal(info.mode & 0o077, 0, `${label} password file must have 0600 permissions`);
  }
  const secret = (await readFile(filePath, 'utf8')).replace(/\r?\n$/, '');
  assert.ok(secret.length > 0, `${label} password file must not be empty`);
  return secret;
}

async function loadAccountConfig(prefix, required) {
  const preauth = process.env[`${prefix}_PREAUTH`] === '1';
  const username = process.env[`${prefix}_USERNAME`];
  const passwordFile = process.env[`${prefix}_PASSWORD_FILE`];
  const profileDir = process.env[`${prefix}_PROFILE_DIR`];
  const expectedId = process.env[`${prefix}_EXPECTED_ID`];
  const expectedEmail = process.env[`${prefix}_EXPECTED_EMAIL`];

  if (!required && !preauth && !username && !passwordFile && !profileDir) {
    return null;
  }
  assert.ok(
    preauth || (username && passwordFile),
    `Configure ${prefix}_PREAUTH=1 or both ${prefix}_USERNAME and ${prefix}_PASSWORD_FILE`,
  );
  const password = passwordFile ? await readSecretFile(passwordFile, prefix) : undefined;
  return {
    label: prefix,
    preauth,
    username,
    password,
    profileDir,
    expectedId,
    expectedEmail,
  };
}

function runHookCommand(command, envExtras, label) {
  const result = spawnSync('sh', ['-c', command], {
    env: { ...process.env, ...envExtras },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new Error(`${label} hook failed with exit code ${result.status ?? 'unknown'}`);
  }
  return result.stdout.trim();
}

function readServerSessionExpiry(userId, label) {
  const cmd = process.env.AUTH_E2E_SERVER_EXPIRY_CMD;
  if (!cmd || !userId) return undefined;
  const raw = runHookCommand(
    cmd,
    { AUTH_E2E_TARGET_USER_ID: userId, AUTH_E2E_TARGET_LABEL: label },
    'AUTH_E2E_SERVER_EXPIRY_CMD',
  );
  assert.ok(raw.length > 0, `AUTH_E2E_SERVER_EXPIRY_CMD returned empty output for ${label}`);
  let parsed = raw;
  if (raw.startsWith('{')) {
    const obj = JSON.parse(raw);
    parsed = String(obj.expiresAt ?? obj.expires_at ?? '');
  }
  assert.match(parsed, /^\d+(?:\.\d+)?$/, `Invalid server expiry format for ${label}`);
  return Math.floor(Number(parsed));
}

async function launchProfile(profileDir) {
  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath: process.env.CHROMIUM_PATH || undefined,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: isLocalHost,
    reducedMotion: 'reduce',
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  const errors = [];
  page.on('pageerror', () => errors.push('Uncaught pageerror in browser'));
  return { context, page, errors };
}

async function readMeFromPage(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/me', {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
    });
    if (response.type === 'opaqueredirect') return { status: 303, user: null };
    const body = await response.json().catch(() => null);
    return { status: response.status, user: body?.data ?? null };
  });
}

async function assertPersistentCookie(context) {
  const cookies = await context.cookies(base.origin);
  const session = cookies.find(({ name }) => name === COOKIE_NAME);
  assert.ok(session, `Missing ${COOKIE_NAME} cookie`);
  assert.equal(session.httpOnly, true, 'Session cookie must be HttpOnly');
  assert.equal(session.secure, true, 'Session cookie must be Secure');
  if (expectedSameSite) {
    assert.equal(session.sameSite, expectedSameSite, `Session cookie must be SameSite=${expectedSameSite}`);
  } else {
    assert.ok(['Lax', 'Strict'].includes(session.sameSite), 'Session cookie must be SameSite=Lax or Strict');
  }
  assert.equal(session.path, '/', 'Session cookie path must be /');
  const nowSeconds = Math.floor(Date.now() / 1000);
  assert.ok(
    Number.isFinite(session.expires) && session.expires > nowSeconds + MIN_PERSISTENT_LEAD_SECONDS,
    'Session cookie must have a future persistent Expiry (not a browser-session cookie)',
  );
  const ttlRemaining = Math.round(session.expires - nowSeconds);
  if (minTtlSeconds !== undefined) {
    assert.ok(ttlRemaining >= minTtlSeconds, `Cookie TTL ${ttlRemaining}s below min ${minTtlSeconds}s`);
  }
  if (maxTtlSeconds !== undefined) {
    assert.ok(ttlRemaining <= maxTtlSeconds, `Cookie TTL ${ttlRemaining}s exceeds max ${maxTtlSeconds}s`);
  }
  return { ttlRemaining, sameSite: session.sameSite, cookieExpires: Math.floor(session.expires) };
}

async function assertNoCookieOrStorageSecrets(context, page, expectNoCookie) {
  assert.deepEqual(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
    [0, 0],
    'Web storage must stay empty (no passwords or session tokens stored)',
  );
  if (expectNoCookie) {
    const cookies = await context.cookies(base.origin);
    assert.equal(cookies.some(({ name }) => name === COOKIE_NAME), false, 'Session cookie must be absent');
  }
}

async function openAuthenticated(profileDir, account, allowSignIn) {
  const { context, page, errors } = await launchProfile(profileDir);
  try {
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    const currentPath = new URL(page.url()).pathname;
    if (currentPath === '/login') {
      assert.equal(account.preauth, false, `${account.label} expected existing valid session without /login`);
      assert.ok(allowSignIn, `${account.label} redirected to /login on reopen instead of keeping session`);
      await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      await page.getByLabel('Tên đăng nhập').fill(account.username);
      await page.getByLabel('Mật khẩu', { exact: true }).fill(account.password);
      await page.getByLabel('Mật khẩu', { exact: true }).press('Enter');
    }
    await page.getByRole('heading', { name: 'Hôm nay tại Neko', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    const me = await readMeFromPage(page);
    assert.equal(me.status, 200, `${account.label} /api/me must return 200`);
    assert.equal(me.user?.role, 'admin');
    assert.equal(me.user?.isActive, true);
    if (account.expectedId) assert.equal(me.user.id, account.expectedId);
    if (account.expectedEmail) assert.equal(me.user.email, account.expectedEmail);
    const cookieMeta = await assertPersistentCookie(context);
    await assertNoCookieOrStorageSecrets(context, page, false);
    assert.deepEqual(errors, []);
    return { context, page, errors, user: me.user, ...cookieMeta };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function verifyUnauthenticatedOnReopen(profileDir, label) {
  const { context, page, errors } = await launchProfile(profileDir);
  try {
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
    const me = await readMeFromPage(page);
    assert.equal(me.status, 401, `${label} /api/me must return 401 after session ends`);
    await assertNoCookieOrStorageSecrets(context, page, false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const tempRoot = await mkdtemp(join(tmpdir(), 'neko-e2e-persist-'));
const createdDirs = [];
async function resolveProfileDir(configured, name) {
  if (configured) {
    await mkdir(configured, { recursive: true, mode: 0o700 });
    return configured;
  }
  const dir = join(tempRoot, name);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  createdDirs.push(dir);
  return dir;
}

const results = {
  target: base.origin,
  primaryReopen: 'pending',
  secondaryReopen: 'pending',
  isolation: 'pending',
  logout: 'skipped',
  expiry: 'skipped',
  revocation: 'skipped',
  primaryUnaffectedAfterLifecycle: 'pending',
};

try {
  const primary = await loadAccountConfig('AUTH_E2E_PRIMARY', true);
  const secondary = await loadAccountConfig('AUTH_E2E_SECONDARY', true);
  const primaryDir = await resolveProfileDir(primary.profileDir, 'profile-primary');
  const secondaryDir = await resolveProfileDir(secondary.profileDir, 'profile-secondary');
  assert.notEqual(primaryDir, secondaryDir, 'Primary and secondary accounts must use separate browser profiles');

  // 1. Primary account (e.g., hong or pre-update fixture): preserve existing valid session or log in, close browser, reopen same profile.
  const prePrimaryServerExpiry = primary.preauth && primary.expectedId
    ? readServerSessionExpiry(primary.expectedId, 'primary-before')
    : undefined;
  const firstPrimary = await openAuthenticated(primaryDir, primary, !primary.preauth);
  const primaryUserId = firstPrimary.user.id;
  const afterFirstPrimaryServerExpiry = readServerSessionExpiry(primaryUserId, 'primary-after-open');
  if (prePrimaryServerExpiry !== undefined && afterFirstPrimaryServerExpiry !== undefined) {
    assert.equal(afterFirstPrimaryServerExpiry, prePrimaryServerExpiry, 'Primary server expires_at changed after opening');
  }
  if (afterFirstPrimaryServerExpiry !== undefined) {
    assert.ok(
      firstPrimary.cookieExpires <= afterFirstPrimaryServerExpiry + 1,
      `Primary cookie expiry ${firstPrimary.cookieExpires} exceeded server ${afterFirstPrimaryServerExpiry}`,
    );
  }
  await firstPrimary.context.close();

  const reopenedPrimary = await openAuthenticated(primaryDir, { ...primary, preauth: true }, false);
  assert.equal(reopenedPrimary.user.id, primaryUserId, 'Primary session identity changed after reopen');
  const afterReopenPrimaryServerExpiry = readServerSessionExpiry(primaryUserId, 'primary-after-reopen');
  if (afterFirstPrimaryServerExpiry !== undefined && afterReopenPrimaryServerExpiry !== undefined) {
    assert.equal(afterReopenPrimaryServerExpiry, afterFirstPrimaryServerExpiry, 'Primary server expires_at changed after reopen');
  }
  if (afterReopenPrimaryServerExpiry !== undefined) {
    assert.ok(
      reopenedPrimary.cookieExpires <= afterReopenPrimaryServerExpiry + 1,
      `Primary reopened cookie expiry ${reopenedPrimary.cookieExpires} exceeded server ${afterReopenPrimaryServerExpiry}`,
    );
  }
  await reopenedPrimary.context.close();
  results.primaryReopen = `pass (sameSite=${reopenedPrimary.sameSite}, ttl~${reopenedPrimary.ttlRemaining}s${afterReopenPrimaryServerExpiry !== undefined ? ', serverExpiryPreserved=true' : ''})`;

  // 2. Secondary permitted account: separate profile, close browser, reopen same profile, verify strict isolation.
  const preSecondaryServerExpiry = secondary.preauth && secondary.expectedId
    ? readServerSessionExpiry(secondary.expectedId, 'secondary-before')
    : undefined;
  const firstSecondary = await openAuthenticated(secondaryDir, secondary, !secondary.preauth);
  const secondaryUserId = firstSecondary.user.id;
  assert.notEqual(secondaryUserId, primaryUserId, 'Primary and secondary accounts must have distinct user IDs');
  const afterFirstSecondaryServerExpiry = readServerSessionExpiry(secondaryUserId, 'secondary-after-open');
  if (preSecondaryServerExpiry !== undefined && afterFirstSecondaryServerExpiry !== undefined) {
    assert.equal(afterFirstSecondaryServerExpiry, preSecondaryServerExpiry, 'Secondary server expires_at changed after opening');
  }
  if (afterFirstSecondaryServerExpiry !== undefined) {
    assert.ok(
      firstSecondary.cookieExpires <= afterFirstSecondaryServerExpiry + 1,
      `Secondary cookie expiry ${firstSecondary.cookieExpires} exceeded server ${afterFirstSecondaryServerExpiry}`,
    );
  }
  await firstSecondary.context.close();

  const reopenedSecondary = await openAuthenticated(secondaryDir, { ...secondary, preauth: true }, false);
  assert.equal(reopenedSecondary.user.id, secondaryUserId, 'Secondary session identity changed after reopen');
  const afterReopenSecondaryServerExpiry = readServerSessionExpiry(secondaryUserId, 'secondary-after-reopen');
  if (afterFirstSecondaryServerExpiry !== undefined && afterReopenSecondaryServerExpiry !== undefined) {
    assert.equal(afterReopenSecondaryServerExpiry, afterFirstSecondaryServerExpiry, 'Secondary server expires_at changed after reopen');
  }
  if (afterReopenSecondaryServerExpiry !== undefined) {
    assert.ok(
      reopenedSecondary.cookieExpires <= afterReopenSecondaryServerExpiry + 1,
      `Secondary reopened cookie expiry ${reopenedSecondary.cookieExpires} exceeded server ${afterReopenSecondaryServerExpiry}`,
    );
  }
  await reopenedSecondary.context.close();
  results.secondaryReopen = `pass (sameSite=${reopenedSecondary.sameSite}, ttl~${reopenedSecondary.ttlRemaining}s${afterReopenSecondaryServerExpiry !== undefined ? ', serverExpiryPreserved=true' : ''})`;

  const checkPrimaryAgain = await openAuthenticated(primaryDir, { ...primary, preauth: true }, false);
  assert.equal(checkPrimaryAgain.user.id, primaryUserId, 'Primary profile was affected by secondary profile');
  await checkPrimaryAgain.context.close();
  results.isolation = 'pass';

  // 3. Dedicated logout session (never uses primary/hong profile).
  const logoutAccount =
    (await loadAccountConfig('AUTH_E2E_LOGOUT', false))
    ?? (secondary.password && (isLocalHost || process.env.AUTH_E2E_ALLOW_SECONDARY_FOR_LIFECYCLE === '1')
      ? { ...secondary, label: 'AUTH_E2E_LOGOUT(secondary)', profileDir: process.env.AUTH_E2E_LOGOUT_PROFILE_DIR }
      : null);
  if (logoutAccount) {
    assert.notEqual(logoutAccount.username, primary.username, 'Logout test must not touch primary account');
    const logoutDir = await resolveProfileDir(logoutAccount.profileDir, 'profile-logout');
    const initial = await openAuthenticated(logoutDir, { ...logoutAccount, preauth: false }, true);
    await initial.context.close();

    const active = await openAuthenticated(logoutDir, { ...logoutAccount, preauth: true }, false);
    try {
      await active.page.getByRole('navigation', { name: 'Điều hướng điện thoại' })
        .getByRole('button', { name: 'Cài đặt', exact: true }).tap();
      await active.page.getByRole('heading', { name: 'Cài đặt', exact: true }).waitFor();
      await active.page.getByRole('button', { name: 'Đăng xuất', exact: true }).tap();
      await active.page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      await assertNoCookieOrStorageSecrets(active.context, active.page, true);
    } finally {
      await active.context.close();
    }
    await verifyUnauthenticatedOnReopen(logoutDir, 'logout');
    results.logout = 'pass';
  }

  // 4. Dedicated expiry session (requires expire hook or short-TTL wait; never fakes pass).
  const expiryAccount =
    (await loadAccountConfig('AUTH_E2E_EXPIRY', false))
    ?? (secondary.password && (process.env.AUTH_E2E_EXPIRE_CMD || process.env.AUTH_E2E_EXPIRY_WAIT_MS)
      && (isLocalHost || process.env.AUTH_E2E_ALLOW_SECONDARY_FOR_LIFECYCLE === '1')
      ? { ...secondary, label: 'AUTH_E2E_EXPIRY(secondary)', profileDir: process.env.AUTH_E2E_EXPIRY_PROFILE_DIR }
      : null);
  if (expiryAccount && (process.env.AUTH_E2E_EXPIRE_CMD || process.env.AUTH_E2E_EXPIRY_WAIT_MS)) {
    assert.notEqual(expiryAccount.username, primary.username, 'Expiry test must not touch primary account');
    const expiryDir = await resolveProfileDir(expiryAccount.profileDir, 'profile-expiry');
    const active = await openAuthenticated(expiryDir, { ...expiryAccount, preauth: false }, true);
    const expiryUserId = active.user.id;
    await active.context.close();

    if (process.env.AUTH_E2E_EXPIRE_CMD) {
      runHookCommand(
        process.env.AUTH_E2E_EXPIRE_CMD,
        { AUTH_E2E_TARGET_USER_ID: expiryUserId, AUTH_E2E_TARGET_USERNAME: expiryAccount.username ?? '' },
        'AUTH_E2E_EXPIRE_CMD',
      );
    } else {
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.AUTH_E2E_EXPIRY_WAIT_MS)));
    }
    await verifyUnauthenticatedOnReopen(expiryDir, 'expiry');
    results.expiry = 'pass';
  }

  // 5. Dedicated revocation session (dedicated test account only; never touches primary/hong).
  const revokeAccount = await loadAccountConfig('AUTH_E2E_REVOKE', false);
  const canPasswordChangeRevoke = process.env.AUTH_E2E_REVOKE_VIA_PASSWORD_CHANGE === '1';
  if (revokeAccount && (process.env.AUTH_E2E_REVOKE_CMD || canPasswordChangeRevoke)) {
    assert.notEqual(revokeAccount.username, primary.username, 'Revocation test must never target primary account');
    const revokeDir = await resolveProfileDir(revokeAccount.profileDir, 'profile-revoke');
    const revokeOldDir = canPasswordChangeRevoke && !process.env.AUTH_E2E_REVOKE_CMD
      ? await resolveProfileDir(process.env.AUTH_E2E_REVOKE_OLD_PROFILE_DIR, 'profile-revoke-old')
      : null;
    if (revokeOldDir) {
      const oldSession = await openAuthenticated(revokeOldDir, { ...revokeAccount, preauth: false }, true);
      await oldSession.context.close();
    }
    const initial = await openAuthenticated(revokeDir, { ...revokeAccount, preauth: false }, true);
    const revokeUserId = initial.user.id;
    await initial.context.close();

    const reopened = await openAuthenticated(revokeDir, { ...revokeAccount, preauth: true }, false);
    if (process.env.AUTH_E2E_REVOKE_CMD) {
      try {
        runHookCommand(
          process.env.AUTH_E2E_REVOKE_CMD,
          { AUTH_E2E_TARGET_USER_ID: revokeUserId, AUTH_E2E_TARGET_USERNAME: revokeAccount.username ?? '' },
          'AUTH_E2E_REVOKE_CMD',
        );
        await reopened.page.getByRole('navigation', { name: 'Điều hướng điện thoại' })
          .getByRole('button', { name: 'Cài đặt', exact: true }).tap();
        const meAfter = await readMeFromPage(reopened.page);
        assert.equal(meAfter.status, 401, 'Active tab must observe 401 after revocation');
      } finally {
        await reopened.context.close();
      }
    } else {
      const replacement = randomBytes(24).toString('base64url');
      try {
        await reopened.page.getByRole('navigation', { name: 'Điều hướng điện thoại' })
          .getByRole('button', { name: 'Cài đặt', exact: true }).tap();
        await reopened.page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).tap();
        const dialog = reopened.page.getByRole('dialog', { name: 'Đổi mật khẩu' });
        await dialog.waitFor();
        await dialog.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(revokeAccount.password);
        await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill(replacement);
        await dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill(replacement);
        await dialog.getByRole('button', { name: 'Lưu mật khẩu mới' }).tap();
        await reopened.page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
        await assertNoCookieOrStorageSecrets(reopened.context, reopened.page, true);
      } finally {
        await reopened.context.close();
      }
    }
    await verifyUnauthenticatedOnReopen(revokeDir, 'revocation');
    if (revokeOldDir) {
      await verifyUnauthenticatedOnReopen(revokeOldDir, 'revocation-old-session');
    }
    results.revocation = revokeOldDir ? 'pass (actor+old-session-rejected)' : 'pass';
  }

  // Final check: primary account (hong) stayed valid throughout all lifecycle tests.
  const finalPrimary = await openAuthenticated(primaryDir, { ...primary, preauth: true }, false);
  assert.equal(finalPrimary.user.id, primaryUserId);
  await finalPrimary.context.close();
  results.primaryUnaffectedAfterLifecycle = 'pass';

  console.log('PASS persistent-session E2E:', JSON.stringify(results));
} finally {
  if (process.env.AUTH_E2E_KEEP_TEMP_PROFILES !== '1') {
    await rm(tempRoot, { recursive: true, force: true });
  }
}
