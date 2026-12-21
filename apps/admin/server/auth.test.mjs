import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clock, origin, setup } from './admin-test-harness.mjs';
import { changePassword, sessionCookie } from './auth.ts';
import { handleAdminRequest } from './api.ts';
import { hashPassword, verifyPassword } from './password.ts';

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
    /^__Host-neko_admin=[0-9a-f]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800$/);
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
  assert.match(response.headers.get('Set-Cookie'),
    /^__Host-neko_admin=; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0$/);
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

test('staff password changes require the current password and affect only the session owner', async (t) => {
  const { request, sqlite } = configure(t);
  const setPassword = sqlite.prepare('UPDATE admin_credentials SET password_hash = ? WHERE user_id = ?');
  const insertSession = sqlite.prepare('INSERT INTO admin_sessions VALUES (?, ?, ?)');
  const otherPassword = randomBytes(32).toString('base64url');
  const otherHash = await hashPassword(otherPassword);
  setPassword.run(passwordHash, 'u1');
  setPassword.run(otherHash, 'u2');
  const staffCookie = (id) => {
    const token = randomBytes(32).toString('hex');
    insertSession.run(createHash('sha256').update(token).digest('hex'), id, clock().getTime() / 1000 + 3600);
    return `${sessionCookie}=${token}`;
  };
  const first = staffCookie('u1');
  const second = staffCookie('u1');
  const other = staffCookie('u2');
  const admin = getCookie(await signIn(request));
  const newPassword = randomBytes(32).toString('base64url');
  const change = (cookie, body, route = '/api/auth/password', source = origin) =>
    request(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: source, Cookie: cookie },
      body: JSON.stringify({ currentPassword: password, newPassword, ...body }),
    });
  const getCredential = sqlite.prepare('SELECT password_hash FROM admin_credentials WHERE user_id = ?');
  const sessionCount = sqlite.prepare('SELECT count(*) AS n FROM admin_sessions WHERE user_id = ?');

  const wrong = await change(first, { currentPassword: otherPassword });
  assert.equal(wrong.status, 422);
  assert.equal((await wrong.json()).error.code, 'INVALID_CURRENT_PASSWORD');
  assert.equal((await change(first, {}, undefined, 'https://other.example.invalid')).status, 403);
  assert.equal((await change(first, { userId: 'u2' })).status, 422);
  assert.equal((await change(other, { currentPassword: otherPassword }, '/api/auth/password?userId=u0')).status, 422);
  assert.equal(getCredential.get('u1').password_hash, passwordHash);
  assert.equal(sessionCount.get('u1').n, 2);

  const changed = await change(first);
  assert.equal(changed.status, 200);
  assert.deepEqual(await changed.json(), { data: { authenticated: false } });
  assert.match(changed.headers.get('Set-Cookie'), /Max-Age=0$/);
  assert.equal(await verifyPassword(newPassword, getCredential.get('u1').password_hash), true);
  assert.equal(getCredential.get('u2').password_hash, otherHash);
  assert.equal(getCredential.get('u0').password_hash, passwordHash);
  assert.equal(sessionCount.get('u1').n, 0);
  assert.equal(sessionCount.get('u2').n, 1);
  assert.equal((await change(second)).status, 401);
  assert.equal((await request('/api/me', { headers: { Cookie: admin } })).status, 200);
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
  assert.match(success.headers.get('Set-Cookie'),
    /^__Host-neko_admin=; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0$/);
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

