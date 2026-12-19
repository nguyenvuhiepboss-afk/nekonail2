export const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
export const keyPattern = /^[A-Za-z0-9._~-]{1,128}$/;

type ErrorDetails = { fields?: Record<string, string>; customerId?: string; billId?: string };
export class ApiProblem extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ErrorDetails;
  readonly headers?: HeadersInit;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ErrorDetails,
    headers?: HeadersInit,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export function invalid(field: string): never {
  const message = 'Dữ liệu không hợp lệ.';
  throw new ApiProblem(422, 'VALIDATION', message, { fields: { [field]: message } });
}

export function missing(): never {
  throw new ApiProblem(404, 'NOT_FOUND', 'Không tìm thấy bản ghi.');
}

export function changed(billId?: string): never {
  throw new ApiProblem(409, 'STATE_CHANGED', 'Bản ghi đã thay đổi. Vui lòng tải lại.', { billId });
}

export function reused(): never {
  throw new ApiProblem(409, 'KEY_REUSED', 'Khóa yêu cầu đã dùng với nội dung khác.');
}

export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) === value;
}

export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new ApiProblem(413, 'TOO_LARGE', 'Dữ liệu gửi lên quá lớn.');
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw tooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (chunks.length === 1 && chunks[0].buffer instanceof ArrayBuffer) {
    const { buffer, byteOffset, byteLength } = chunks[0];
    return new Uint8Array(buffer, byteOffset, byteLength);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function jsonBody(request: Request, fields: string[]): Promise<Record<string, unknown>> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') invalid('body');
  const bytes = await readBody(request, 16_384);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    invalid('body');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)
     || Object.keys(body).some((field) => !fields.includes(field))) invalid('body');
  return body as Record<string, unknown>;
}

export function requestKey(request: Request): string {
  const key = request.headers.get('Idempotency-Key');
  if (!key || !keyPattern.test(key)) invalid('Idempotency-Key');
  return key;
}

export async function digest(bytes: BufferSource): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
