import { useCallback, useRef, useState } from 'react';
import { getBills, type StaffMember } from './adminApi';
import { preparePhoto, validatePhoto } from './billPhoto';
import { Icon } from './Icons';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import {
  billDate,
  billStatuses,
  dateRange,
  displayDate,
  inRange,
  localTime,
  money,
  payments,
  type AppointmentRow,
  type BillDraft,
  type BillImage,
  type BillRow,
  type Payment,
  type Period,
} from './model';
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
import { MAX_BILL_IMAGES } from '../shared/bill-images';

export type BillFilters = {
  period: Period;
  day: string;
  week: string;
  month: string;
  status: 'all' | 'pending' | 'approved' | 'cancelled';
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
  cancelled: billStatuses.cancelled,
} as const;
export const filterRange = (filters: BillFilters) =>
  dateRange(
    filters.period,
    filters.period === 'all' ? '' : filters[filters.period],
  );
export function filterBills(rows: BillRow[], filters: BillFilters) {
  const range = filterRange(filters);
  return rows.filter((bill) => {
    const statusMatch =
      filters.status === 'all'
        ? bill.status !== 'cancelled'
        : filters.status === bill.status;
    return (
      statusMatch &&
      (!filters.staffId || filters.staffId === bill.staffId) &&
      inRange(bill.businessDate, range)
    );
  });
}

function formatCancelledAt(timestamp: string) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  return `${day}, ${localTime(date)}`;
}

function BillList({
  rows,
  cancelledView,
  open,
}: {
  rows: BillRow[];
  cancelledView: boolean;
  open: (id: string, billCode?: string) => void;
}) {
  return (
    <>
      <div className="card pad bill-summary">
        <small>{cancelledView ? 'Tổng bill đã hủy đang xem' : 'Tổng bill đang xem'}</small>
        <div className="row" aria-live="polite">
          <strong>
            {money(rows.reduce((sum, bill) => sum + bill.totalAmountVnd, 0))}
          </strong>
          <span className="pill">{rows.length} bill</span>
        </div>
      </div>
      <div className="list">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className="card bill-card"
            onClick={() => open(row.id, row.billCode)}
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
                {row.status === 'cancelled' && (
                  <small className="bill-cancel-reason">
                    Lý do hủy: {row.cancelReason || 'Không ghi lý do'}
                  </small>
                )}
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
    </>
  );
}

