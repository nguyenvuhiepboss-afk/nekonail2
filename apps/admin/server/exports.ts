import type { AdminDatabase, AdminRepository, BillFilter } from './d1.ts';
import { ApiProblem, invalid } from './http.ts';
import { rateLimitWrite } from './mutations.ts';

const maxRows = 1000;

function csvLine(values: (string | number | null)[]) {
  return values.map((value) => {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    // Spreadsheet applications may interpret these prefixes as formulas, even in quoted CSV fields.
    const safe = /^\s*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',');
}

export async function exportCsv(
  kind: 'bills' | 'customers', params: URLSearchParams, filter: BillFilter, db: AdminDatabase,
  repository: AdminRepository, actor: string, requestId: string, now: Date,
) {
  if (kind === 'customers' && repository.staffScope !== null) {
    throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');
  }
  const allowed = kind === 'bills' ? ['from', 'to', 'status', 'staffId'] : ['q'];
  for (const field of params.keys()) {
    if (!allowed.includes(field) || params.getAll(field).length !== 1) invalid(field);
  }
  const q = params.get('q') ?? '';
  if (q.length > 200) invalid('q');

  await rateLimitWrite(db, actor, now);
  let headings: string[];
  let rows: (string | number | null)[][];
  if (kind === 'bills') {
    headings = ['Mã bill', 'Ngày bill', 'Tên khách', 'SĐT', 'Nhân viên', 'Trạng thái', 'Thanh toán', 'Tổng đồng'];
    rows = (await repository.exportBills(filter, maxRows)).map((item) => [
      item.billCode, item.businessDate, item.customerName, item.customerPhone,
      item.staffName, item.status, item.paymentMethod, item.totalAmountVnd,
    ]);
  } else {
    headings = ['Mã khách', 'Tên khách', 'SĐT', 'Nguồn gần nhất', 'Số lần làm', 'Tổng đồng', 'Ngày làm gần nhất'];
    const page = await repository.listCustomers(q, maxRows, null);
    if (page.nextCursor) overflow();
    rows = page.items.map((item) => [
      item.id, item.fullName, item.phoneRaw, item.latestSource, item.visitCount, item.totalVnd, item.lastVisitDate,
    ]);
  }
  if (rows.length > maxRows) overflow();

  const logged = await db.prepare(`
    INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, request_id)
    SELECT ?, id, ?, 'export', ?, ? FROM users WHERE id = ? AND role = 'admin' AND is_active = 1
    RETURNING id
  `).bind(crypto.randomUUID(), 'export.' + kind, kind, requestId, actor).first();
  if (!logged) throw new ApiProblem(403, 'FORBIDDEN', 'Tài khoản chưa được cấp quyền.');

  const csv = '\ufeff' + [csvLine(headings), ...rows.map(csvLine)].join('\r\n') + '\r\n';
  return new Response(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="' + kind + '.csv"',
  } });
}

function overflow(): never {
  throw new ApiProblem(422, 'EXPORT_TOO_LARGE', 'Bản xuất vượt 1.000 dòng. Vui lòng thu hẹp bộ lọc.');
}
