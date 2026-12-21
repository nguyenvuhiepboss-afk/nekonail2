import { useCallback, useRef, useState } from 'react';
import { PhotoError, preparePhoto, validatePhoto } from './billPhoto';
import { getBillsPage, type StaffMember } from './adminApi';
import { Icon } from './Icons';
import {
  billDate,
  billStatuses,
  dateRange,
  displayDate,
  inRange,
  money,
  payments,
  type AppointmentRow,
  type BillDraft,
  type BillImage,
  type BillRow,
  type Payment,
  type Period,
} from './model';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import {
  amountOf,
  Empty,
  Field,
  Heading,
  MoneyInput,
  Status,
  useFileUrl,
} from './ui';
import { actionError, useFormAction } from './useFormAction';

export type BillFilters = {
  period: Period;
  day: string;
  week: string;
  month: string;
  status: 'all' | 'pending' | 'approved';
  staffId: string;
};
const periods: Record<Period, string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
  all: 'Tất cả',
};
const statuses = {
  all: 'Tất cả',
  pending: billStatuses.pending,
  approved: billStatuses.approved,
} as const;
export const filterRange = (filters: BillFilters) =>
  dateRange(
    filters.period,
    filters.period === 'all' ? '' : filters[filters.period],
  );
export function filterBills(rows: BillRow[], filters: BillFilters) {
  const range = filterRange(filters);
  return rows.filter(
    (bill) =>
      bill.status !== 'cancelled' &&
      (filters.status === 'all' || filters.status === bill.status) &&
      (!filters.staffId || filters.staffId === bill.staffId) &&
      inRange(bill.businessDate, range),
  );
}

