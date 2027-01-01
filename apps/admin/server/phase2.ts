import type { AdminDatabase, AdminRepository } from './d1.ts';
import { ApiProblem, idPattern, invalid, isDate, jsonBody, keyPattern, missing, requestKey } from './http.ts';
import { handleBillImage } from './images.ts';
import type { BillImageReaders, BillImageStore } from './images.ts';
import { AdminMutations, rateLimitWrite } from './mutations.ts';
import { MAX_BILL_IMAGES } from '../shared/bill-images.ts';

export interface Phase2Options {
  phase2?: boolean;
  images?: BillImageStore;
  imageReaders?: BillImageReaders;
  now?: () => Date;
}

const vietnamClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const appointmentFields = ['appointmentDate', 'appointmentTime', 'source', 'depositVnd'];
const appointmentEditFields = [...appointmentFields, 'fullName', 'phoneRaw'];
const appointmentSources = ['ads', 'organic', 'walk_in'] as const;
const paymentMethods = ['cash', 'bank_transfer'] as const;

export function date(value: unknown, field: string) {
  if (typeof value !== 'string' || !isDate(value)) invalid(field);
  return value;
}

function time(value: unknown) {
  if (typeof value !== 'string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) invalid('appointmentTime');
  return value;
}

export function integer(value: unknown, field: string, min: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) invalid(field);
  return value;
}

export function string(value: unknown, field: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) invalid(field);
  return value.trim();
}

function optionalReason(value: unknown) {
  if (value === undefined || value === null) return 'Không ghi lý do';
  if (typeof value !== 'string' || value.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    invalid('reason');
  }
  return value.trim() || 'Không ghi lý do';
}

function appointmentPhone(value: unknown) {
  return typeof value === 'string' && value.length <= 32 && !value.trim()
    ? '' : string(value, 'phoneRaw', 32);
}

function id(value: unknown, field: string) {
  if (typeof value !== 'string' || !idPattern.test(value)) invalid(field);
  return value;
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) invalid(field);
  return found;
}

function uploadKeys(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_BILL_IMAGES || new Set(value).size !== value.length
      || !value.every((key) => typeof key === 'string' && keyPattern.test(key))) invalid('uploadKeys');
  return value;
}

export function allow(method: string, ...methods: string[]) {
  if (!methods.includes(method)) {
    throw new ApiProblem(405, 'METHOD_NOT_ALLOWED', 'Phương thức chưa được hỗ trợ.', undefined,
      { Allow: methods.join(', ') });
  }
}

export function data(value: unknown) {
  return Response.json({ data: value });
}