test('active sessions for all admin accounts reissue persistent SameSite=Lax cookies bounded by server expiry without mutating D1', async (t) => {
  let now = clock();
  const { request, sqlite } = configure(t, { now: () => now });
  const secondPassword = randomBytes(32).toString('base64url');
  const secondHash = await hashPassword(secondPassword);
  sqlite.prepare("UPDATE admin_credentials SET password_hash = ? WHERE user_id = 'u4'").run(secondHash);

  const firstLogin = await signIn(request);
  assert.equal(firstLogin.status, 200);
  const u0Cookie = getCookie(firstLogin);
  const u0RowBefore = sqlite.prepare("SELECT token_digest, user_id, expires_at FROM admin_sessions WHERE user_id = 'u0' AND expires_at = ?")
    .get(Math.floor(now.getTime() / 1000) + 28_800);
  assert.ok(u0RowBefore);

  // Advance clock 2 hours before second admin signs in.
  now = new Date(now.getTime() + 2 * 3600 * 1000);
  const secondLogin = await signIn(request, { username: 'fixture-u4', password: secondPassword });
  assert.equal(secondLogin.status, 200);
  const u4Cookie = getCookie(secondLogin);
  const u4RowBefore = sqlite.prepare("SELECT token_digest, user_id, expires_at FROM admin_sessions WHERE user_id = 'u4' AND expires_at = ?")
    .get(Math.floor(now.getTime() / 1000) + 28_800);
  assert.ok(u4RowBefore);

  // Top-level reopen (including from an external link) refreshes u0 cookie with remaining 6h (21600s).
  const expectedU0Header = `${u0Cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=21600`;
  for (const path of ['/', '/index.html']) {
    const reopen = await request(path, { headers: { Cookie: u0Cookie, 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(reopen.status, 200, path);
    assert.equal(reopen.headers.get('Set-Cookie'), expectedU0Header, path);
    assert.equal(reopen.headers.get('Cache-Control'), 'private, no-store', path);
  }
  const meU0 = await request('/api/me', { headers: { Cookie: u0Cookie } });
  assert.equal(meU0.status, 200);
  assert.equal(meU0.headers.get('Set-Cookie'), expectedU0Header);
  assert.deepEqual(await meU0.json(), { data: {
    id: 'u0', fullName: 'Admin Mẫu', email: 'admin@example.invalid', role: 'admin', isActive: true,
  } });

  // Static assets and other authenticated API reads do not emit Set-Cookie; CSV exports still block cross-site GET.
  const asset = await request('/assets/index.js', { headers: { Cookie: u0Cookie } });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.has('Set-Cookie'), false);
  for (const apiPath of ['/api/appointments', '/api/bills', '/api/today']) {
    const apiRes = await request(apiPath, { headers: { Cookie: u0Cookie } });
    assert.equal(apiRes.status, 200, apiPath);
    assert.equal(apiRes.headers.has('Set-Cookie'), false, apiPath);
    assert.equal(apiRes.headers.get('Cache-Control'), 'private, no-store', apiPath);
  }
  const headRoot = await request('/', { method: 'HEAD', headers: { Cookie: u0Cookie } });
  assert.equal(headRoot.status, 200);
  assert.equal(headRoot.headers.get('Set-Cookie'), expectedU0Header);
  assert.equal(headRoot.headers.get('Cache-Control'), 'private, no-store');
  const headMe = await request('/api/me', { method: 'HEAD', headers: { Cookie: u0Cookie } });
  assert.equal(headMe.status, 405);
  assert.equal(headMe.headers.has('Set-Cookie'), false);
  assert.equal(headMe.headers.get('Cache-Control'), 'private, no-store');
  const crossSiteCsv = await request('/api/bills.csv', {
    headers: { Cookie: u0Cookie, 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(crossSiteCsv.status, 403);
  assert.equal(crossSiteCsv.headers.has('Set-Cookie'), false);

  // u4 keeps its own remaining 8h (28800s) and D1 session rows are untouched.
  const meU4 = await request('/api/me', { headers: { Cookie: u4Cookie } });
  assert.equal(meU4.status, 200);
  assert.equal(meU4.headers.get('Set-Cookie'), `${u4Cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800`);
  assert.deepEqual(
    sqlite.prepare('SELECT token_digest, user_id, expires_at FROM admin_sessions WHERE token_digest = ?').get(u0RowBefore.token_digest),
    u0RowBefore,
  );
  assert.deepEqual(
    sqlite.prepare('SELECT token_digest, user_id, expires_at FROM admin_sessions WHERE token_digest = ?').get(u4RowBefore.token_digest),
    u4RowBefore,
  );

  // Cookie Max-Age is defensively capped at configured lifetime even if a row has a longer expires_at.
  const farToken = randomBytes(32).toString('hex');
  const farDigest = createHash('sha256').update(farToken).digest('hex');
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(farDigest, 'u0', Math.floor(now.getTime() / 1000) + 100_000);
  const farRes = await request('/api/me', { headers: { Cookie: `${sessionCookie}=${farToken}` } });
  assert.equal(farRes.status, 200);
  assert.equal(farRes.headers.get('Set-Cookie'),
    `${sessionCookie}=${farToken}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800`);

  // Logging out u0 only revokes u0's current session; u4 stays valid.
  const logoutU0 = await request('/api/auth/logout', {
    method: 'POST',
    headers: { Origin: origin, Cookie: u0Cookie },
  });
  assert.equal(logoutU0.status, 200);
  for (const path of ['/', '/index.html', '/api/me']) {
    const revokedU0 = await request(path, { headers: { Cookie: u0Cookie } });
    assert.equal(revokedU0.status, path === '/api/me' ? 401 : 303, path);
    assert.equal(revokedU0.headers.has('Set-Cookie'), false, path);
    assert.equal(revokedU0.headers.get('Cache-Control'), 'private, no-store', path);
  }
  assert.equal((await request('/api/me', { headers: { Cookie: u4Cookie } })).status, 200);

  // Revoking via password change, role demotion, or deactivation never reissues a cookie.
  const rotatedToken = randomBytes(32).toString('hex');
  const rotatedDigest = createHash('sha256').update(rotatedToken).digest('hex');
  const rotatedCookie = `${sessionCookie}=${rotatedToken}`;
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(rotatedDigest, 'u0', Math.floor(now.getTime() / 1000) + 3600);
  sqlite.prepare("UPDATE admin_credentials SET password_hash = ? WHERE user_id = 'u0'").run(secondHash);
  for (const path of ['/', '/index.html', '/api/me']) {
    const afterRotate = await request(path, { headers: { Cookie: rotatedCookie } });
    assert.equal(afterRotate.status, path === '/api/me' ? 401 : 303, path);
    assert.equal(afterRotate.headers.has('Set-Cookie'), false, path);
  }

  // Deactivating u0 or demoting an admin revokes its sessions and prevents reissuing cookies on reopen.
  const deactivatedToken = randomBytes(32).toString('hex');
  const deactivatedDigest = createHash('sha256').update(deactivatedToken).digest('hex');
  const deactivatedCookie = `${sessionCookie}=${deactivatedToken}`;
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(deactivatedDigest, 'u0', Math.floor(now.getTime() / 1000) + 3600);
  sqlite.prepare("UPDATE users SET is_active = 0 WHERE id = 'u0'").run();
  for (const path of ['/', '/index.html', '/api/me']) {
    const afterDeactivate = await request(path, { headers: { Cookie: deactivatedCookie } });
    assert.equal(afterDeactivate.status, path === '/api/me' ? 401 : 303, path);
    assert.equal(afterDeactivate.headers.has('Set-Cookie'), false, path);
  }
  sqlite.prepare("UPDATE users SET is_active = 1 WHERE id = 'u0'").run();
  const demotedToken = randomBytes(32).toString('hex');
  const demotedDigest = createHash('sha256').update(demotedToken).digest('hex');
  const demotedCookie = `${sessionCookie}=${demotedToken}`;
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(demotedDigest, 'u0', Math.floor(now.getTime() / 1000) + 3600);
  sqlite.prepare("UPDATE users SET role = 'staff' WHERE id = 'u0'").run();
  for (const path of ['/', '/index.html', '/api/me']) {
    const afterDemote = await request(path, { headers: { Cookie: demotedCookie } });
    assert.equal(afterDemote.status, path === '/api/me' ? 401 : 303, path);
    assert.equal(afterDemote.headers.has('Set-Cookie'), false, path);
  }

  // After u4 expires, no refresh cookie is emitted on document shell or /api/me.
  now = new Date(now.getTime() + 28_800_000);
  for (const path of ['/', '/index.html', '/api/me']) {
    const expiredU4 = await request(path, { headers: { Cookie: u4Cookie } });
    assert.equal(expiredU4.status, path === '/api/me' ? 401 : 303, path);
    assert.equal(expiredU4.headers.has('Set-Cookie'), false, path);
    assert.equal(expiredU4.headers.get('Cache-Control'), 'private, no-store', path);
  }
});

test('cookie refresh runs for 200/304 HTML shells and skips 3xx redirects and error HTML', async (t) => {
  const now = clock();
  const { sqlite } = configure(t, { now: () => now });
  const token = randomBytes(32).toString('hex');
  const tokenDigest = createHash('sha256').update(token).digest('hex');
  const expiresAt = Math.floor(now.getTime() / 1000) + 1800;
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenDigest, 'u0', expiresAt);
  const cookie = `${sessionCookie}=${token}`;
  const db = {
    prepare(sql, values = []) {
      return {
        bind: (...bound) => db.prepare(sql, bound),
        first: async () => sqlite.prepare(sql).all(...values)[0] ?? null,
        all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      };
    },
    async batch() {
      throw new Error('unexpected batch');
    },
  };
  const send = (path, response) => handleAdminRequest(
    new Request(origin + path, { headers: { Cookie: cookie } }),
    db,
    () => Promise.resolve(response),
    { now: () => now },
  );
  const expected = `${cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=1800`;

  const spaHtml = await send('/bills', new Response('<!doctype html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  }));
  assert.equal(spaHtml.status, 200);
  assert.equal(spaHtml.headers.get('Set-Cookie'), expected);
  assert.equal(spaHtml.headers.get('Cache-Control'), 'private, no-store');

  const notModified = await send('/', new Response(null, { status: 304 }));
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('Set-Cookie'), expected);
  assert.equal(notModified.headers.get('Cache-Control'), 'private, no-store');

  const redirect = await send('/index.html', new Response(null, {
    status: 308,
    headers: { Location: '/' },
  }));
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.has('Set-Cookie'), false);

  const errorHtml = await send('/missing', new Response('<h1>Not found</h1>', {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  }));
  assert.equal(errorHtml.status, 404);
  assert.equal(errorHtml.headers.has('Set-Cookie'), false);
});

test('auth queries reject service accounts directly even if DB triggers were bypassed', async (t) => {
  const now = clock();
  const { request, sqlite } = configure(t, { now: () => now });
  const servicePassword = randomBytes(32).toString('base64url');
  const serviceHash = await hashPassword(servicePassword);
  const serviceToken = randomBytes(32).toString('hex');
  const serviceDigest = createHash('sha256').update(serviceToken).digest('hex');
  const serviceCookie = `${sessionCookie}=${serviceToken}`;

  sqlite.exec('DROP TRIGGER IF EXISTS mcp_service_no_credentials_insert');
  sqlite.exec("INSERT INTO users (id, full_name, email_normalized, role, is_active, is_service_account) VALUES ('svc-auth', 'Service Auth', 'svc-auth@example.invalid', 'admin', 1, 1)");
  sqlite.prepare("INSERT INTO admin_credentials (user_id, username, password_hash) VALUES ('svc-auth', 'svc-auth', ?)")
    .run(serviceHash);
  sqlite.prepare('INSERT INTO admin_sessions (token_digest, user_id, expires_at) VALUES (?, ?, ?)')
    .run(serviceDigest, 'svc-auth', Math.floor(now.getTime() / 1000) + 3600);

  const meRes = await request('/api/me', { headers: { Cookie: serviceCookie } });
  assert.equal(meRes.status, 401);
  assert.equal(meRes.headers.has('Set-Cookie'), false);

  const rootRes = await request('/', { headers: { Cookie: serviceCookie } });
  assert.equal(rootRes.status, 303);
  assert.equal(rootRes.headers.get('Location'), '/login');
  assert.equal(rootRes.headers.has('Set-Cookie'), false);

  const loginRes = await signIn(request, { username: 'svc-auth', password: servicePassword });
  assert.equal(loginRes.status, 401);
  assert.equal(loginRes.headers.has('Set-Cookie'), false);

  const changeRes = await request('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: serviceCookie },
    body: JSON.stringify({ currentPassword: servicePassword, newPassword: randomBytes(32).toString('base64url') }),
  });
  assert.equal(changeRes.status, 401);
  assert.equal(changeRes.headers.has('Set-Cookie'), false);

  const directDb = {
    prepare(sql, values = []) {
      return {
        bind: (...bound) => directDb.prepare(sql, bound),
        first: async () => sqlite.prepare(sql).all(...values)[0] ?? null,
        all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      };
    },
  };
  await assert.rejects(
    changePassword(
      new Request(origin + '/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: serviceCookie },
        body: JSON.stringify({ currentPassword: servicePassword, newPassword: randomBytes(32).toString('base64url') }),
      }),
      directDb,
      'svc-auth',
      Math.floor(now.getTime() / 1000),
    ),
    (err) => err?.status === 401 && err?.code === 'UNAUTHENTICATED',
  );
});