export default function Bills({
  filters,
  setFilters,
  rows,
  users,
  staffSession,
  demo,
  onCreate,
  open,
}: {
  filters: BillFilters;
  setFilters: (filters: BillFilters) => void;
  rows: BillRow[];
  users: ReadonlyMap<string, string>;
  staffSession?: AdminReadSession;
  demo: boolean;
  onCreate?: () => void;
  open: (bill: BillRow) => void;
}) {
  const range = filterRange(filters);
  const { period, status, staffId } = filters;
  return (
    <section
      className="page active"
      id="page-bills"
      aria-labelledby="title-bills"
    >
      <Heading
        kicker="Giao dịch"
        title={staffSession ? 'Bill của tôi' : 'Bill khách hàng'}
        subtitle="Số tiền và trạng thái duyệt"
        id="title-bills"
        demo={demo}
      />
      {onCreate && (
        <button className="primary full" type="button" onClick={onCreate}>
          <Icon name="plus" />
          Ghi bill mới
        </button>
      )}
      {!staffSession && (
        <BillSummary
          totalVnd={rows.reduce((sum, bill) => sum + bill.totalAmountVnd, 0)}
          count={rows.length}
        />
      )}
      <div className="card pad bill-filter-card">
        <div className="bill-period-card">
          <div
            className="bill-period-modes"
            role="group"
            aria-label="Lọc bill theo thời gian"
          >
            {(Object.keys(periods) as Period[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={period === mode ? 'active' : ''}
                aria-pressed={period === mode}
                onClick={() => setFilters({ ...filters, period: mode })}
              >
                {periods[mode]}
              </button>
            ))}
          </div>
          {period !== 'all' && (
            <Field
              label={
                period === 'week'
                  ? 'Chọn một ngày trong tuần'
                  : period === 'month'
                    ? 'Chọn tháng'
                    : 'Chọn ngày'
              }
            >
              <input
                id="bill-period-value"
                type={period === 'month' ? 'month' : 'date'}
                value={filters[period]}
                aria-describedby={period === 'week' && range ? 'bill-period-caption' : undefined}
                onChange={(event) =>
                  setFilters({ ...filters, [period]: event.target.value })
                }
              />
            </Field>
          )}
          {period === 'all' && <small id="bill-period-caption">Mọi ngày</small>}
          {period === 'week' && range && (
            <small id="bill-period-caption">
              Từ {displayDate(range[0])} đến {displayDate(range[1])}
            </small>
          )}
        </div>
        <div className="bill-filter-label">Trạng thái</div>
        <div
          className="filters"
          role="group"
          aria-label="Lọc bill theo trạng thái"
        >
          {(Object.keys(statuses) as BillFilters['status'][]).map((value) => (
            <button
              key={value}
              type="button"
              className={`chip${value === status ? ' active' : ''}`}
              aria-pressed={value === status}
              onClick={() => setFilters({ ...filters, status: value })}
            >
              {statuses[value]}
            </button>
          ))}
        </div>
        {!staffSession && (
          <div className="bill-staff-filter">
            <Field label="Nhân viên làm">
              <select
                value={staffId}
                onChange={(event) =>
                  setFilters({ ...filters, staffId: event.target.value })
                }
              >
                <option value="">Tất cả nhân viên</option>
                {[...users].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </div>
      {!staffSession ? (
        <BillList rows={rows} open={open} />
      ) : range || period === 'all' ? (
        <StaffBillResults
          key={JSON.stringify([range, status])}
          from={range?.[0]}
          to={range?.[1]}
          status={status}
          session={staffSession}
          open={open}
        />
      ) : (
        <Empty>{period === 'month' ? 'Chọn tháng để xem bill.' : 'Chọn ngày để xem bill.'}</Empty>
      )}
    </section>
  );
}

function BillSummary({ count, totalVnd }: { count: number; totalVnd: number }) {
  return (
    <div className="card pad bill-summary">
      <small>Tổng bill đang xem</small>
      <div className="row" aria-live="polite">
        <strong>{money(totalVnd)}</strong>
        <span className="pill">{count} bill</span>
      </div>
    </div>
  );
}

function BillList({ rows, open }: { rows: BillRow[]; open: (bill: BillRow) => void }) {
  return (
    <div className="list">
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          className="card bill-card"
          onClick={() => open(row)}
        >
          <span className="bill-top">
            <span className="row-label">
              <strong>
                {row.billCode} · {row.customer.fullName}
              </strong>
              <small>{billDate(row)}</small>
              <small className="bill-staff-name">
                Nhân viên: {row.staffName}
              </small>
            </span>
            <strong className="amount">{money(row.totalAmountVnd)}</strong>
          </span>
          <span className="bill-foot">
            <span>
              {payments[row.paymentMethod]} · {row.images.length} ảnh
            </span>
            <Status status={row.status} />
          </span>
        </button>
      ))}
      {!rows.length && <Empty>Không có bill trong nhóm này</Empty>}
    </div>
  );
}