export function addDays(day: string, count: number) {
  const value = new Date(`${day}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}

export function businessClock(now: Date) {
  const parts = Object.fromEntries(vietnamClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { day: [parts.year, parts.month, parts.day].join('-'), time: [parts.hour, parts.minute].join(':') };
}

export async function handlePhase2(
  request: Request, path: string, db: AdminDatabase, repository: AdminRepository,
  actor: string, requestId: string, options: Phase2Options,
  actorRole: 'admin' | 'staff' = 'admin',
): Promise<Response | undefined> {
  const method = request.method;
  const isStaff = actorRole === 'staff';
  if (path === '/api/today') {
    allow(method, 'GET');
    const { day, time } = businessClock(options.now?.() ?? new Date());
    return data(await repository.getToday(day, time, isStaff ? actor : undefined));
  }
  if (path === '/api/staff') {
    allow(method, 'GET');
    if (isStaff) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    return data({ items: await repository.listActiveWorkers() });
  }
  const appointment = path.match(/^\/api\/appointments\/([^/]+)(\/cancel)?$/);
  const billState = path.match(/^\/api\/bills\/([^/]+)\/(approve|cancel)$/);
  const billImages = path.match(/^\/api\/bills\/([^/]+)\/images$/);
  const image = path.match(/^\/api\/bills\/([^/]+)\/images\/([^/]+)$/);
  const newAppointment = path === '/api/appointments' && method === 'POST';
  const newBill = path === '/api/bills' && method === 'POST';
  if (!newAppointment && !newBill && !appointment && !billState && !billImages && !image) return;

  const now = options.now?.() ?? new Date();
  if (image) {
    allow(method, 'GET', 'PUT');
    if (!idPattern.test(image[1]) || !idPattern.test(image[2])) missing();
    if (method === 'PUT') await rateLimitWrite(db, actor, now);
    return handleBillImage(request, db, repository, options.images, image[1], image[2], actor, requestId, now, actorRole, options.imageReaders);
  }
  if (appointment) {
    if (appointment[2]) allow(method, 'POST');
    else allow(method, 'GET', 'PATCH');
    if (!idPattern.test(appointment[1])) missing();
    if (method === 'GET') {
      const staffScope = isStaff ? { actorId: actor, maxDate: addDays(businessClock(now).day, 1) } : undefined;
      const row = await repository.getAppointment(appointment[1], { maskPhones: isStaff, staffScope });
      if (!row) missing();
      return data(row);
    }
  }
  if (billState) {
    allow(method, 'POST');
    if (!idPattern.test(billState[1])) missing();
  }
  if (billImages) {
    allow(method, 'POST');
    if (!idPattern.test(billImages[1])) missing();
  }
  if (isStaff && !newBill && !newAppointment && !billImages) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');

  await rateLimitWrite(db, actor, now);
  const mutations = new AdminMutations(db, repository, actor, requestId, requestKey(request), now);
  if (billImages) {
    const { uploadKey } = await jsonBody(request, ['uploadKey']);
    if (typeof uploadKey !== 'string' || !keyPattern.test(uploadKey)) invalid('uploadKey');
    if (!options.images) throw new ApiProblem(503, 'UNAVAILABLE', 'Chưa cấu hình kho ảnh.');
    return mutations.addBillImage(billImages[1], uploadKey, actorRole);
  }
  if (newAppointment) {
    const body = await jsonBody(request, ['fullName', 'phoneRaw', 'customerId', ...appointmentFields]);
    if (isStaff && body.customerId !== undefined) {
      throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
    }
    const phoneRaw = body.phoneRaw === undefined ? '' : appointmentPhone(body.phoneRaw);
    return mutations.createAppointment({
      fullName: string(body.fullName, 'fullName', 120), phoneRaw,
      customerId: body.customerId === undefined ? undefined : id(body.customerId, 'customerId'),
      appointmentDate: date(body.appointmentDate, 'appointmentDate'), appointmentTime: time(body.appointmentTime),
      source: body.source === undefined ? 'organic' : oneOf(body.source, 'source', appointmentSources),
      depositVnd: body.depositVnd === undefined ? 0 : integer(body.depositVnd, 'depositVnd', 0),
    }, actorRole);
  }
  if (newBill) {
    const body = await jsonBody(request, ['appointmentId', 'staffId', 'businessDate', 'totalAmountVnd', 'paymentMethod', 'uploadKeys']);
    const appointmentId = id(body.appointmentId, 'appointmentId');
    let staffId: string;
    if (isStaff) {
      if (body.staffId !== undefined && body.staffId !== actor) {
        throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
      }
      staffId = actor;
      const target = await repository.getAppointment(appointmentId);
      if (!target || target.appointmentDate > addDays(businessClock(now).day, 1)) missing();
    } else {
      staffId = id(body.staffId, 'staffId');
    }
    const keys = uploadKeys(body.uploadKeys);
    if (keys.length && !options.images) throw new ApiProblem(503, 'UNAVAILABLE', 'Chưa cấu hình kho ảnh.');
    return mutations.createBill({
      appointmentId, staffId,
      businessDate: date(body.businessDate, 'businessDate'), totalAmountVnd: integer(body.totalAmountVnd, 'totalAmountVnd', 1),
      paymentMethod: oneOf(body.paymentMethod, 'paymentMethod', paymentMethods), uploadKeys: keys,
    }, actorRole);
  }
  if (appointment) {
    const cancelling = Boolean(appointment[2]);
    const body = await jsonBody(request, cancelling ? ['revision'] : ['revision', ...appointmentEditFields]);
    const delta: Parameters<AdminMutations['changeAppointment']>[1] = {};
    if (body.revision !== undefined) delta.revision = integer(body.revision, 'revision', 1);
    if (!cancelling) {
      if (!appointmentEditFields.some((field) => body[field] !== undefined)) invalid('body');
      if (body.appointmentDate !== undefined) delta.appointmentDate = date(body.appointmentDate, 'appointmentDate');
      if (body.appointmentTime !== undefined) delta.appointmentTime = time(body.appointmentTime);
      if (body.source !== undefined) delta.source = oneOf(body.source, 'source', appointmentSources);
      if (body.depositVnd !== undefined) delta.depositVnd = integer(body.depositVnd, 'depositVnd', 0);
      if (body.fullName !== undefined) delta.fullName = string(body.fullName, 'fullName', 120);
      if (body.phoneRaw !== undefined) delta.phoneRaw = appointmentPhone(body.phoneRaw);
    }
    return mutations.changeAppointment(appointment[1], delta, cancelling);
  }
  if (billState) {
    const cancelling = billState[2] === 'cancel';
    const body = await jsonBody(request, cancelling ? ['reason'] : []);
    return mutations.changeBill(billState[1], cancelling ? optionalReason(body.reason) : undefined);
  }
}
