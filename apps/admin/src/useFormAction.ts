import { useRef, useState } from 'react';
import { ApiError } from './adminApi';
import { PhotoError } from './billPhoto';

export function actionError(error: unknown) {
  if (error instanceof PhotoError) return error.message;
  if (error instanceof ApiError) {
    const fields = Object.values(error.fields ?? {}).filter(
      (message) => typeof message === 'string',
    );
    const message = fields.length
      ? fields.join(' ')
      : error.code
        ? error.message
        : '';
    if (message) return message;
  }
  return 'Chưa xác nhận được kết quả. Kiểm tra kết nối rồi thử lại.';
}

export function useFormAction() {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(work: () => Promise<void> | void) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (error) {
      setError(actionError(error));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
