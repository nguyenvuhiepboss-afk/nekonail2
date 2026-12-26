import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import App, { Brand } from './App';
import {
  ApiError,
  getFirstAppointmentPage,
  getSessionUser,
  getStaff,
  getWorkspace,
  revokeAdminSession,
  type StaffMember,
  type WorkspaceData,
} from './adminApi';
import type { AppointmentRow, BillRow, User } from './model';
import { localDay } from './model';
import { useAdminActions } from './useAdminActions';

type Status =
  | { kind: 'loading' | 'signingOut' | 'logoutFailed' }
  | {
      kind: 'ready';
      user: User;
      data: WorkspaceData;
      staff?: StaffMember[];
      signal: AbortSignal;
      complete: boolean;
      refreshState?: 'loading' | 'failed';
    }
  | { kind: 'error'; error: unknown };

export default function AccessWorkspace() {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const request = useRef<AbortController>(null);
  const currentUser = useRef<string | undefined>(undefined);
  const hasOpened = useRef(false);
  const sessionHeading = useRef<HTMLHeadingElement>(null);
  const phase2 = useRef(false);
  const isAdmin = useRef(false);
  const refreshRequest = useRef(0);

  const revoke = useCallback((error: ApiError) => {
    request.current?.abort();
    setStatus({ kind: 'error', error });
  }, []);

  const refresh = useCallback(async () => {
    const signal = request.current!.signal;
    const revision = ++refreshRequest.current;
    try {
      const [data, staff] = await Promise.all([
        getWorkspace(signal, phase2.current),
        phase2.current && isAdmin.current ? getStaff(signal) : undefined,
      ]);
      signal.throwIfAborted();
      if (revision === refreshRequest.current) {
        setStatus((current) =>
          current.kind === 'ready'
            ? {
                ...current,
                data,
                staff: isAdmin.current ? staff : [{ id: current.user.id, fullName: current.user.fullName }],
                complete: true,
                refreshState: undefined,
              }
            : current,
        );
      }
      return data;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        revoke(error);
        throw error;
      }
      if (revision === refreshRequest.current) {
        setStatus((current) =>
          current.kind === 'ready'
            ? { ...current, refreshState: 'failed' }
            : current,
        );
      }
    }
  }, [revoke]);

  function retryRefresh() {
    setStatus((current) =>
      current.kind === 'ready' ? { ...current, refreshState: 'loading' } : current,
    );
    void refresh().catch(() => {
      // The refresh has already cleared the session, or was aborted on exit.
    });
  }

  useEffect(() => {
    function load() {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      currentUser.current = undefined;
      const { signal } = controller;
      setStatus({ kind: 'loading' });
      const revision = ++refreshRequest.current;
      void (async () => {
        try {
          const [user, firstAppointments] = await Promise.all([
            getSessionUser(signal),
            getFirstAppointmentPage(signal),
          ]);
          if (signal.aborted) return;
          isAdmin.current = user.role === 'admin';
          const staff = isAdmin.current
            ? await getStaff(signal).catch((error: unknown) => {
                if (error instanceof ApiError && [404, 405].includes(error.status))
                  return undefined;
                throw error;
              })
            : [{ id: user.id, fullName: user.fullName }];
          if (signal.aborted) return;
          phase2.current = isAdmin.current ? staff !== undefined : true;
          function open(data: WorkspaceData, complete: boolean) {
            if (signal.aborted || revision !== refreshRequest.current) return;
            currentUser.current = user.id;
            hasOpened.current = true;
            setStatus({
              kind: 'ready', user, data, staff, signal, complete,
              refreshState: complete ? undefined : 'loading',
            });
          }
          if (staff || !isAdmin.current) {
            open({
              appointments: [...firstAppointments.items].reverse(),
              bills: [],
              customers: [],
            }, false);
          }
          const data = await getWorkspace(signal, phase2.current, firstAppointments);
          open(data, true);
        } catch (error) {
          if (signal.aborted || revision !== refreshRequest.current) return;
          if (currentUser.current && !(error instanceof ApiError && [401, 403].includes(error.status))) {
            setStatus((current) =>
              current.kind === 'ready' ? { ...current, refreshState: 'failed' } : current,
            );
            return;
          }
          controller.abort();
          setStatus({ kind: 'error', error });
        }
      })();
    }

    function clearWorkspace() {
      request.current?.abort();
      // Clear the workspace before the browser can retain it in history.
      flushSync(() => setStatus({ kind: 'loading' }));
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) load();
    }
    function visibilityChanged() {
      if (document.visibilityState !== 'visible') return;
      const signal = request.current?.signal;
      if (!signal || signal.aborted || !currentUser.current) return;
      void getSessionUser(signal)
        .then(async (user) => {
          if (signal.aborted) return;
          if (currentUser.current !== user.id) load();
          else if (phase2.current) await refresh();
        })
        .catch((error: unknown) => {
          if (
            !signal.aborted &&
            error instanceof ApiError &&
            [401, 403].includes(error.status)
          ) {
            revoke(error);
          }
        });
    }

    load();
    window.addEventListener('pagehide', clearWorkspace);
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      request.current?.abort();
      window.removeEventListener('pagehide', clearWorkspace);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [attempt, refresh, revoke]);

  function logout() {
    request.current?.abort();
    flushSync(() => setStatus({ kind: 'signingOut' }));
    void revokeAdminSession().then(
      () => window.location.replace('/login'),
      () => setStatus({ kind: 'logoutFailed' }),
    );
  }

  function showSavedAppointment(row: AppointmentRow, signal: AbortSignal) {
    setStatus((current) => {
      if (current.kind !== 'ready' || current.signal !== signal || signal.aborted) return current;
      const appointments = current.data.appointments
        .filter((appointment) => appointment.id !== row.id)
        .concat(row)
        .sort((a, b) =>
          a.appointmentDate.localeCompare(b.appointmentDate) ||
          a.appointmentTime.localeCompare(b.appointmentTime) ||
          a.id.localeCompare(b.id),
        );
      return { ...current, data: { ...current.data, appointments } };
    });
  }

  function showSavedBill(row: BillRow, signal: AbortSignal) {
    setStatus((current) => {
      if (current.kind !== 'ready' || current.signal !== signal || signal.aborted) return current;
      const exists = current.data.bills.some((bill) => bill.id === row.id);
      const bills = exists
        ? current.data.bills.map((bill) => (bill.id === row.id ? row : bill))
        : [row, ...current.data.bills];
      const appointments = row.status === 'cancelled'
        ? current.data.appointments.map((appointment) =>
            appointment.billId === row.id
              ? { ...appointment, billId: null, staffId: null, staffName: null }
              : appointment,
          )
        : current.data.appointments.map((appointment) =>
            appointment.id === row.appointmentId
              ? { ...appointment, billId: row.id, staffId: row.staffId, staffName: row.staffName }
              : appointment,
          );
      return { ...current, data: { ...current.data, bills, appointments } };
    });
  }

  useEffect(() => {
    if (status.kind === 'error' || status.kind === 'logoutFailed') {
      sessionHeading.current?.focus();
    }
  }, [status.kind]);

  if (status.kind === 'ready') {
    return (
      <ReadyWorkspace
        key={status.user.id}
        status={status}
        logout={logout}
        revoke={revoke}
        refresh={refresh}
        retryRefresh={retryRefresh}
        showSavedAppointment={showSavedAppointment}
        showSavedBill={showSavedBill}
      />
    );
  }

  const error = status.kind === 'error' ? status.error : undefined;
  const code = error instanceof ApiError ? error.status : undefined;
  const signedOut = code === 401;
  const denied = code === 403;
  const logoutFailed = status.kind === 'logoutFailed';
  const loading = status.kind === 'loading';
  const signingOut = status.kind === 'signingOut';
  return (
    <main className="session-main">
      <Brand />
      <div className="card pad session-card">
        <h1 ref={sessionHeading} tabIndex={-1}>
          {loading
            ? 'Đang mở Neko Nail'
            : signingOut
              ? 'Đang đăng xuất'
              : signedOut
                ? 'Cần đăng nhập'
                : denied
                  ? 'Tài khoản bị từ chối'
                  : logoutFailed
                    ? 'Chưa đăng xuất được'
                    : 'Chưa tải được dữ liệu'}
        </h1>
        {loading ? (
          <p role="status">Đang kiểm tra phiên và tải lịch hẹn, bill…</p>
        ) : signingOut ? (
          <p role="status">Đang thu hồi phiên đăng nhập…</p>
        ) : (
          <>
            <p role="alert">
              {signedOut
                ? hasOpened.current
                  ? 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại để tiếp tục.'
                  : 'Đăng nhập để tiếp tục.'
                : denied
                  ? 'Tài khoản hiện tại chưa được cấp quyền đang hoạt động.'
                  : logoutFailed
                    ? 'Chưa xác nhận được việc thu hồi phiên. Vui lòng thử lại.'
                    : 'Kết nối máy chủ gặp lỗi. Vui lòng thử lại.'}
            </p>
            {error instanceof ApiError && error.requestId && (
              <p className="note">Mã yêu cầu {error.requestId}</p>
            )}
            {signedOut ? (
              <a className="primary" href="/login">
                Đăng nhập
              </a>
            ) : denied || logoutFailed ? (
              <button className="primary" type="button" onClick={logout}>
                Đăng xuất
              </button>
            ) : (
              <button
                className="primary"
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Thử lại
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function ReadyWorkspace({
  status,
  logout,
  revoke,
  refresh,
  retryRefresh,
  showSavedAppointment,
  showSavedBill,
}: {
  status: Extract<Status, { kind: 'ready' }>;
  logout: () => void;
  revoke: (error: ApiError) => void;
  refresh: () => Promise<WorkspaceData | undefined>;
  retryRefresh: () => void;
  showSavedAppointment: (row: AppointmentRow, signal: AbortSignal) => void;
  showSavedBill: (row: BillRow, signal: AbortSignal) => void;
}) {
  const actions = useAdminActions({
    signal: status.signal,
    refresh,
    revoke,
    showSavedAppointment: (row) => showSavedAppointment(row, status.signal),
    showSavedBill: (row) => showSavedBill(row, status.signal),
  });
  useEffect(() => {
    const date = status.data.today?.date;
    if (!date) return;
    const timer = window.setInterval(() => {
      if (date !== localDay()) {
        void refresh().catch((error: unknown) => {
          if (error instanceof ApiError && [401, 403].includes(error.status))
            revoke(error);
        });
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [status.data.today?.date, refresh, revoke]);
  return (
    <App
      data={status.data}
      session={{ user: status.user, logout, revoke, signal: status.signal }}
      live={status.staff && { actions, staff: status.staff }}
      workspaceReady={status.complete}
      refreshState={status.refreshState}
      retryRefresh={retryRefresh}
    />
  );
}
