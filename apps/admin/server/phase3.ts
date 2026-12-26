import { normalizePhone, readCursor } from './d1.ts';
import type { AdminDatabase, AdminRepository } from './d1.ts';
import { ApiProblem, idPattern, invalid, jsonBody, missing, requestKey } from './http.ts';
import { AdminMutations, rateLimitWrite } from './mutations.ts';
import { payroll } from './payroll.ts';
import { allow, businessClock, data, date, integer, oneOf, string } from './phase2.ts';
import { hashPassword, usernamePattern, validPassword } from './password.ts';
import { listAuditHistory } from './audit-history.ts';
import { auditCategories } from '../shared/audit-history.ts';
import type { AuditCategory } from '../shared/audit-history.ts';

const newest = ['\uffff', '\uffff', '\uffff'];
const roles = ['admin', 'staff'] as const;
const adminEmailMessage = 'Cần email hợp lệ cho tài khoản quản trị.';
const emailPattern = /^[^@\s]+@[^@\s]+$/;

function invalidField(field: string, message: string): never {
  throw new ApiProblem(422, 'VALIDATION', message, { fields: { [field]: message } });
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') invalid(field);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) invalid(field);
  return trimmed;
}

function cursor(params: URLSearchParams, field: string): [string, string, string] | null {
  const input = params.get(field);
  if (input === null) return null;
  if (input.length > 2048) invalid(field);
  try {
    return readCursor(input);
  } catch {
    invalid(field);
  }
}

function listCursor(params: URLSearchParams, kind: string): string | null {
  const key = cursor(params, 'cursor');
  if (!key) return null;
  if (key[0] !== kind || key[1] !== 'id' || !idPattern.test(key[2])) invalid('cursor');
  return key[2];
}

function limit(params: URLSearchParams): number {
  const input = params.get('limit') ?? '50';
  if (!/^(?:[1-9][0-9]?|100)$/.test(input)) invalid('limit');
  return Number(input);
}

function userRole(value: unknown) {
  return oneOf(value, 'role', roles);
}