function StaffBillResults({
  from, to, status, session, open,
}: {
  from?: string;
  to?: string;
  status: BillFilters['status'];
  session: AdminReadSession;
  open: (bill: BillRow) => void;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const results = useRef<HTMLDivElement>(null);
  const cursor = cursors.at(-1);
  const load = useCallback(
    (signal: AbortSignal) => getBillsPage({ from, to, status, cursor }, signal),
    [from, to, status, cursor],
  );

  function changePage(next: string[]) {
    results.current?.focus();
    setCursors(next);
  }

  return (
    <div ref={results} tabIndex={-1} role="region" aria-label="Kết quả lọc bill">
      <Phase3Query load={load} session={session}>
        {({ items, nextCursor, count, totalVnd }) => (
          <>
            <BillSummary count={count} totalVnd={totalVnd} />
            <BillList rows={items} open={open} />
            {(cursor || nextCursor) && (
              <nav className="bill-review-nav" aria-label="Phân trang bill">
                <button className="secondary" type="button" disabled={!cursor}
                  onClick={() => changePage(cursors.slice(0, -1))}>
                  Trang trước
                </button>
                <span>Trang {cursors.length + 1}</span>
                <button className="secondary" type="button" disabled={!nextCursor}
                  onClick={() => {
                    if (nextCursor) changePage([...cursors, nextCursor]);
                  }}>
                  Trang sau
                </button>
              </nav>
            )}
          </>
        )}
      </Phase3Query>
    </div>
  );
}

function Preview({ file, position }: { file: File; position: number }) {
  const url = useFileUrl(file);
  return url ? (
    <img src={url} alt={`Xem trước ảnh ${position}`} width={76} height={76} />
  ) : null;
}

export function CreateBill({
  appointment,
  today,
  staff,
  demo,
  onSave,
}: {
  appointment: AppointmentRow;
  today: string;
  staff: StaffMember[];
  demo: boolean;
  onSave: (
    draft: BillDraft,
    files: File[],
    progress: (message: string) => void,
  ) => Promise<void> | void;
}) {
  const [amount, setAmount] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const uploadKeys = useRef<string[]>([]);
  const [progress, setProgress] = useState('');
  const action = useFormAction(['amount', 'businessDate', 'paymentMethod', 'staffId', 'photos'], {
    apiFields: { totalAmountVnd: 'amount' },
  });
  return (
    <form
      onInput={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (!amountOf(amount)) {
          action.rejectField(event.currentTarget, 'amount', 'Nhập tổng tiền bill lớn hơn 0.');
          return;
        }
        void action.run(async () => {
          try {
            await onSave(
              {
                appointmentId: appointment.id,
                staffId: String(fields.get('staffId')),
                businessDate: String(fields.get('businessDate')),
                totalAmountVnd: amountOf(amount),
                paymentMethod: fields.get('paymentMethod') as Payment,
                uploadKeys: uploadKeys.current,
              },
              files,
              setProgress,
            );
          } catch (error) {
            if (!(error instanceof PhotoError)) throw error;
            action.setFieldError('photos', error.message);
          }
        });
      }}
    >
      <fieldset
        className="form-fields"
        disabled={action.busy}
        aria-busy={action.busy}
      >
        <div className="bill-amount-first">
          <Field label="Tổng tiền bill (đ)" error={action.fieldErrors.amount}>
            <MoneyInput
              name="amount"
              digits={amount}
              onDigits={(value) => {
                setAmount(value);
                if (action.fieldErrors.amount) action.setFieldError('amount', '');
              }}
              placeholder="Nhập tổng tiền"
              required
            />
          </Field>
        </div>
        <div className="card pad">
          <strong>Khách từ lịch hẹn</strong>
          <div>
            {appointment.customer.fullName} · {appointment.customer.phoneRaw}
          </div>
          <small>
            {displayDate(appointment.appointmentDate)} lúc{' '}
            {appointment.appointmentTime}
          </small>
        </div>
        <div className="form-grid">
          <Field label="Ngày tạo" error={action.fieldErrors.businessDate}>
            <input name="businessDate" type="date" defaultValue={today} required />
          </Field>
          <Field label="Thanh toán" error={action.fieldErrors.paymentMethod}>
            <select name="paymentMethod" defaultValue="bank_transfer">
              {Object.entries(payments).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Nhân viên làm" error={action.fieldErrors.staffId}>
          <select id="bill-staff" name="staffId" required defaultValue="">
            <option value="">Chọn nhân viên</option>
            {staff.map((user) => (
              <option key={user.id} value={user.id}>
                {user.fullName}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Ảnh trong bill"
          error={action.fieldErrors.photos}
          hint={demo
            ? 'Chọn ảnh để xem trước trong bản mẫu.'
            : 'Tối đa 5 ảnh JPEG, WebP hoặc PNG.'}
        >
          <input
            name="photos"
            type="file"
            accept="image/jpeg,image/webp,image/png"
            multiple
            onChange={(event) => {
              const selected = [...(event.target.files ?? [])];
              let message = '';
              try {
                if (selected.length > 5) throw new Error('Chọn tối đa 5 ảnh.');
                selected.forEach(validatePhoto);
              } catch (error) {
                message =
                  error instanceof Error
                    ? error.message
                    : 'Không đọc được ảnh.';
              }
              event.currentTarget.setCustomValidity(message);
              setFiles(message ? [] : selected);
              uploadKeys.current = message
                ? []
                : selected.map(() => crypto.randomUUID());
              action.setFieldError('photos', message);
            }}
          />
        </Field>
        <div className="upload-preview">
          {files.map((file, index) => (
            <Preview key={index} file={file} position={index + 1} />
          ))}
        </div>
        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
        {demo && (
          <p className="note">Bill và ảnh chỉ tồn tại trong phiên xem này.</p>
        )}
        {action.busy && progress && (
          <p className="note" role="status">
            {progress}
          </p>
        )}
        <button className="primary full" type="submit">
          {action.busy ? 'Đang ghi bill…' : demo ? 'Ghi bill mẫu' : 'Ghi bill'}
        </button>
      </fieldset>
    </form>
  );
}

function BillPhoto({
  source,
  index,
  open,
}: {
  source: DemoPhotoSource;
  index: number;
  open: (src: string, index: number) => void;
}) {
  const url = useFileUrl(source.file) ?? source.url;
  const [broken, setBroken] = useState(false);
  if (!url)
    return <span className="empty-slot">Ảnh {index} không khả dụng</span>;
  return (
    <button
      type="button"
      className={broken ? 'photo-unavailable' : undefined}
      onClick={() => {
        if (broken) setBroken(false);
        else open(url, index);
      }}
      aria-label={`${broken ? 'Thử xem lại ảnh' : 'Mở ảnh bill'} ${index}`}
    >
      {broken ? (
        <span className="empty-slot">
          <span role="status">Ảnh {index} không khả dụng.</span>
          <br />
          Thử xem lại ảnh {index}
        </span>
      ) : (
        <img
          src={url}
          alt={`Ảnh ${index} trong bill`}
          width={110}
          height={100}
          loading="lazy"
          onError={() => setBroken(true)}
        />
      )}
    </button>
  );
}

type DemoPhotoSource = { file?: File; url?: string };

export function BillDetail({
  bill,
  demoPhoto,
  queue,
  onMove,
  onApprove,
  uploadPhoto,
  retryPhotos,
  demo = false,
}: {
  bill: BillRow;
  demoPhoto?: (id: string) => DemoPhotoSource;
  queue: string[];
  onMove: (id: string) => void;
  onApprove?: () => Promise<void> | void;
  uploadPhoto?: (
    image: BillImage,
    blob: Blob,
    key: string,
  ) => Promise<BillImage>;
  retryPhotos?: ReadonlyMap<string, Blob>;
  demo?: boolean;
}) {
  const [photo, setPhoto] = useState<{ url: string; index: number }>();
  const photoToggle = useRef<HTMLButtonElement>(null);
  const position = queue.indexOf(bill.id);
  const pending = bill.status === 'pending';
  const approval = useFormAction();
  const [uploaded, setUploaded] = useState<Record<string, BillImage>>({});
  const images = bill.images.map((image) => uploaded[image.id] ?? image);

  return (
    <>
      <div className="card pad">
        <div className="row">
          <div className="row-label">
            <strong>{bill.customer.fullName}</strong>
            <small>{bill.customer.phoneRaw}</small>
            <small>{billDate(bill)}</small>
            <small className="bill-staff-name">
              Nhân viên: {bill.staffName}
            </small>
          </div>
          <Status status={bill.status} />
        </div>
      </div>
      <div className="bill-total">
        <span>Tổng tiền</span>
        <strong>{money(bill.totalAmountVnd)}</strong>
      </div>
      <p className="note">Thanh toán: {payments[bill.paymentMethod]}</p>
      <h3>Ảnh trong bill</h3>
      {bill.images.length ? (
        demoPhoto ? (
          <>
            <div className="bill-images">
              {images.map((image, index) =>
                image.state === 'ready' ? (
                  <BillPhoto
                    key={image.id}
                    source={demoPhoto(image.id)}
                    index={index + 1}
                    open={(url, number) => {
                      photoToggle.current =
                        document.activeElement as HTMLButtonElement;
                      setPhoto({ url, index: number });
                    }}
                  />
                ) : uploadPhoto && pending ? (
                  <PhotoUpload
                    key={image.id}
                    index={index + 1}
                    original={retryPhotos?.get(image.id)}
                    originalKey={image.uploadKey}
                    upload={async (blob, key) => {
                      const ready = await uploadPhoto(image, blob, key);
                      setUploaded((current) => ({
                        ...current,
                        [image.id]: ready,
                      }));
                    }}
                  />
                ) : (
                  <span className="empty-slot" key={image.id}>
                    Ảnh {index + 1} chưa tải xong
                  </span>
                ),
              )}
            </div>
            {photo && (
              <div className="photo-expanded">
                <button
                  className="secondary"
                  type="button"
                  ref={(button) => button?.focus()}
                  onClick={() => {
                    setPhoto(undefined);
                    photoToggle.current?.focus();
                  }}
                >
                  Thu gọn ảnh
                </button>
                <img
                  src={photo.url}
                  alt={`Ảnh ${photo.index} trong bill, kích thước lớn`}
                />
              </div>
            )}
          </>
        ) : (
          <p className="note">
            {bill.images.length} ảnh. Xem ảnh sẽ mở khi API ảnh sẵn sàng.
          </p>
        )
      ) : (
        <p className="note">Bill này chưa có ảnh.</p>
      )}
      {pending && (
        <div aria-busy={approval.busy}>
          {position >= 0 && (
            <nav className="bill-review-nav" aria-label="Duyệt bill liên tiếp">
              <button
                className="secondary"
                type="button"
                disabled={approval.busy || position === 0}
                onClick={() => onMove(queue[position - 1])}
              >
                ← Trước
              </button>
              <span>
                {position + 1}/{queue.length} chờ duyệt
              </span>
              <button
                className="secondary"
                type="button"
                disabled={approval.busy || position === queue.length - 1}
                onClick={() => onMove(queue[position + 1])}
              >
                Tiếp →
              </button>
            </nav>
          )}
          {onApprove && (
            <button
              className="primary full approve-button"
              type="button"
              disabled={
                approval.busy || images.some((image) => image.state !== 'ready')
              }
              onClick={() => void approval.run(onApprove)}
            >
              {approval.busy
                ? 'Đang duyệt…'
                : demo
                  ? 'Duyệt bill mẫu'
                  : 'Duyệt bill'}
            </button>
          )}
          {approval.error && (
            <p className="form-error" role="alert">
              {approval.error}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function PhotoUpload({
  index,
  original,
  originalKey,
  upload,
}: {
  index: number;
  original?: Blob;
  originalKey: string;
  upload: (blob: Blob, key: string) => Promise<void>;
}) {
  const [selection, setSelection] = useState<{ blob: Blob; name: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const active = useRef(false);

  async function send() {
    const blob = selection?.blob ?? original;
    if (!blob || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      await upload(blob, originalKey);
    } catch (error) {
      setError(actionError(error));
    } finally {
      setBusy(false);
      active.current = false;
    }
  }

  return (
    <div className="empty-slot bill-photo-upload" aria-busy={busy}>
      <span>Ảnh {index} chưa tải xong</span>
      <Field label={`Chọn lại đúng ảnh ${index}`} error={fileError}>
        <input
          type="file"
          accept="image/jpeg,image/webp,image/png"
          disabled={busy}
          onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file || active.current) return;
            active.current = true;
            setBusy(true);
            setError('');
            setFileError('');
            setSelection(undefined);
            try {
              setSelection({ blob: await preparePhoto(file), name: file.name });
            } catch (error) {
              setFileError(
                error instanceof Error ? error.message : 'Không đọc được ảnh.',
              );
            } finally {
              setBusy(false);
              active.current = false;
            }
          }}
        />
      </Field>
      {selection && <small role="status">{selection.name}</small>}
      <button
        className="secondary"
        type="button"
        disabled={busy || !(selection || original)}
        onClick={() => void send()}
      >
        {busy ? 'Đang xử lý…' : `Thử tải ảnh ${index}`}
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
