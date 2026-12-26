import { auditActions } from '../shared/audit-history.ts';
import type { AuditAction, AuditCategory, AuditHistoryEntry } from '../shared/audit-history.ts';
import { shapePage } from './d1.ts';
import type { AdminDatabase } from './d1.ts';

type HistoryRow = Omit<AuditHistoryEntry, 'changes'> & { summary: string };

function fieldValue(record: unknown, field: string) {
  if (record === null || typeof record !== 'object' || !Object.hasOwn(record, field)) return null;
  const value = (record as Record<string, unknown>)[field];
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

function toEntry({ summary, ...event }: HistoryRow): AuditHistoryEntry {
  const snapshots = JSON.parse(summary) as { before?: unknown; after?: unknown } | null;
  const changes = auditActions[event.action].fields.flatMap((field) => {
    const before = fieldValue(snapshots?.before, field);
    const after = fieldValue(snapshots?.after, field);
    return before === after ? [] : [{ field, before, after }];
  });
  return { ...event, changes };
}

export async function listAuditHistory(
  db: AdminDatabase,
  category: AuditCategory,
  limit: number,
  cursor: [string, string, string] | null,
) {
  const actions = Object.keys(auditActions).filter((key) =>
    category === 'all' || auditActions[key as AuditAction].category === category);
  const page = cursor ? 'AND (log.created_at, log.id) < (?, ?)' : '';
  const rows = await db.prepare(`
    SELECT log.id, log.action, log.created_at AS createdAt, log.entity_id AS entityId,
      log.change_summary AS summary, actor.full_name AS actorName,
      coalesce(appointment.customer_name, bill.bill_code, account.full_name, staff.full_name) AS entityLabel,
      customer.phone_normalized AS customerPhone
    FROM audit_log log
    JOIN users actor ON actor.id = log.actor_id
    LEFT JOIN appointments appointment ON log.entity_type = 'appointment' AND appointment.id = log.entity_id
    LEFT JOIN customers customer ON customer.id = appointment.customer_id
    LEFT JOIN bill_images image ON log.entity_type = 'bill_image' AND image.id = log.entity_id
    LEFT JOIN bills bill ON bill.id = CASE log.entity_type WHEN 'bill' THEN log.entity_id ELSE image.bill_id END
    LEFT JOIN users account ON log.entity_type = 'user' AND account.id = log.entity_id
    LEFT JOIN commission_history commission ON log.entity_type = 'commission' AND commission.id = log.entity_id
    LEFT JOIN users staff ON staff.id = commission.user_id
    WHERE log.action IN (${actions.map(() => '?').join(', ')}) ${page}
    ORDER BY log.created_at DESC, log.id DESC
    LIMIT ?
  `).bind(...actions, ...(cursor ? cursor.slice(1) : []), limit + 1).all<HistoryRow>();
  return shapePage(rows.results, limit, (row) => [category, row.createdAt, row.id], toEntry);
}
