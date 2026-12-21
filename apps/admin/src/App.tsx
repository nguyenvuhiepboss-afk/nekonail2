import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ApiError,
  billImageUrl,
  getBill,
  type StaffMember,
  type WorkspaceData,
} from './adminApi';
import { preparePhoto } from './billPhoto';
import Bills, {
  BillDetail,
  CreateBill,
  filterBills,
  type BillFilters,
} from './Bills';
import Calendar, { EditAppointment } from './Calendar';
import Home from './Home';
import { Icon, IconDefinitions, type IconName } from './Icons';
import {
  displayDate,
  localDay,
  localTime,
  type AppointmentDraft,
  type AppointmentRow,
  type BillDraft,
  type CustomerSummary,
  type User,
} from './model';
import Reports, { customerReportPath, CustomerHistory, reportsPath } from './Reports';
import Settings, { CreateAccount } from './Settings';
import { Dialog } from './ui';
import type { Demo } from './useDemo';
import type { AdminActions } from './useAdminActions';
import { useFormAction } from './useFormAction';
import './styles.css';

const pages = [
  { id: 'home', label: 'Hôm nay', icon: 'home' },
  { id: 'calendar', label: 'Lịch hẹn', icon: 'calendar' },
  { id: 'bills', label: 'Bill', icon: 'bill' },
  { id: 'reports', label: 'Báo cáo', icon: 'chart' },
  { id: 'settings', label: 'Cài đặt', icon: 'settings' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];
type Page = (typeof pages)[number]['id'];
const settingsPath = '/settings';

type Overlay =
  | { type: 'edit' | 'cancel' | 'createBill'; appointment: AppointmentRow }
  | { type: 'customer'; customer: CustomerSummary }
  | {
      type: 'bill';
      id: string;
      billCode?: string;
      queue: string[];
      retryPhotos?: ReadonlyMap<string, Blob>;
    }
  | { type: 'account' };

function Nav({
  current,
  desktop,
  navigate,
}: {
  current: Page;
  desktop?: boolean;
  navigate: (id: Page) => void;
}) {
  return (
    <nav
      className={desktop ? 'side-nav' : 'bottom-nav'}
      aria-label={desktop ? 'Điều hướng máy tính' : 'Điều hướng điện thoại'}
    >
      {pages.map((page) => (
        <button
          type="button"
          key={page.id}
          className={`nav-btn${current === page.id ? ' active' : ''}`}
          aria-current={current === page.id ? 'page' : undefined}
          onClick={() => navigate(page.id)}
        >
          <Icon name={page.icon} />
          <span>{page.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function Brand({ desktop }: { desktop?: boolean }) {
  return (
    <div className="brand">
      <img
        src="/admin-icons/neko-wordmark.png"
        width={520}
        height={100}
        alt="Neko Nail"
      />
      {desktop && <small>QUẢN LÝ CỬA HÀNG</small>}
    </div>
  );
}

type Session = {
  user: User;
  signal: AbortSignal;
  logout: () => void;
  revoke: (error: ApiError) => void;
};

export default function App({
  data,
  demo,
  session,
  live,
  refreshState,
  retryRefresh,
}: {
  data: WorkspaceData;
  demo?: Demo;
  session?: Session;
  live?: { actions: AdminActions; staff: StaffMember[] };
  refreshState?: 'loading' | 'failed';
  retryRefresh?: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const today = data.today?.date ?? localDay(now);
  const [page, setPage] = useState<Page>(() => {
    const { pathname } = window.location;
    if (pathname === settingsPath || pathname.startsWith(`${settingsPath}/`)) return 'settings';
    if ([reportsPath, customerReportPath].includes(pathname)) return 'reports';
    return 'home';
  });
  const [accountRevision, setAccountRevision] = useState(0);
  const [overlay, setOverlay] = useState<Overlay>();
  const [extraDays, setExtraDays] = useState<string[]>([]);
  const days = [
    ...new Set([
      ...extraDays,
      ...data.appointments
        .filter((row) => row.status === 'active')
        .map((row) => row.appointmentDate),
    ]),
  ].sort();
  const latestDay = days.at(-1) ?? today;
  const [calendarJump, setCalendarJump] = useState({
    day: latestDay,
    focus: false,
    key: 0,
  });
  const [choosingBill, setChoosingBill] = useState(false);
  const [filters, setFilters] = useState<BillFilters>({
    period: 'day',
    day: today,
    week: today,
    month: today.slice(0, 7),
    status: 'all',
    staffId: '',
  });
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const previousPage = useRef(page);
  const fallbackFocus = useRef(false);
  const staffSession = session?.user.role === 'staff' ? session : undefined;
  const staffLogout = staffSession && (
    <button className="secondary" type="button" onClick={staffSession.logout}>Đăng xuất</button>
  );
  const staff =
    live?.staff ??
    demo?.users.filter((user) => user.role === 'staff' && user.isActive) ??
    [];
  const writable = !!(demo || live);
  const billUsers = new Map<string, string>();
  for (const user of staff) {
    billUsers.set(user.id, user.fullName);
  }
  for (const bill of data.bills) {
    if (bill.staffName) billUsers.set(bill.staffId, bill.staffName);
  }
  const visibleBills = filterBills(data.bills, filters);
  const pendingIds = data.bills
    .filter((bill) => bill.status === 'pending')
    .map((bill) => bill.id);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(toastTimer.current);
    };
  }, []);
  useLayoutEffect(() => {
    const { pathname, search, hash } = window.location;
    if (page === 'settings' && (pathname !== settingsPath || search || hash)) {
      window.history.replaceState(window.history.state, '', settingsPath);
    }
    if (previousPage.current !== page) {
      if ((previousPage.current === 'settings' && pathname === settingsPath)
          || (page !== 'settings' && previousPage.current === 'reports'
            && [reportsPath, customerReportPath].includes(pathname))) {
        window.history.replaceState(window.history.state, '', '/');
      }
      if (page !== 'calendar') window.scrollTo({ top: 0, behavior: 'instant' });
      if (page !== 'calendar' || !calendarJump.focus)
        document
          .getElementById(`title-${page}`)
          ?.focus({ preventScroll: true });
      previousPage.current = page;
    }
    if (!overlay && fallbackFocus.current) {
      document.getElementById(`title-${page}`)?.focus({ preventScroll: true });
      fallbackFocus.current = false;
    }
  }, [page, calendarJump.focus, overlay]);

  function notify(message: string) {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3500);
  }

  function goCalendar({ day = latestDay, focus = false, choose = false } = {}) {
    setCalendarJump((current) => ({ day, focus, key: current.key + 1 }));
    setChoosingBill(choose);
    setPage('calendar');
  }

  function navigate(next: Page) {
    if (next === 'calendar') goCalendar();
    else setPage(next);
  }

  function showPending(id?: string) {
    setFilters((current) => ({
      ...current,
      period: 'all',
      status: 'pending',
      staffId: '',
    }));
    setPage('bills');
    if (id) setOverlay({ type: 'bill', id, queue: pendingIds });
  }

  function fromAppointment(appointment: AppointmentRow) {
    setChoosingBill(false);
    if (appointment.billId)
      setOverlay({ type: 'bill', id: appointment.billId, queue: pendingIds });
    else if (writable) setOverlay({ type: 'createBill', appointment });
  }

  function close() {
    setOverlay(undefined);
  }

  function finishAppointmentConflict(error: unknown) {
    if (!(
      error instanceof ApiError &&
      ['STATE_CHANGED', 'BILL_EXISTS'].includes(error.code ?? '')
    )) {
      return false;
    }
    fallbackFocus.current = true;
    close();
    notify('Lịch đã thay đổi. Hãy mở lại dòng lịch để kiểm tra.');
    return true;
  }

  async function addAppointment(draft: AppointmentDraft, customerId?: string) {
    if (!live) return demo?.addAppointment(draft, customerId);
    try {
      await live.actions.addAppointment({ ...draft, customerId });
    } catch (error) {
      if (!(
        error instanceof ApiError &&
        error.code === 'CUSTOMER_CONFIRM' &&
        error.customerId
      )) {
        throw error;
      }
      return (
        data.customers.find((customer) => customer.id === error.customerId) ?? {
          id: error.customerId,
          fullName: '',
          phoneRaw: draft.phoneRaw,
        }
      );
    }
  }

  function afterApproval(
    billId: string,
    queue: string[],
    bills: WorkspaceData['bills'],
  ) {
    const pending = new Set(
      bills.filter((bill) => bill.status === 'pending').map((bill) => bill.id),
    );
    const position = queue.indexOf(billId);
    const available = (id: string) => id !== billId && pending.has(id);
    const next =
      queue.slice(position + 1).find(available) ??
      queue.slice(0, position).reverse().find(available);
    if (next) setOverlay({ type: 'bill', id: next, queue });
    else {
      fallbackFocus.current = filters.status === 'pending';
      close();
    }
  }

  async function createBill(
    draft: BillDraft,
    files: File[],
    progress: (message: string) => void,
  ) {
    let savedId: string | undefined;
    let billCode: string | undefined;
    const retryPhotos = new Map<string, Blob>();
    if (live) {
      const prepared = new Map<string, Blob>();
      for (const [index, file] of files.entries()) {
        progress(`Đang chuẩn bị ảnh ${index + 1}/${files.length}…`);
        prepared.set(draft.uploadKeys[index], await preparePhoto(file));
      }
      progress('Đang lưu bill…');
      try {
        const { result } = await live.actions.addBill(draft);
        savedId = result.id;
        billCode = result.billCode;
        for (const image of result.images) {
          const blob = prepared.get(image.uploadKey);
          if (!blob || image.state === 'ready') continue;
          progress(`Đang tải ảnh ${image.sortOrder + 1}/${files.length}…`);
          try {
            await live.actions.upload(
              result.id,
              image.id,
              blob,
              image.uploadKey,
            );
          } catch (error) {
            if (error instanceof ApiError && [401, 403].includes(error.status))
              throw error;
            retryPhotos.set(image.id, blob);
          }
        }
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.code === 'BILL_EXISTS' &&
          error.billId
        ) {
          setOverlay({ type: 'bill', id: error.billId, queue: [] });
          notify('Lịch này đã có bill. Đã mở bill hiện có.');
          return;
        }
        throw error;
      }
    } else {
      savedId = demo?.addBill(draft, files);
    }
    if (!savedId) return;
    setFilters({
      period: 'day',
      day: draft.businessDate,
      week: draft.businessDate,
      month: draft.businessDate.slice(0, 7),
      status: 'all',
      staffId: '',
    });
    if (retryPhotos.size) {
      setOverlay({ type: 'bill', id: savedId, billCode, queue: [], retryPhotos });
      notify('Đã lưu bill, còn ảnh chưa tải xong.');
    } else {
      close();
      notify(
        demo
          ? 'Đã thêm bill chờ duyệt trong bản mẫu.'
          : 'Đã ghi bill chờ duyệt.',
      );
    }
    setPage('bills');
  }

  function renderOverlay() {
    if (!overlay) return null;
    if (overlay.type === 'account') {
      if (staffSession || (!demo && !live)) return null;
      return (
        <Dialog title="Tạo tài khoản" onClose={close}>
          <CreateAccount
            demo={!!demo}
            save={async (body) => {
              if (live) {
                await live.actions.addAccount(body);
                setAccountRevision((revision) => revision + 1);
              } else {
                const failure = demo?.addUser(body);
                if (failure) return failure;
              }
              close();
              notify(demo ? 'Đã tạo tài khoản trong bản mẫu.' : 'Đã cấp quyền nội bộ cho tài khoản.');
              return undefined;
            }}
          />
        </Dialog>
      );
    }
    if (overlay.type === 'customer') {
      const { customer } = overlay;
      return (
        <Dialog title={`Khách hàng · ${customer.fullName}`} onClose={close}>
          <CustomerHistory customer={customer} data={data} session={session} />
        </Dialog>
      );
    }
    if (overlay.type === 'bill') {
      const bill = data.bills.find((row) => row.id === overlay.id);
      const billCode = bill?.billCode ?? overlay.billCode;
      if (!billCode) return null;
      const queue = overlay.queue.filter((id) => pendingIds.includes(id));
      return (
        <Dialog title={`Bill ${billCode}`} onClose={close}>
          {session ? (
            <ApiBillDetail
              key={overlay.id}
              id={overlay.id}
              queue={queue}
              onMove={(id) => setOverlay({ ...overlay, id })}
              revoke={session.revoke}
              upload={live?.actions.upload}
              retryPhotos={overlay.retryPhotos}
              approve={
                live &&
                (async () => {
                  const { data: refreshed, alreadyApproved } =
                    await live.actions.approveBill(overlay.id);
                  afterApproval(overlay.id, queue, refreshed?.bills ?? data.bills);
                  notify(
                    alreadyApproved
                      ? 'Bill đã được duyệt ở phiên khác.'
                      : 'Đã duyệt bill.',
                  );
                })
              }
            />
          ) : (
            demo && bill && (
              <BillDetail
                key={bill.id}
                bill={bill}
                demo
                demoPhoto={(imageId) => ({
                  file: demo.files[imageId],
                  url: demo.imageUrl(imageId),
                })}
                queue={queue}
                onMove={(id) => setOverlay({ ...overlay, id })}
                onApprove={() => {
                  demo.approveBill(bill.id);
                  afterApproval(bill.id, queue, data.bills);
                  notify('Đã duyệt bill mẫu.');
                }}
              />
            )
          )}
        </Dialog>
      );
    }

    if (!writable) return null;
    const { appointment } = overlay;
    const name = appointment.customer.fullName;
    if (overlay.type === 'edit')
      return (
        <Dialog title={`Đổi lịch · ${name}`} onClose={close} edit>
          <EditAppointment
            appointment={appointment}
            demo={!!demo}
            onSave={async (change) => {
              if (live) {
                try {
                  await live.actions.editAppointment(appointment, change);
                } catch (error) {
                  if (!finishAppointmentConflict(error)) throw error;
                  return;
                }
              } else demo?.changeAppointment(appointment.id, change);
              close();
              goCalendar({ day: change.appointmentDate });
              notify(
                demo
                  ? 'Đã đổi lịch và cập nhật tiền cọc mẫu.'
                  : 'Đã cập nhật lịch hẹn.',
              );
            }}
          />
        </Dialog>
      );
    if (overlay.type === 'cancel')
      return (
        <Dialog title="Hủy lịch" onClose={close}>
          <p>
            Hủy lịch của <strong>{name}</strong> vào{' '}
            {displayDate(appointment.appointmentDate)} lúc{' '}
            {appointment.appointmentTime}?
          </p>
          <p className="note">
            Lịch đã hủy sẽ xuất hiện trong lịch sử khách hàng.
          </p>
          <CancelAppointment
            onCancel={async () => {
              if (live) {
                try {
                  await live.actions.cancelAppointment(appointment);
                } catch (error) {
                  if (!finishAppointmentConflict(error)) throw error;
                  return;
                }
              } else
                demo?.changeAppointment(appointment.id, {
                  status: 'cancelled',
                });
              fallbackFocus.current = true;
              close();
              notify(demo ? 'Đã hủy lịch mẫu.' : 'Đã hủy lịch.');
            }}
          />
        </Dialog>
      );
    return (
      <Dialog title={`Ghi bill · ${name}`} onClose={close}>
        <CreateBill
          appointment={appointment}
          today={today}
          staff={staff}
          demo={!!demo}
          onSave={createBill}
        />
      </Dialog>
    );
  }

  return (
    <>
      <IconDefinitions />
      <div className="app">
        <aside className="sidebar">
          <Brand desktop />
          <Nav current={page} desktop navigate={navigate} />
          <div className="sidebar-foot">
            {staffLogout ?? (demo ? (
              <>
                Bản mẫu giao diện
                <br />
                Dữ liệu minh họa
              </>
            ) : live ? (
              'Quản trị cửa hàng'
            ) : (
              'Chế độ xem đợt 1'
            ))}
          </div>
        </aside>
        <main className="main">
          <div className="topline">
            <Brand />
            {staffLogout ?? (
              <span
                className="avatar"
                role="img"
                aria-label={
                  session
                    ? `Tài khoản Quản trị: ${session.user.fullName}`
                    : 'Tài khoản quản lý mẫu'
                }
              >
                N
              </span>
            )}
          </div>
          {refreshState && (
            <div className="selection-note">
              {refreshState === 'loading' ? (
                <span role="status">Đang tải lại dữ liệu…</span>
              ) : (
                <>
                  <p role="alert">Chưa cập nhật được danh sách. Số liệu đang hiển thị có thể đã cũ.</p>
                  <button className="secondary" type="button" onClick={retryRefresh}>
                    Tải lại dữ liệu
                  </button>
                </>
              )}
            </div>
          )}
          {page === 'home' && (
            <Home
              today={today}
              localTime={localTime(now)}
              appointments={data.appointments}
              bills={data.bills}
              summary={data.today?.date === today ? data.today : undefined}
              personalRevenue={!!staffSession}
              demo={!!demo}
              showCalendar={() => goCalendar()}
              addAppointment={
                writable ? () => goCalendar({ focus: true }) : undefined
              }
              chooseBill={
                writable ? () => goCalendar({ choose: true }) : undefined
              }
              showPending={showPending}
            />
          )}
          {page === 'calendar' && (
            <Calendar
              appointments={data.appointments}
              days={days}
              today={today}
              jump={calendarJump}
              choosingBill={choosingBill}
              demo={!!demo}
              allowPhoneSearch={session?.user.role !== 'staff'}
              editing={
                writable
                  ? {
                      addDay: (day) =>
                        setExtraDays((current) =>
                          current.includes(day) ? current : [...current, day],
                        ),
                      save: addAppointment,
                      edit: (appointment) =>
                        setOverlay({ type: 'edit', appointment }),
                      cancel: (appointment) =>
                        setOverlay({ type: 'cancel', appointment }),
                      notify,
                    }
                  : undefined
              }
              bill={fromAppointment}
            />
          )}
          {page === 'bills' && (
            <Bills
              rows={visibleBills}
              filters={filters}
              setFilters={setFilters}
              users={billUsers}
              staffSession={staffSession}
              demo={!!demo}
              onCreate={
                writable ? () => goCalendar({ choose: true }) : undefined
              }
              open={(bill) =>
                setOverlay({
                  type: 'bill',
                  id: bill.id,
                  billCode: bill.billCode,
                  queue: visibleBills
                    .filter((bill) => bill.status === 'pending')
                    .map((bill) => bill.id),
                })
              }
            />
          )}
          {page === 'reports' && (
            <Reports
              data={data}
              demo={demo}
              today={today}
              session={session}
              openCustomer={(customer) => setOverlay({ type: 'customer', customer })}
            />
          )}
          {page === 'settings' && (
            <Settings
              demo={demo}
              session={session}
              actions={live?.actions}
              accountRevision={accountRevision}
              today={today}
              notify={notify}
              openAccount={() => setOverlay({ type: 'account' })}
            />
          )}
        </main>
        <Nav current={page} navigate={navigate} />
      </div>
      {renderOverlay()}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className="toast show">{toast}</div>}
      </div>
    </>
  );
}

function ApiBillDetail({
  id,
  queue,
  onMove,
  revoke,
  approve,
  upload,
  retryPhotos,
}: {
  id: string;
  queue: string[];
  onMove: (id: string) => void;
  revoke: Session['revoke'];
  approve?: () => Promise<void>;
  upload?: AdminActions['upload'];
  retryPhotos?: ReadonlyMap<string, Blob>;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<
    | { kind: 'ready'; bill: Awaited<ReturnType<typeof getBill>> }
    | { kind: 'error'; error: unknown }
  >();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getBill(id, signal).then(
      (bill) => {
        if (!signal.aborted) setResult({ kind: 'ready', bill });
      },
      (error: unknown) => {
        if (signal.aborted) return;
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          revoke(error);
        } else {
          setResult({ kind: 'error', error });
        }
      },
    );
    return () => controller.abort();
  }, [id, attempt, revoke]);

  if (!result) return <p role="status">Đang tải chi tiết bill…</p>;
  if (result.kind === 'ready') {
    return (
      <BillDetail
        bill={result.bill}
        queue={queue}
        onMove={onMove}
        onApprove={approve}
        demoPhoto={
          upload && ((imageId) => ({ url: billImageUrl(id, imageId) }))
        }
        uploadPhoto={
          upload && ((image, blob, key) => upload(id, image.id, blob, key))
        }
        retryPhotos={retryPhotos}
      />
    );
  }

  const error = result.error;
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <>
      <p role="alert">
        {missing
          ? 'Bill này không còn khả dụng.'
          : 'Chưa tải được chi tiết bill.'}
      </p>
      {error instanceof ApiError && error.requestId && (
        <p className="note">Mã yêu cầu {error.requestId}</p>
      )}
      {!missing && (
        <button
          className="secondary"
          type="button"
          onClick={() => {
            setResult(undefined);
            setAttempt((value) => value + 1);
          }}
        >
          Thử lại
        </button>
      )}
    </>
  );
}

function CancelAppointment({ onCancel }: { onCancel: () => Promise<void> }) {
  const action = useFormAction();
  return (
    <div aria-busy={action.busy}>
      {action.error && (
        <p className="form-error" role="alert">
          {action.error}
        </p>
      )}
      <button
        className="primary full"
        type="button"
        disabled={action.busy}
        onClick={() => void action.run(onCancel)}
      >
        {action.busy ? 'Đang hủy lịch…' : 'Xác nhận hủy lịch'}
      </button>
    </div>
  );
}
