import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clock, origin, setup } from './admin-test-harness.mjs';
import { sessionCookie } from './auth.ts';
import { hashPassword } from './password.ts';

const password = randomBytes(32).toString('base64url');
const passwordHash = await hashPassword(password);
const username = 'fixture-u0';
const getCookie = (response) => response.headers.get('Set-Cookie')?.split(';')[0];

function configure(t, options) {
  const app = setup(t, options);
  app.sqlite.prepare("UPDATE admin_credentials SET password_hash = ? WHERE user_id = 'u0'").run(passwordHash);
  return app;
}

function signIn(request, input = {}, headers = {}, path = '/api/auth/login') {
  const data = { username, password, ...input };
  const type = path === '/login' ? 'application/x-www-form-urlencoded' : 'application/json';
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': type, Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: path === '/login' ? new URLSearchParams(data) : JSON.stringify(data),
  });
}

test('login gates API, private assets, and bill images before business dispatch', async (t) => {
  const { request } = configure(t);
  const shell = await request('/');
  assert.equal(shell.status, 303);
  assert.equal(shell.headers.get('Location'), '/login');
  const page = await request('/login');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /autocomplete="current-password"/);
  assert.equal((await request('/assets/index.js')).status, 401);
  assert.equal((await request('/api/auth/login')).status, 405);
  assert.equal((await request('/api/auth/logout')).status, 405);
  for (const path of ['/api/me', '/api/appointments', '/api/bills/b2/images/i1', '/api/bills.csv',
    '/api/reports/payroll', '/api/users', '/api/customers', '/api/not-registered']) {
    const denied = await request(path, { headers: { 'Cf-Access-Jwt-Assertion': 'obsolete' } });
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get('Cache-Control'), 'private, no-store');
    const { error } = await denied.json();
    assert.equal(error.code, 'UNAUTHENTICATED');
    assert.equal(error.requestId, denied.headers.get('X-Request-ID'));
  }
});

test('login branding loads before sign-in while other assets remain protected', async (t) => {
  const { request } = configure(t);
  const page = await (await request('/login')).text();
  assert.match(page, /<img[^>]+src="\/admin-icons\/neko-wordmark\.png"[^>]+alt="Neko Nail"/);
  const shell = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const manifestPath = '/manifest.webmanifest?v=neko-cat-v1';
  const iconPath = (size) => `/admin-icons/neko-cat-v1-${size}.png`;
  for (const html of [page, shell]) {
    for (const [rel, path, size] of [
      ['manifest', manifestPath],
      ['icon', iconPath(16), 16],
      ['icon', iconPath(32), 32],
      ['apple-touch-icon', iconPath(180), 180],
    ]) {
      const link = html.match(/<link\b[^>]*>/g).find((tag) =>
        tag.includes(`rel="${rel}"`) && tag.includes(`href="${path}"`));
      assert.ok(link, `Missing ${rel} link to ${path}`);
      if (size) assert.ok(link.includes(`sizes="${size}x${size}"`), path);
    }
  }

  const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.id, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    assert.ok(manifest.icons.some(({ src, sizes, type }) =>
      src === iconPath(size) && sizes === `${size}x${size}` && type === 'image/png'));
  }

  for (const path of ['/admin-icons/neko-wordmark.png', '/favicon.ico',
    '/admin-icons/favicon-16.png', '/admin-icons/favicon-32.png', '/apple-touch-icon.png', manifestPath,
    ...[16, 32, 180, 192, 512].map(iconPath)]) {
    assert.equal(await (await request(path)).text(), 'shell', path);
    const head = await request(path, { method: 'HEAD' });
    assert.equal(head.status, 200, path);
    assert.equal(await head.text(), '', path);
    assert.equal((await request(path, { method: 'POST' })).status, 401, path);
  }
  for (const path of ['/admin-icons/neko-wordmark.png/extra', '/admin-icons/neko-192.png',
    `${iconPath(192)}/extra`, '/manifest.webmanifest/extra', '/assets/index.js']) {
    assert.equal((await request(path)).status, 401, path);
  }
});