export default function Bills({
  filters,
  setFilters,
  rows,
  users,
  demo,
  isStaff = false,
  session,
  onCreate,
  open,
}: {
  filters: BillFilters;
  setFilters: (filters: BillFilters) => void;
  rows: BillRow[];
  users: ReadonlyMap<string, string>;
  demo: boolean;
  isStaff?: boolean;
  session?: AdminReadSession;
  onCreate?: () => void;
  open: (id: string, billCode?: string) => void;
}) {
  const range = filterRange(filters);
  const { period, status, staffId } = filters;
  const from = range?.[0];
  const to = range?.[1];
  const scopedStaffId = !isStaff && staffId ? staffId : undefined;
  const cancelledView = status === 'cancelled';
  const loadCancelled = useCallback(
    (signal: AbortSignal) =>
      getBills({ status: 'cancelled', from, to, staffId: scopedStaffId }, signal),
    [from, to, scopedStaffId],
  );
  return (
    <section
      className="page active"
      id="page-bills"
      aria-labelledby="title-bills"
    >
      <Heading
        kicker="Giao dịch"
        title={isStaff ? 'Bill của tôi' : 'Bill khách hàng'}
        subtitle={
          isStaff
            ? 'Bill đã duyệt, chờ duyệt và đã hủy của bạn'
            : 'Số tiền, trạng thái duyệt và bill đã hủy'
        }
        id="title-bills"
        demo={demo}
      />
      {onCreate && (
        <button className="primary full" type="button" onClick={onCreate}>
          <Icon name="plus" />
          Ghi bill mới
        </button>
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
        {!isStaff && (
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
      {cancelledView && session ? (
        <Phase3Query load={loadCancelled} session={session}>
          {(cancelledRows) => (
            <BillList rows={cancelledRows} cancelledView open={open} />
          )}
        </Phase3Query>
      ) : (
        <BillList rows={rows} cancelledView={cancelledView} open={open} />
      )}
    </section>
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
  lockedStaffId,
  demo,
  onSave,
}: {
  appointment: AppointmentRow;
  today: string;
  staff: StaffMember[];
  lockedStaffId?: string;
  demo: boolean;
  onSave: (
    draft: BillDraft,
    files: File[],
    progress: (message: string) => void,
  ) => Promise<void> | void;
}) {
  const lockedStaff = lockedStaffId
    ? staff.find((user) => user.id === lockedStaffId)?.fullName ?? 'Nhân viên hiện tại'
    : undefined;
  const [amount, setAmount] = useState('');
  const totalAmount = amountOf(amount);
  const balance = totalAmount - appointment.depositVnd;
  const [files, setFiles] = useState<File[]>([]);
  const uploadKeys = useRef<string[]>([]);
  const [progress, setProgress] = useState('');
  const action = useFormAction(['amount', 'date', 'staff', 'photos'], {
    apiFields: {
      totalAmountVnd: 'amount',
      businessDate: 'date',
      staffId: 'staff',
    },
  });
  return (
    <form
      noValidate
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;
        const fields = new FormData(form);
        if (!totalAmount) {
          action.rejectField(form, 'amount', 'Nhập tổng tiền bill lớn hơn 0.');
          return;
        }
        if (balance < 0) {
          action.rejectField(form, 'amount', 'Tổng tiền bill phải bằng hoặc lớn hơn tiền cọc.');
          return;
        }
        void action.run(() =>
          onSave(
            {
              appointmentId: appointment.id,
              staffId: lockedStaffId ?? String(fields.get('staff')),
              businessDate: String(fields.get('date')),
              totalAmountVnd: totalAmount,
              paymentMethod: fields.get('payment') as Payment,
              uploadKeys: uploadKeys.current,
            },
            files,
            setProgress,
          ),
        );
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
        {appointment.depositVnd > 0 && (
          <dl className="bill-amounts">
            <div>
              <dt>Số tiền đã cọc</dt>
              <dd>{money(appointment.depositVnd)}</dd>
            </div>
            <div>
              <dt>Tổng tiền cần thanh toán</dt>
              <dd><output>{balance >= 0 ? money(balance) : '–'}</output></dd>
            </div>
          </dl>
        )}
        <div className="card pad">
          <strong>Khách từ lịch hẹn</strong>
          <div className="row-label">
            {appointment.customer.fullName}
            {appointment.customer.phoneRaw && ` · ${appointment.customer.phoneRaw}`}
          </div>
          <small>
            {displayDate(appointment.appointmentDate)} lúc{' '}
            {appointment.appointmentTime}
          </small>
        </div>
        <div className="form-grid bill-date-payment">
          <Field label="Ngày tạo" error={action.fieldErrors.date}>
            <input name="date" type="date" defaultValue={today} required />
          </Field>
          <Field label="Thanh toán">
            <select name="payment" defaultValue="bank_transfer">
              {Object.entries(payments).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {lockedStaffId ? (
          <div className="card pad">
            <strong>Nhân viên làm</strong>
            <div className="row-label">{lockedStaff}</div>
          </div>
        ) : (
          <Field label="Nhân viên làm" error={action.fieldErrors.staff}>
            <select id="bill-staff" name="staff" required defaultValue="">
              <option value="">Chọn nhân viên</option>
              {staff.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field
          label="Ảnh trong bill"
          error={action.fieldErrors.photos}
          hint={
            demo
              ? 'Chọn ảnh để xem trước trong bản mẫu.'
              : `Tối đa ${MAX_BILL_IMAGES} ảnh JPEG, WebP hoặc PNG.`
          }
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
                if (selected.length > MAX_BILL_IMAGES) throw new Error(`Chọn tối đa ${MAX_BILL_IMAGES} ảnh.`);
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
          src={source.previewUrl ?? url}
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

type DemoPhotoSource = { file?: File; url?: string; previewUrl?: string };

export function BillDetail({
  bill,
  demoPhoto,
  queue,
  onMove,
  onApprove,
  onCancel,
  onAddPhoto,
  reservePhoto,
  uploadPhoto,
  retryPhotos,
  demo = false,
}: {
  bill: BillRow;
  demoPhoto?: (id: string) => DemoPhotoSource;
  queue: string[];
  onMove: (id: string) => void;
  onApprove?: () => Promise<void> | void;
  onCancel?: (reason: string) => Promise<void> | void;
  onAddPhoto?: (file: File, key: string) => void;
  reservePhoto?: (key: string) => Promise<BillImage>;
  uploadPhoto?: (
    image: BillImage,
    blob: Blob,
    key: string,
  ) => Promise<BillImage>;
  retryPhotos?: ReadonlyMap<string, Blob>;
  demo?: boolean;
}) {
  const [photo, setPhoto] = useState<{ url: string; index: number; unavailable?: boolean }>();
  const photoToggle = useRef<HTMLButtonElement>(null);
  const position = queue.indexOf(bill.id);
  const pending = bill.status === 'pending';
  const approval = useFormAction();
  const addingPhoto = useFormAction();
  const [selection, setSelection] = useState<{ file: File; key: string }>();
  const [addedRetries, setAddedRetries] = useState<Record<string, Blob>>({});
  const [cancelling, setCancelling] = useState(false);
  const [uploaded, setUploaded] = useState<Record<string, BillImage>>({});
  const images = bill.images.map((image) => uploaded[image.id] ?? image);
  const deposit = bill.depositVnd ?? 0;
  const balance = bill.totalAmountVnd - deposit;

  async function uploadImage(upload: NonNullable<typeof uploadPhoto>, image: BillImage, blob: Blob, key: string) {
    if (addedRetries[image.id]) addingPhoto.setError('');
    const ready = await upload(image, blob, key);
    setUploaded((current) => ({ ...current, [image.id]: ready }));
    if (addedRetries[image.id]) {
      setAddedRetries((current) => {
        const next = { ...current };
        delete next[image.id];
        return next;
      });
    }
  }

  async function addSelectedPhoto(file: File, key: string) {
    if (onAddPhoto) {
      onAddPhoto(file, key);
      setSelection(undefined);
    } else if (reservePhoto && uploadPhoto) {
      const blob = await preparePhoto(file);
      const image = await reservePhoto(key);
      setSelection(undefined);
      if (image.state === 'ready') return;
      try {
        await uploadImage(uploadPhoto, image, blob, key);
      } catch (error) {
        setAddedRetries((current) => ({ ...current, [image.id]: blob }));
        throw error;
      }
    }
  }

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
      {deposit > 0 && (
        <dl className="bill-amounts">
          <div>
            <dt>Số tiền đã cọc</dt>
            <dd>{money(deposit)}</dd>
          </div>
          <div>
            <dt>Số tiền khách thanh toán thêm</dt>
            <dd>{balance >= 0 ? money(balance) : '–'}</dd>
          </div>
        </dl>
      )}
      <p className="note">Thanh toán: {payments[bill.paymentMethod]}</p>
      {bill.status === 'cancelled' && (
        <div className="card pad cancel-bill-info">
          <strong>Lý do hủy bill</strong>
          <p>{bill.cancelReason || 'Không ghi lý do'}</p>
          {bill.cancelledAt && (
            <small>Đã hủy lúc {formatCancelledAt(bill.cancelledAt)}</small>
          )}
        </div>
      )}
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
                    original={addedRetries[image.id] ?? retryPhotos?.get(image.id)}
                    originalKey={image.uploadKey}
                    upload={(blob, key) => uploadImage(uploadPhoto, image, blob, key)}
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
                {photo.unavailable ? (
                  <p role="status">Ảnh kích thước lớn tạm thời không khả dụng.</p>
                ) : (
                  <img
                    src={photo.url}
                    alt={`Ảnh ${photo.index} trong bill, kích thước lớn`}
                    onError={() => setPhoto((current) =>
                      current?.url === photo.url ? { ...current, unavailable: true } : current)}
                  />
                )}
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
      {pending && (onAddPhoto || (reservePhoto && uploadPhoto)) && images.length < MAX_BILL_IMAGES && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (selection) void addingPhoto.run(() => addSelectedPhoto(selection.file, selection.key));
        }}>
          <fieldset className="form-fields bill-add-photo" aria-busy={addingPhoto.busy}
            disabled={addingPhoto.busy || approval.busy || cancelling}>
            <Field label="Chọn ảnh thêm vào bill">
              <input
                type="file"
                accept="image/jpeg,image/webp,image/png"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file) return;
                  addingPhoto.setError('');
                  try {
                    validatePhoto(file);
                    setSelection({ file, key: selection?.key ?? crypto.randomUUID() });
                  } catch (error) {
                    addingPhoto.setError(actionError(error));
                  }
                }}
              />
            </Field>
            {selection && <small className="bill-photo-name">{selection.file.name}</small>}
            <div className="appointment-actions">
              {selection && <button className="secondary" type="button" onClick={() => {
                setSelection(undefined);
                addingPhoto.setError('');
              }}>Bỏ chọn</button>}
              <button className="secondary" type="submit" disabled={!selection}>
                {addingPhoto.busy ? 'Đang thêm ảnh…' : 'Thêm ảnh'}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {addingPhoto.error && <p className="form-error" role="alert">{addingPhoto.error}</p>}
      {pending && (
        <div aria-busy={approval.busy || addingPhoto.busy}>
          {position >= 0 && (
            <nav className="bill-review-nav" aria-label="Duyệt bill liên tiếp">
              <button
                className="secondary"
                type="button"
                disabled={approval.busy || addingPhoto.busy || position === 0}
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
                disabled={approval.busy || addingPhoto.busy || position === queue.length - 1}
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
                approval.busy || addingPhoto.busy || !!selection || images.some((image) => image.state !== 'ready')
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
      {bill.status !== 'cancelled' && onCancel && (
        cancelling ? (
          <CancelBillForm
            approved={bill.status === 'approved'}
            demo={demo}
            onBack={() => setCancelling(false)}
            onConfirm={onCancel}
          />
        ) : (
          <button
            className="secondary full cancel-bill-button"
            type="button"
            disabled={approval.busy || addingPhoto.busy}
            onClick={() => setCancelling(true)}
          >
            {bill.status === 'approved' ? 'Hủy bill đã duyệt' : 'Hủy bill'}
          </button>
        )
      )}
    </>
  );
}

function CancelBillForm({
  approved,
  demo,
  onBack,
  onConfirm,
}: {
  approved: boolean;
  demo: boolean;
  onBack: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}) {
  const action = useFormAction(['reason'], {
    apiFields: { reason: 'reason' },
  });
  return (
    <form
      className="card pad cancel-bill-form"
      noValidate
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const reason = String(new FormData(form).get('reason') ?? '').trim();
        void action.run(() => onConfirm(reason));
      }}
    >
      <fieldset className="form-fields" disabled={action.busy} aria-busy={action.busy}>
        <p className="note">
          {approved
            ? 'Bill đã duyệt sau khi hủy sẽ không còn tính vào doanh thu và lương nhân viên.'
            : 'Bill đã hủy sẽ chuyển sang mục Bill đã hủy.'}
        </p>
        <Field label="Lý do hủy bill (không bắt buộc)" error={action.fieldErrors.reason}>
          <textarea
            name="reason"
            rows={2}
            maxLength={500}
            placeholder="Ví dụ: nhập sai số tiền hoặc lập nhầm lịch"
          />
        </Field>
        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
        <div className="appointment-actions">
          <button className="secondary" type="button" onClick={onBack}>
            Quay lại
          </button>
          <button className="primary" type="submit">
            {action.busy
              ? 'Đang hủy bill…'
              : demo
                ? 'Xác nhận hủy mẫu'
                : 'Xác nhận hủy bill'}
          </button>
        </div>
      </fieldset>
    </form>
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
      <label>
        Chọn lại đúng ảnh {index}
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
            setSelection(undefined);
            try {
              setSelection({ blob: await preparePhoto(file), name: file.name });
            } catch (error) {
              setError(
                error instanceof Error ? error.message : 'Không đọc được ảnh.',
              );
            } finally {
              setBusy(false);
              active.current = false;
            }
          }}
        />
      </label>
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
