import { integerTotal, resolveStaffScope, shapePage } from './d1.ts';
import type { AdminDatabase, AdminRepositoryOptions } from './d1.ts';

export async function payroll(
  db: AdminDatabase, from: string, to: string, monthly: boolean, staffId: string | null,
  limit: number, afterId: string | null, viewer: AdminRepositoryOptions = {},
) {
  const scope = resolveStaffScope(viewer);
  // Split before multiplying so each positive bill rounds exactly using SQLite integer arithmetic.
  const rows = `
    WITH approved AS (
      SELECT b.staff_id, b.business_date, b.total_amount_vnd, coalesce((
        SELECT rate_bp FROM commission_history
        WHERE user_id = b.staff_id AND effective_from <= b.business_date
        ORDER BY effective_from DESC LIMIT 1
      ), 0) AS rate
      FROM bills b WHERE b.status = 'approved' AND b.business_date BETWEEN ?1 AND ?2
        AND (?3 IS NULL OR b.staff_id = ?3)
        AND (?5 IS NULL OR b.staff_id = ?5)
    ), earnings AS (
      SELECT staff_id, count(*) AS billCount,
        sum((total_amount_vnd / 10000) * rate + ((total_amount_vnd % 10000) * rate + 5000) / 10000) AS commission
      FROM approved GROUP BY staff_id
    ), workdays AS (
      SELECT DISTINCT staff_id, business_date FROM approved
    ), daily_base AS (
      SELECT d.staff_id, sum(coalesce((
        SELECT CASE WHEN s.basis = 'day' THEN s.amount_vnd ELSE 0 END FROM salary_history s
        WHERE s.staff_id = d.staff_id AND s.effective_from <= d.business_date
        ORDER BY s.effective_from DESC LIMIT 1
      ), 0)) AS base
      FROM workdays d GROUP BY d.staff_id
    ), penalties AS (
      SELECT staff_id, sum(amount_vnd) AS penalty FROM payroll_adjustments
      WHERE adjustment_date BETWEEN ?1 AND ?2 AND kind = 'penalty'
        AND (?3 IS NULL OR staff_id = ?3)
        AND (?5 IS NULL OR staff_id = ?5)
      GROUP BY staff_id
    ), payroll_rows AS (
      SELECT u.id, u.full_name AS staffName, coalesce((
        SELECT rate_bp FROM commission_history WHERE user_id = u.id AND effective_from <= ?2
        ORDER BY effective_from DESC LIMIT 1
      ), 0) AS rateBp, coalesce(e.billCount, 0) AS billCount,
        coalesce(CASE WHEN ?4 = 1 AND s.basis = 'month' THEN s.amount_vnd ELSE d.base END, 0) AS base,
        coalesce(e.commission, 0) AS commission, coalesce(p.penalty, 0) AS penalty
      FROM users u
      LEFT JOIN earnings e ON e.staff_id = u.id
      LEFT JOIN daily_base d ON d.staff_id = u.id
      LEFT JOIN penalties p ON p.staff_id = u.id
      LEFT JOIN salary_history s ON s.id = (
        SELECT id FROM salary_history WHERE staff_id = u.id AND effective_from <= ?2
        ORDER BY effective_from DESC LIMIT 1
      )
      WHERE u.is_service_account = 0
        AND (?3 IS NULL OR u.id = ?3)
        AND (?5 IS NULL OR u.id = ?5)
        AND ((u.role = 'staff' AND u.is_active = 1) OR e.staff_id IS NOT NULL
          OR p.staff_id IS NOT NULL OR (?4 = 1 AND s.basis = 'month' AND u.is_active = 1))
    )
  `;
  type Totals = { billCount: number; netVnd: string };
  type PayrollRow = Totals & { id: string; staffName: string; rateBp: number;
    baseVnd: string; commissionVnd: string; penaltyVnd: string };
  const values = [from, to, staffId, Number(monthly), scope] as const;
  const [page, totals] = await db.batch<PayrollRow | Totals>([
    db.prepare(rows + `
      SELECT id, staffName, rateBp, billCount, CAST(base AS TEXT) AS baseVnd,
        CAST(commission AS TEXT) AS commissionVnd, CAST(penalty AS TEXT) AS penaltyVnd,
        CAST(base + commission - penalty AS TEXT) AS netVnd
      FROM payroll_rows WHERE (?6 IS NULL OR id < ?6) ORDER BY id DESC LIMIT ?7
    `).bind(...values, afterId, limit + 1),
    db.prepare(rows + `
      SELECT coalesce(sum(billCount), 0) AS billCount,
        CAST(coalesce(sum(base + commission - penalty), 0) AS TEXT) AS netVnd FROM payroll_rows
    `).bind(...values),
  ]);
  const total = totals.results[0];
  return {
    ...shapePage(page.results as PayrollRow[], limit, (row) => ['payroll', 'id', row.id],
      (row) => ({
        ...row, staffId: row.id, baseVnd: integerTotal(row.baseVnd),
        commissionVnd: integerTotal(row.commissionVnd), penaltyVnd: integerTotal(row.penaltyVnd),
        netVnd: integerTotal(row.netVnd),
      })),
    billCount: total.billCount,
    netVnd: integerTotal(total.netVnd),
  };
}
