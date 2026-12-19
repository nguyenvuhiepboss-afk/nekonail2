import type { IdentityVerifier } from './access.ts';
import { AdminRepository, readCursor } from './d1.ts';
import type { AdminDatabase, BillFilter, PageFilter } from './d1.ts';

import { ApiProblem, idPattern, isDate } from './http.ts';
import { handlePhase2 } from './phase2.ts';
import { exportCsv } from './exports.ts';
import { handlePhase3 } from './phase3.ts';
import type { Phase2Options } from './phase2.ts';

export async function handleAdminRequest(
  request: Request,
  db: AdminDatabase | undefined,
  verify: IdentityVerifier,
  next: () => Promise<Response>,
  options: Phase2Options = {},
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const isApi = path === '/api' || path.startsWith('/api/');
  const requestId = crypto.randomUUID();
  const error = (status: number, code: string, message: string, headers?: HeadersInit, details?: ApiProblem["details"]) =>
    isApi
      ? Response.json({ error: { code, message, requestId, ...details } }, { status, headers })
      : new Response(message, { status, headers });

  async function respond() {
    const identity = await verify(request);
    if (!identity) return error(401, 'UNAUTHENTICATED', 'Cần đăng nhập.');
    if (!db) throw new Error('D1 binding is required');

    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const fetchSite = request.headers.get('Sec-Fetch-Site');
    if (!isRead && (request.headers.get('Origin') !== url.origin || (fetchSite && fetchSite !== 'same-origin'))) {
      return error(403, 'FORBIDDEN', 'Nguồn yêu cầu không hợp lệ.');
    }

    const repository = new AdminRepository(db);
    let user = await repository.findActiveUserByIdentity(identity.issuer, identity.subject);
    if (!user && identity.emailVerified && request.method === 'GET') {
      await repository.linkInvitedAdmin(identity.issuer, identity.subject, identity.email);
      user = await repository.findActiveUserByIdentity(identity.issuer, identity.subject);
    }
    if (user?.role !== 'admin') return error(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    if (!isApi) return next();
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
      response = error(failure.status, failure.code, failure.message, failure.headers, failure.details);
    } else {
      console.error(JSON.stringify({ event: 'admin_request_failed', code: 'UNAVAILABLE', requestId }));
      response = error(503, 'UNAVAILABLE', 'Dịch vụ tạm thời không khả dụng.');
    }
  }
  const secured = new Response(request.method === 'HEAD' ? null : response.body, response);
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
  const staffId = params.get('staffId') ?? undefined;
  if (page === null || !isBillStatus(status) || (staffId !== undefined && !idPattern.test(staffId))) return null;
  return { ...page, status, staffId };
}

function isBillStatus(status: string | undefined): status is BillFilter['status'] {
  return status === undefined || status === 'all' || status === 'pending' || status === 'approved';
}
