import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from './adminApi';
import { Empty } from './ui';

export type AdminReadSession = {
  signal: AbortSignal;
  revoke: (error: ApiError) => void;
};

export function Phase3Query<T>({
  load,
  session,
  missing,
  children,
}: {
  load: (signal: AbortSignal) => Promise<T>;
  session: AdminReadSession;
  missing?: ReactNode;
  children: (data: T, reload: () => void) => ReactNode;
}) {
  const { signal: sessionSignal, revoke } = session;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<
    | { load: typeof load; attempt: number; data: T }
    | { load: typeof load; attempt: number; error: unknown }
  >();
  const reload = () => setAttempt((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    if (sessionSignal.aborted) return;
    sessionSignal.addEventListener('abort', abort, { once: true });
    void load(signal).then(
      (data) => {
        if (!signal.aborted) setResult({ load, attempt, data });
      },
      (error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && [401, 403].includes(error.status))
          revoke(error);
        else setResult({ load, attempt, error });
      },
    );
    return () => {
      sessionSignal.removeEventListener('abort', abort);
      abort();
    };
  }, [load, attempt, sessionSignal, revoke]);

  if (result?.load !== load || result.attempt !== attempt)
    return <Empty><span role="status">Đang tải dữ liệu…</span></Empty>;
  if ('data' in result) return children(result.data, reload);
  if (
    missing &&
    result.error instanceof ApiError &&
    [404, 405].includes(result.error.status)
  )
    return missing;
  return (
    <div className="card pad">
      <p role="alert">Chưa tải được dữ liệu. Kiểm tra kết nối rồi thử lại.</p>
      <button className="secondary" type="button" onClick={reload}>Thử lại</button>
    </div>
  );
}
