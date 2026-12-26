import { useCallback, useState } from 'react';
import {
  auditActions, auditCategories, auditFields,
  type AuditCategory, type AuditField, type AuditHistoryEntry, type AuditValue,
} from '../shared/audit-history';
import { getAuditHistory } from './adminApi';
import { displayDate, money, payments, roles, sources, timeZone } from './model';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import { Dialog, Empty, Field } from './ui';

const timestamp = new Intl.DateTimeFormat('vi-VN', {
  timeZone, dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
});
const percent = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const translations: Partial<Record<AuditField, Record<string, string>>> = {
  source: sources,
  paymentMethod: payments,
  role: roles,
  status: { active: 'Đang giữ lịch', pending: 'Chờ duyệt', approved: 'Đã duyệt', cancelled: 'Đã hủy' },
  imageState: { ready: 'Đã tải' },
  isActive: { 0: 'Đã khóa', 1: 'Đang hoạt động' },
};

function displayValue(field: AuditField, value: AuditValue | null): string {
  if (value === null) return 'Chưa có';
  if (field === 'depositVnd' || field === 'totalAmountVnd') return money(Number(value));
  if (field === 'rateBp') return percent.format(Number(value) / 100) + '%';
  if (field === 'appointmentDate' || field === 'businessDate' || field === 'effectiveFrom')
    return displayDate(String(value));
  const lookup = translations[field];
  return lookup && Object.hasOwn(lookup, value) ? lookup[value] : String(value);
}

function AuditEvent({ event }: { event: AuditHistoryEntry }) {
  const { category, label } = auditActions[event.action];
  return (
    <li className="card pad audit-event">
      <strong>{label}{event.entityLabel ? ' · ' + event.entityLabel : ''}</strong>
      {event.customerPhone && <small className="audit-reference">SĐT {event.customerPhone}</small>}
      <div className="audit-meta">
        <span>{event.actorName}</span>
        <time dateTime={event.createdAt}>{timestamp.format(new Date(event.createdAt))}</time>
      </div>
      {event.changes.length > 0 ? (
        <dl className="audit-changes">
          {event.changes.map(({ field, before, after }) => (
            <div key={field}>
              <dt>{auditFields[field]}</dt>
              <dd>
                {before !== null && (
                  <>
                    <span>{displayValue(field, before)}</span>
                    <span aria-hidden="true"> → </span>
                    <span className="sr-only"> đổi thành </span>
                  </>
                )}
                <strong>{displayValue(field, after)}</strong>
              </dd>
            </div>
          ))}
        </dl>
      ) : <small className="audit-reference">Bản ghi này chưa có chi tiết thay đổi.</small>}
      {category === 'appointment' && (
        <small className="audit-reference">Mã lịch {event.entityId}</small>
      )}
    </li>
  );
}

function AuditHistoryDialog({ session, close }: { session?: AdminReadSession; close: () => void }) {
  const [category, setCategory] = useState<AuditCategory>('all');
  const [pages, setPages] = useState<Array<string | null>>([null]);
  const cursor = pages[pages.length - 1];
  const load = useCallback((signal: AbortSignal) => getAuditHistory(category, cursor, signal), [category, cursor]);
  return (
    <Dialog title="Lịch sử chỉnh sửa" onClose={close}>
      {session ? (
        <>
          <Field label="Loại thao tác">
            <select value={category} onChange={(event) => {
              setCategory(event.target.value as AuditCategory);
              setPages([null]);
            }}>
              {Object.entries(auditCategories).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Phase3Query load={load} session={session} missing={
            <Empty>Lịch sử chỉnh sửa chưa khả dụng trong môi trường này.</Empty>
          }>
            {({ items, nextCursor }) => (
              <>
                {items.length ? (
                  <ul className="list audit-events" aria-label="Các thao tác đã ghi">
                    {items.map((event) => <AuditEvent key={event.id} event={event} />)}
                  </ul>
                ) : <Empty>Chưa có thao tác nào được ghi.</Empty>}
                {(pages.length > 1 || nextCursor) && (
                  <nav className="audit-pages" aria-label="Phân trang lịch sử">
                    <button className="secondary" type="button" disabled={pages.length === 1}
                      onClick={() => setPages((current) => current.slice(0, -1))}>Trang trước</button>
                    <span>Trang {pages.length}</span>
                    <button className="secondary" type="button" disabled={!nextCursor}
                      onClick={() => nextCursor && setPages((current) => [...current, nextCursor])}>Trang sau</button>
                  </nav>
                )}
              </>
            )}
          </Phase3Query>
        </>
      ) : <Empty>Bản dùng thử không có nhật ký máy chủ.</Empty>}
    </Dialog>
  );
}

export default function AuditHistory({ session }: { session?: AdminReadSession }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="section-head"><h2>Lịch sử chỉnh sửa</h2></div>
      <button className="secondary full" type="button" onClick={() => setOpen(true)}>
        Xem lịch sử chỉnh sửa
      </button>
      {open && <AuditHistoryDialog session={session} close={() => setOpen(false)} />}
    </>
  );
}