test('HTML login links format errors to the affected fields and keeps credential mismatches shared', async (t) => {
  const { request } = configure(t);
  for (const [input, fields] of [
    [{ username: 'a!' }, ['username']],
    [{ password: 'short' }, ['password']],
    [{ username: 'a!', password: 'short' }, ['username', 'password']],
  ]) {
    const response = await signIn(request, input, {}, '/login');
    assert.equal(response.status, 422);
    const html = await response.text();
    for (const field of ['username', 'password']) {
      const control = html.match(new RegExp(`<input[^>]+id="${field}"[^>]*>`))?.[0];
      assert.ok(control);
      if (fields.includes(field)) {
        assert.match(control, /aria-invalid="true"/);
        assert.match(control, new RegExp(`aria-describedby="${field}-error"`));
        const afterControl = html.slice(html.indexOf(control) + control.length).trimStart();
        assert.match(afterControl, new RegExp(`^<p[^>]+id="${field}-error"[^>]+role="alert"`));
      } else {
        assert.doesNotMatch(control, /aria-invalid|aria-describedby/);
      }
    }
  }

  const denied = await signIn(request, { username: 'unknown-user' }, {}, '/login');
  assert.equal(denied.status, 401);
  const html = await denied.text();
  assert.match(html, /id="login-error"[^>]+role="alert">Tên đăng nhập hoặc mật khẩu không đúng/);
  assert.equal((html.match(/aria-describedby="login-error"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /aria-invalid/);
});

test('form login sets a fresh host-only cookie, stores only its digest, and logout revokes it', async (t) => {
  const { request, sqlite } = configure(t);
  const before = await signIn(request, {}, {}, '/login');
  assert.equal(before.status, 303);
  assert.equal(before.headers.get('Location'), '/');
  assert.match(before.headers.get('Set-Cookie'),
    /^__Host-neko_admin=[0-9a-f]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/);
  const old = getCookie(before);
  const token = old.slice(sessionCookie.length + 1);
  const stored = sqlite.prepare("SELECT token_digest FROM admin_sessions WHERE user_id = 'u0'").get();
  assert.equal(stored.token_digest, createHash('sha256').update(token).digest('hex'));

  const repeat = await signIn(request, { username: ' FIXTURE-U0 ' }, { Cookie: old });
  assert.equal(repeat.status, 200);
  const cookie = getCookie(repeat);
  assert.notEqual(cookie, old);
  assert.equal((await request('/api/me', { headers: { Cookie: old } })).status, 401);
  assert.equal((await request('/api/me', { headers: { Cookie: cookie + '; ' + cookie } })).status, 401);
  const me = await request('/api/me', { headers: { Cookie: cookie } });
  assert.deepEqual(await me.json(), { data: {
    id: 'u0', fullName: 'Admin Mẫu', email: 'admin@example.invalid', role: 'admin', isActive: true,
  } });
  assert.equal(await (await request('/', { headers: { Cookie: cookie } })).text(), 'shell');
  assert.equal((await request('/api/bills/b2/images/i1', { headers: { Cookie: cookie } })).status, 404);

  const logout = { method: 'POST', headers: { Origin: origin, Cookie: cookie } };
  const response = await request('/api/auth/logout', logout);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Set-Cookie'), /Max-Age=0$/);
  assert.equal((await request('/api/auth/logout', logout)).status, 200);
  assert.equal((await request('/api/me', { headers: { Cookie: cookie } })).status, 401);
});

test('login, logout and business writes reject cross-origin requests and spoofed fetch metadata', async (t) => {
  const { request, sqlite } = configure(t);
  for (const originHeaders of [
    { Origin: 'https://other.example.invalid' }, { Origin: 'null' }, { Origin: origin, 'Sec-Fetch-Site': 'same-site' },
  ]) {
    assert.equal((await signIn(request, {}, originHeaders)).status, 403);
    assert.equal((await signIn(request, {}, originHeaders, '/login')).status, 403);
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_login_limits').get().n, 0);
  const cookie = getCookie(await signIn(request));
  for (const headers of [{}, { Origin: 'https://other.example.invalid' }, { Origin: origin, 'Sec-Fetch-Site': 'cross-site' }]) {
    for (const path of ['/api/auth/logout', '/api/bills/b2/approve']) {
      assert.equal((await request(path, { method: 'POST', headers: { ...headers, Cookie: cookie } })).status, 403);
    }
  }
  assert.equal((await request('/api/me', { headers: { Cookie: cookie } })).status, 200);
});

test('unknown, Staff, disabled and mismatched credentials receive the same failure', async (t) => {
  const { request } = configure(t);
  for (const input of [
    { username: 'unknown' }, { username: 'fixture-u1' }, { username: 'fixture-u3' },
    { password: randomBytes(32).toString('hex') },
  ]) {
    const response = await signIn(request, input);
    assert.equal(response.status, 401);
    assert.equal(response.headers.has('Set-Cookie'), false);
    assert.equal((await response.json()).error.code, 'INVALID_CREDENTIALS');
  }
});

test('atomic attempt limits constrain concurrent guesses across IPs and expire without extension', async (t) => {
  let now = clock();
  const { request, sqlite } = configure(t, { now: () => now });
  const wrong = randomBytes(32).toString('hex');
  const responses = await Promise.all(Array.from({ length: 8 }, (_, index) =>
    signIn(request, { password: wrong }, { 'CF-Connecting-IP': '192.0.2.' + (index + 1) })));
  assert.deepEqual(responses.map(({ status }) => status).sort(), [401, 401, 401, 401, 401, 429, 429, 429]);
  for (const response of responses.filter(({ status }) => status === 429)) {
    assert.equal(response.headers.get('Retry-After'), '900');
  }
  const userBucket = 'user:' + createHash('sha256').update(username).digest('hex');
  assert.equal(sqlite.prepare('SELECT attempts FROM admin_login_limits WHERE bucket = ?').get(userBucket).attempts, 5);
  assert.equal((await signIn(request)).status, 429);
  now = new Date(now.getTime() + 900_000);
  assert.equal((await signIn(request)).status, 200);
});

test('a full network budget throttles attempts across account names', async (t) => {
  const { request, sqlite } = configure(t);
  const bucket = 'ip:' + createHash('sha256').update('192.0.2.1').digest('hex');
  sqlite.prepare('INSERT INTO admin_login_limits VALUES (?, ?, ?)').run(bucket, 20, clock().getTime() / 1000 + 900);
  assert.equal((await signIn(request, { username: 'other' }, { 'CF-Connecting-IP': '192.0.2.1' })).status, 429);
  assert.equal((await signIn(request, {}, { 'CF-Connecting-IP': '192.0.2.2' })).status, 200);
});

test('an existing shared counter does not interrupt independent login or password change', async (t) => {
  const { request, sqlite } = configure(t);
  const limit = sqlite.prepare('INSERT INTO admin_login_limits VALUES (?, ?, ?)');
  const expires = clock().getTime() / 1000 + 900;
  limit.run('global', 60, expires);
  limit.run('password:global', 60, expires);
  const signedIn = await signIn(request);
  assert.equal(signedIn.status, 200);
  const changed = await request('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: getCookie(signedIn) },
    body: JSON.stringify({ currentPassword: password, newPassword: randomBytes(32).toString('base64url') }),
  });
  assert.equal(changed.status, 200);
});

test('expiry and password rotation invalidate all applicable sessions', async (t) => {
  let now = clock();
  const { request, sqlite } = configure(t, { now: () => now });
  const read = (cookie) => request('/api/me', { headers: { Cookie: cookie } });
  const expiring = getCookie(await signIn(request));
  now = new Date(now.getTime() + 28_800_000);
  assert.equal((await read(expiring)).status, 401);
  const cookies = await Promise.all([signIn(request), signIn(request)]).then((values) => values.map(getCookie));
  for (const cookie of cookies) assert.equal((await read(cookie)).status, 200);
  const newPassword = randomBytes(32).toString('hex');
  const newHash = await hashPassword(newPassword);
  sqlite.prepare("UPDATE admin_credentials SET password_hash = ? WHERE user_id = 'u0'").run(newHash);
  for (const cookie of cookies) assert.equal((await read(cookie)).status, 401);
  assert.equal((await signIn(request)).status, 401);
  assert.equal((await signIn(request, { password: newPassword })).status, 200);
});

test('signed-in Admin can change their password and every old session is revoked', async (t) => {
  const { request, sqlite } = configure(t);
  const first = getCookie(await signIn(request));
  const second = getCookie(await signIn(request));
  const newPassword = randomBytes(32).toString('base64url');
  const rotate = (cookie, currentPassword = password, site = origin) => request('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: site, ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  assert.equal((await rotate()).status, 401);
  assert.equal((await rotate(first, password, 'https://other.example.invalid')).status, 403);
  const wrong = await rotate(first, randomBytes(32).toString('base64url'));
  assert.equal(wrong.status, 422);
  assert.equal((await wrong.json()).error.code, 'INVALID_CURRENT_PASSWORD');
  assert.equal((await request('/api/me', { headers: { Cookie: first } })).status, 200);

  const [a, b] = await Promise.all([rotate(first), rotate(second)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 401]);
  const success = a.ok ? a : b;
  assert.match(success.headers.get('Set-Cookie'), /Max-Age=0$/);
  assert.deepEqual(await success.json(), { data: { authenticated: false } });
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM admin_sessions WHERE user_id = 'u0'").get().n, 0);
  for (const cookie of [first, second]) {
    assert.equal((await request('/api/me', { headers: { Cookie: cookie } })).status, 401);
  }
  assert.equal((await signIn(request)).status, 401);
  assert.equal((await signIn(request, { password: newPassword })).status, 200);
});

test('default configuration rejects passwords shorter than 15 characters on login and password change', async (t) => {
  const { request, sqlite } = configure(t);
  for (const short of ['a'.repeat(8), 'b'.repeat(9), 'c'.repeat(14)]) {
    const apiRes = await signIn(request, { password: short });
    assert.equal(apiRes.status, 422);
    assert.equal((await apiRes.json()).error.code, 'VALIDATION');
    const formRes = await signIn(request, { password: short }, {}, '/login');
    assert.equal(formRes.status, 422);
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_login_limits').get().n, 0);

  const cookie = getCookie(await signIn(request));
  for (const short of ['a'.repeat(8), 'b'.repeat(9), 'c'.repeat(14)]) {
    const changed = await request('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
      body: JSON.stringify({ currentPassword: password, newPassword: short }),
    });
    assert.equal(changed.status, 422);
    assert.equal((await changed.json()).error.code, 'VALIDATION');
  }
  assert.equal((await request('/api/me', { headers: { Cookie: cookie } })).status, 200);
});

test('Preview minPasswordLength=9 rejects 8 chars and accepts 9 chars on login and password change', async (t) => {
  const short8 = 'x'.repeat(8);
  const valid9 = randomBytes(9).toString('hex').slice(0, 9);
  const next9 = randomBytes(9).toString('hex').slice(0, 9);
  assert.notEqual(valid9, next9);
  const hash9 = await hashPassword(valid9, 9);

  const app = setup(t, { minPasswordLength: 9 });
  app.sqlite.prepare("UPDATE admin_credentials SET password_hash = ? WHERE user_id = 'u0'").run(hash9);

  // 8 characters rejected before rate-limit consumption.
  assert.equal((await signIn(app.request, { password: short8 })).status, 422);
  assert.equal((await signIn(app.request, { password: short8 }, {}, '/login')).status, 422);
  assert.equal(app.sqlite.prepare('SELECT count(*) AS n FROM admin_login_limits').get().n, 0);

  // 9 characters accepted via both JSON API and HTML form login.
  const formRes = await signIn(app.request, { password: valid9 }, {}, '/login');
  assert.equal(formRes.status, 303);
  assert.equal(formRes.headers.get('Location'), '/');
  const firstCookie = getCookie(formRes);
  assert.ok(firstCookie);

  const apiRes = await signIn(app.request, { password: valid9 });
  assert.equal(apiRes.status, 200);
  const secondCookie = getCookie(apiRes);
  assert.ok(secondCookie);

  // Password change rejects 8 chars, same password, and >256 UTF-8 bytes; accepts 9 chars and revokes old sessions.
  const rotate = (currentPassword, newPassword) => app.request('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: secondCookie },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  assert.equal((await rotate(valid9, short8)).status, 422);
  assert.equal((await rotate(valid9, valid9)).status, 422);
  assert.equal((await rotate(valid9, 'z'.repeat(257))).status, 422);

  const changed = await rotate(valid9, next9);
  assert.equal(changed.status, 200);
  assert.equal(app.sqlite.prepare("SELECT count(*) AS n FROM admin_sessions WHERE user_id = 'u0'").get().n, 0);
  assert.equal((await app.request('/api/me', { headers: { Cookie: firstCookie } })).status, 401);
  assert.equal((await app.request('/api/me', { headers: { Cookie: secondCookie } })).status, 401);
  assert.equal((await signIn(app.request, { password: valid9 })).status, 401);
  assert.equal((await signIn(app.request, { password: next9 })).status, 200);
});