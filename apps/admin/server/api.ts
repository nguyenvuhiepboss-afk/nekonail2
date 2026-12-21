import { changePassword, login, readSession, revokeSession, sessionCleared } from './auth.ts';
import { handleCustomerLinkAdminRoute } from './customer-links.ts';
import { loginPage } from './login-page.ts';
import { AdminRepository, readCursor } from './d1.ts';
import type { AdminDatabase, BillFilter, PageFilter } from './d1.ts';

import { ApiProblem, idPattern, invalid, isDate } from './http.ts';
import { handlePhase2 } from './phase2.ts';
import { exportCsv } from './exports.ts';
import { handlePhase3 } from './phase3.ts';
import type { Phase2Options } from './phase2.ts';

export interface AdminRequestOptions extends Phase2Options {
  minPasswordLength?: number;
  allowedMessengerPageIds?: string;
}

const loginAssets = new Set([
  '/login.css',
  '/admin-icons/neko-wordmark.png',
  '/favicon.ico',
  '/admin-icons/favicon-16.png',
  '/admin-icons/favicon-32.png',
  '/apple-touch-icon.png',
  '/manifest.webmanifest',
  '/admin-icons/neko-cat-v1-16.png',
  '/admin-icons/neko-cat-v1-32.png',
  '/admin-icons/neko-cat-v1-180.png',
  '/admin-icons/neko-cat-v1-192.png',
  '/admin-icons/neko-cat-v1-512.png',
]);

function hasMcpBearerHeader(request: Request): boolean {
  const auth = request.headers.get('Authorization');
  if (!auth) return false;
  return /(?:^|,)\s*bearer\s+nk_mcp_/i.test(auth);
}