function storeTime(value: unknown, field: string) {
  if (value === undefined) return;
  if (typeof value !== 'string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) invalid(field);
  return value;
}

function period(params: URLSearchParams) {
  const from = date(params.get('from'), 'from');
  const to = date(params.get('to'), 'to');
  if (from > to) invalid('to');
  const staffId = params.get('staffId');
  if (staffId !== null && !idPattern.test(staffId)) invalid('staffId');
  return { from, to, staffId };
}

export async function handlePhase3(
  request: Request, path: string, db: AdminDatabase, repository: AdminRepository,
  actor: string, requestId: string, now: () => Date,
  actorRole: 'admin' | 'staff' = 'admin',
  passwordOptions: { minPasswordLength?: number; defaultStaffPassword?: string } = {},
): Promise<Response | undefined> {
  const method = request.method;
  const params = new URL(request.url).searchParams;
  const isStaff = actorRole === 'staff';
  if (path === '/api/audit-history') {
    allow(method, 'GET');
    if (isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    const category = params.get('category') ?? 'all';
    if (!Object.hasOwn(auditCategories, category)) invalid('category');
    const after = cursor(params, 'cursor');
    if (after && (after[0] !== category || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(after[1])
      || !idPattern.test(after[2]))) invalid('cursor');
    return data(await listAuditHistory(db, category as AuditCategory, limit(params), after));
  }
  const customerId = path.match(/^\/api\/customers\/([^/]+)$/)?.[1];
  if (path === '/api/customers') {
    allow(method, 'GET');
    if (isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    const q = params.get('q') ?? '';
    if (q.length > 200) invalid('q');
    return data(await repository.listCustomers(q, limit(params), listCursor(params, 'customers')));
  }
  if (customerId) {
    allow(method, 'GET');
    if (isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    if (!idPattern.test(customerId)) missing();
    const details = await repository.getCustomerHistory(customerId, limit(params), {
      appointments: cursor(params, 'appointmentsCursor') ?? newest,
      bills: cursor(params, 'billsCursor') ?? newest,
      cancellations: cursor(params, 'cancellationsCursor') ?? newest,
    });
    if (!details) missing();
    return data(details);
  }
  if (path === '/api/reports/revenue' || path === '/api/reports/payroll') {
    allow(method, 'GET');
    const { from, to, staffId } = period(params);
    if (isStaff && staffId !== null && staffId !== actor) {
      throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    }
    const scopedStaffId = isStaff ? actor : staffId;
    if (path.endsWith('/revenue')) return data(await repository.getRevenue(from, to, scopedStaffId ?? undefined));
    const nextMonth = new Date(from + 'T00:00:00Z');
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 0);
    const fullMonth = from.endsWith('-01') && nextMonth.toISOString().slice(0, 10) === to;
    if (from !== to && !fullMonth) invalid('to');
    return data(await payroll(db, from, to, fullMonth, scopedStaffId, limit(params), listCursor(params, 'payroll')));
  }

  const storeRoute = path === '/api/store';
  const usersRoute = path === '/api/users';
  const target = path.match(/^\/api\/users\/([^/]+)(\/(?:commissions|reset-password))?$/);
  if (!storeRoute && !usersRoute && !target) return;
  if (isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
  if (target && !idPattern.test(target[1])) missing();
  if (storeRoute) allow(method, 'GET', 'PATCH');
  else if (usersRoute) allow(method, 'GET', 'POST');
  else allow(method, target?.[2] ? 'POST' : 'PATCH');

  const current = now();
  const { day } = businessClock(current);
  if (method === 'GET') {
    if (usersRoute) return data(await repository.listUsers(day, limit(params), listCursor(params, 'users')));
    const store = await repository.getStore();
    if (!store) missing();
    return data(store);
  }

  await rateLimitWrite(db, actor, current);
  const mutations = new AdminMutations(db, repository, actor, requestId, requestKey(request), current);
  if (storeRoute) {
    const body = await jsonBody(request, ['name', 'address', 'openTime', 'closeTime']);
    if (!Object.keys(body).length) invalid('body');
    return mutations.changeStore({
      name: body.name === undefined ? undefined : string(body.name, 'name', 120),
      address: body.address === undefined ? undefined : string(body.address, 'address', 250),
      openTime: storeTime(body.openTime, 'openTime'), closeTime: storeTime(body.closeTime, 'closeTime'),
    });
  }
  if (usersRoute) {
    const body = await jsonBody(request, ['fullName', 'username', 'phoneRaw', 'email', 'role']);
    const fullName = string(body.fullName, 'fullName', 120);
    const role = userRole(body.role);
    let email: string | null = null;
    if (role === 'admin') {
      if (typeof body.email !== 'string') invalidField('email', adminEmailMessage);
      const trimmed = body.email.trim().toLowerCase();
      if (!trimmed || trimmed.length > 254 || !emailPattern.test(trimmed)) {
        invalidField('email', adminEmailMessage);
      }
      email = trimmed;
    } else {
      const rawEmail = optionalText(body.email, 'email', 254);
      if (rawEmail !== null) {
        const normalized = rawEmail.toLowerCase();
        if (!emailPattern.test(normalized)) invalid('email');
        email = normalized;
      }
    }
    const phoneRaw = optionalText(body.phoneRaw, 'phoneRaw', 32);
    let phoneNormalized: string | null = null;
    if (phoneRaw === null) {
      if (role === 'staff' && email === null) invalidField('phoneRaw', 'Nhập số điện thoại nhân viên.');
    } else {
      phoneNormalized = normalizePhone(phoneRaw);
      if (!phoneNormalized) {
        invalidField('phoneRaw', 'Nhập số điện thoại 10–11 chữ số hoặc bắt đầu bằng +84.');
      }
    }
    let initialCredential: { username: string; passwordHash: string } | undefined;
    if (role === 'staff') {
      const rawUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      if (!rawUsername) {
        invalidField('username', 'Nhập tên đăng nhập cho nhân viên.');
      }
      if (!usernamePattern.test(rawUsername)) {
        invalidField('username', 'Tên đăng nhập dài 3-64 ký tự, bắt đầu bằng chữ hoặc số, chỉ dùng chữ thường, số, dấu chấm, gạch dưới, gạch nối.');
      }
      const defaultPassword = passwordOptions.defaultStaffPassword;
      if (typeof defaultPassword !== 'string' || !defaultPassword) {
        throw new ApiProblem(503, 'DEFAULT_PASSWORD_MISSING', 'Chưa cấu hình mật khẩu mặc định nhân viên (DEFAULT_STAFF_PASSWORD).');
      }
      if (!validPassword(defaultPassword, passwordOptions.minPasswordLength)) {
        throw new ApiProblem(503, 'DEFAULT_PASSWORD_INVALID', 'Mật khẩu mặc định nhân viên chưa đủ độ dài tối thiểu.');
      }
      initialCredential = {
        username: rawUsername,
        passwordHash: await hashPassword(defaultPassword, passwordOptions.minPasswordLength),
      };
    }
    return mutations.createUser({ fullName, email, phoneRaw, phoneNormalized, role }, day, initialCredential);
  }
  if (!target) missing();
  if (target[2] === '/reset-password') {
    const body = await jsonBody(request, ['username']);
    let requestedUsername: string | undefined;
    if (body.username !== undefined) {
      const trimmed = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      if (!usernamePattern.test(trimmed)) {
        invalidField('username', 'Tên đăng nhập dài 3-64 ký tự, bắt đầu bằng chữ hoặc số, chỉ dùng chữ thường, số, dấu chấm, gạch dưới, gạch nối.');
      }
      requestedUsername = trimmed;
    }
    const defaultPassword = passwordOptions.defaultStaffPassword;
    if (typeof defaultPassword !== 'string' || !defaultPassword) {
      throw new ApiProblem(503, 'DEFAULT_PASSWORD_MISSING', 'Chưa cấu hình mật khẩu mặc định nhân viên (DEFAULT_STAFF_PASSWORD).');
    }
    if (!validPassword(defaultPassword, passwordOptions.minPasswordLength)) {
      throw new ApiProblem(503, 'DEFAULT_PASSWORD_INVALID', 'Mật khẩu mặc định nhân viên chưa đủ độ dài tối thiểu.');
    }
    const passwordHash = await hashPassword(defaultPassword, passwordOptions.minPasswordLength);
    return mutations.resetStaffPassword(target[1], passwordHash, day, requestedUsername);
  }
  if (target[2] === '/commissions') {
    const body = await jsonBody(request, ['rateBp', 'effectiveFrom']);
    const rate = integer(body.rateBp, 'rateBp', 0);
    if (rate > 10_000 || rate % 50) invalid('rateBp');
    // Keep the date check in the transaction so retries of a previous day's accepted edit still succeed.
    return mutations.createCommission(target[1], rate, date(body.effectiveFrom, 'effectiveFrom'), day);
  }
  const body = await jsonBody(request, ['role', 'isActive']);
  if (!Object.keys(body).length) invalid('body');
  if (body.isActive !== undefined && typeof body.isActive !== 'boolean') invalid('isActive');
  return mutations.changeUser(target[1], {
    role: body.role === undefined ? undefined : userRole(body.role), isActive: body.isActive,
  }, day);
}