export async function handleAdminRequest(
  request: Request,
  db: AdminDatabase | undefined,
  next: () => Promise<Response>,
  options: AdminRequestOptions = {},
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const isApi = path === '/api' || path.startsWith('/api/');
  const requestId = crypto.randomUUID();
  const error = (status: number, code: string, message: string, headers?: HeadersInit, details?: ApiProblem["details"]) =>
    isApi
      ? Response.json({ error: { code, message, requestId, ...details } }, { status, headers })
      : new Response(message, { status, headers });

  const isLoginPage = path === '/login';
  const loginApi = path === '/api/auth/login';
  const logoutApi = path === '/api/auth/logout';
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  let refreshCookie: string | null = null;

  async function respond() {
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      return error(403, 'FORBIDDEN', 'Cần kết nối HTTPS.');
    }
    const fetchSite = request.headers.get('Sec-Fetch-Site');
    const invalidOrigin = !isRead
      && (request.headers.get('Origin') !== url.origin || (fetchSite && fetchSite !== 'same-origin'));
    if ((isLoginPage || loginApi || logoutApi) && invalidOrigin) {
      return error(403, 'FORBIDDEN', 'Nguồn yêu cầu không hợp lệ.');
    }
    if ((isApi || isLoginPage) && hasMcpBearerHeader(request)) {
      return error(401, 'UNAUTHENTICATED', 'Cần đăng nhập.');
    }
    if (isLoginPage && isRead) return loginPage(200, '', undefined, url.searchParams.get('reason') === 'password-changed');
    if (isRead && loginAssets.has(url.pathname)) return next();

    if ((isLoginPage || loginApi || logoutApi) && request.method !== 'POST') {
      const allow = isLoginPage ? 'GET, HEAD, POST' : 'POST';
      return error(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', { Allow: allow });
    }
    if (!db) throw new Error('D1 binding is required');
    const now = Math.floor((options.now?.() ?? new Date()).getTime() / 1000);
    if (isLoginPage || loginApi) {
      const { cookie, userId } = await login(request, db, now, isLoginPage, options.minPasswordLength);
      console.info(JSON.stringify({ event: 'admin_login', userId, requestId }));
      const headers = { 'Set-Cookie': cookie };
      return isLoginPage
        ? new Response(null, { status: 303, headers: { ...headers, Location: '/' } })
        : Response.json({ data: { authenticated: true } }, { headers });
    }
    if (logoutApi) {
      await revokeSession(request, db);
      return Response.json({ data: { authenticated: false } }, { headers: { 'Set-Cookie': sessionCleared() } });
    }

    const session = await readSession(request, db, now);
    if (!session) {
      if (isRead && ['', '/index.html'].includes(path)) {
        return new Response(null, { status: 303, headers: { Location: '/login' } });
      }
      return error(401, 'UNAUTHENTICATED', 'Cần đăng nhập.');
    }
    const { user } = session;
    if (!user.isActive || (user.role !== 'admin' && path !== '/api/auth/password')) {
      return error(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    }
    if (invalidOrigin) return error(403, 'FORBIDDEN', 'Nguồn yêu cầu không hợp lệ.');
    if (isRead) refreshCookie = session.refreshCookie;

    if (path === '/api/auth/password') {
      if (request.method !== 'POST') {
        return error(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', { Allow: 'POST' });
      }
      if (url.searchParams.size > 0) invalid('query');
      await changePassword(request, db, user.id, now, options.minPasswordLength);
      console.info(JSON.stringify({ event: 'admin_password_changed', userId: user.id, requestId }));
      return Response.json({ data: { authenticated: false } }, { headers: { 'Set-Cookie': sessionCleared() } });
    }

    const repository = new AdminRepository(db, { viewerRole: user.role, viewerId: user.id });
    if (!isApi) return next();
    const customerLinkResponse = await handleCustomerLinkAdminRoute(
      request,
      path,
      db,
      user.id,
      requestId,
      { allowedMessengerPageIds: options.allowedMessengerPageIds },
      options.now?.() ?? new Date(),
    );
    if (customerLinkResponse) return customerLinkResponse;
    if (options.phase2) {
      if (path === '/api/bills.csv' || path === '/api/customers.csv') {
        const kind = path === '/api/bills.csv' ? 'bills' : 'customers';
        if (request.method !== 'GET') {
          return error(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', { Allow: 'GET' });
        }
        if ((fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
            || (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin)) {
          return error(403, 'FORBIDDEN', 'Nguồn yêu cầu không hợp lệ.');
        }
        const filter = kind === 'bills' ? billFilter(url.searchParams) : {};
        if (filter === null) return error(422, 'VALIDATION', 'Bộ lọc không hợp lệ.');
        return exportCsv(kind, url.searchParams, filter, db, repository, user.id, requestId, options.now?.() ?? new Date());
      }
      const response = await handlePhase2(request, path, db, repository, user.id, requestId, options);
      if (response) return response;
      const phase3 = await handlePhase3(request, path, db, repository, user.id, requestId, options.now ?? (() => new Date()));
      if (phase3) return phase3;
    }

    const billId = path.match(/^\/api\/bills\/([^/]+)$/)?.[1];
    if (!['/api/me', '/api/appointments', '/api/bills'].includes(path) && !billId) {
      return error(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn.');
    }
    if (request.method !== 'GET') {
      return error(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', { Allow: 'GET' });
    }
    if (billId) {
      const bill = idPattern.test(billId) ? await repository.getBill(billId) : null;
      return bill ? jsonData(bill) : error(404, 'NOT_FOUND', 'Không tìm thấy bill.');
    }
    if (path === '/api/me') return jsonData(user);

    const filter = pageFilter(url.searchParams);
    if (filter === null) return error(422, 'VALIDATION', 'Bộ lọc hoặc phân trang không hợp lệ.');
    if (path === '/api/appointments') {
      const q = url.searchParams.get('q') ?? undefined;
      if (q && q.length > 200) return error(422, 'VALIDATION', 'Từ khóa quá dài.');
      return jsonData(await repository.listAppointments({ ...filter, q }));
    }

    const bills = billFilter(url.searchParams, filter);
    if (!bills) return error(422, 'VALIDATION', 'Trạng thái hoặc mã nhân viên không hợp lệ.');
    return jsonData(await repository.listBills(bills));
  }

  let response: Response;
  try {
    response = await respond();
  } catch (failure) {
    if (failure instanceof ApiProblem) {
      response = isLoginPage
        ? loginPage(failure.status, failure.code, failure.headers, false, failure.details?.fields)
        : error(failure.status, failure.code, failure.message, failure.headers, failure.details);
    } else {
      console.error(JSON.stringify({ event: 'admin_request_failed', code: 'UNAVAILABLE', requestId }));
      response = isLoginPage
        ? loginPage(503, 'UNAVAILABLE')
        : error(503, 'UNAVAILABLE', 'Dịch vụ tạm thời không khả dụng.');
    }
  }
  const secured = new Response(request.method === 'HEAD' ? null : response.body, response);
  const isDocumentShell = isRead && !isApi && (
    ['', '/index.html'].includes(path)
    || (secured.headers.get('Content-Type')?.toLowerCase().includes('text/html') ?? false)
  );
  if (
    refreshCookie
    && ((secured.status >= 200 && secured.status < 300) || secured.status === 304)
    && !secured.headers.has('Set-Cookie')
    && (isDocumentShell || (isRead && path === '/api/me'))
  ) {
    secured.headers.set('Set-Cookie', refreshCookie);
  }
  secured.headers.set('Cache-Control', 'private, no-store');
  secured.headers.set('X-Content-Type-Options', 'nosniff');
  secured.headers.set('X-Frame-Options', 'DENY');
  secured.headers.set('X-Robots-Tag', 'noindex, nofollow');
  secured.headers.set('Referrer-Policy', 'same-origin');
  secured.headers.set('X-Request-ID', requestId);
  secured.headers.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'",
    "frame-ancestors 'none'", "form-action 'self'",
  ].join('; '));
  return secured;
}

function jsonData(data: unknown): Response {
  return Response.json({ data });
}

function pageFilter(params: URLSearchParams): PageFilter | null {
  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  if ((from !== undefined && !isDate(from)) || (to !== undefined && !isDate(to)) || (from && to && from > to)) {
    return null;
  }
  const rawLimit = params.get('limit');
  if (rawLimit !== null && !/^(?:[1-9][0-9]?|100)$/.test(rawLimit)) return null;
  const cursor = params.get('cursor');
  if (cursor !== null) {
    if (cursor.length > 2_048) return null;
    try {
      readCursor(cursor);
    } catch {
      return null;
    }
  }
  return { from, to, limit: rawLimit === null ? undefined : Number(rawLimit), cursor };
}

function billFilter(params: URLSearchParams, page = pageFilter(params)): BillFilter | null {
  const status = params.get('status') ?? undefined;
  const staffIds = params.getAll('staffId');
  const staffId = staffIds[0];
  if (page === null || !isBillStatus(status) || staffIds.length > 1
      || (staffId !== undefined && !idPattern.test(staffId))) return null;
  return { ...page, status, staffId };
}

function isBillStatus(status: string | undefined): status is BillFilter['status'] {
  return status === undefined || status === 'all' || status === 'pending' || status === 'approved';
}
