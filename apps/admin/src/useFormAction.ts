import { useRef, useState, type FormEvent } from 'react';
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

export function useFormAction(
  fieldNames: readonly string[] = [],
  { apiFields = {}, errorCodes = {} }: {
    apiFields?: Record<string, string>;
    errorCodes?: Record<string, string>;
  } = {},
) {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function setFieldError(name: string, message: string) {
    setFieldErrors((current) => ({ ...current, [name]: message }));
  }

  function rejectField(form: HTMLFormElement, name: string, message: string) {
    setError('');
    setFieldError(name, message);
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLElement) control.focus();
  }

  function onChange(event: FormEvent<HTMLFormElement>) {
    const control = event.target;
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      if (fieldErrors[control.name]) setFieldError(control.name, '');
      if (error) setError('');
    }
  }

  function onInvalid(event: FormEvent<HTMLFormElement>) {
    const control = event.target;
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement) ||
        !fieldNames.includes(control.name)) return;
    event.preventDefault();
    const validity = control.validity;
    setError('');
    setFieldError(control.name,
      validity.valueMissing ? (control instanceof HTMLSelectElement ? 'Chọn một giá trị.' : 'Điền thông tin này.')
        : validity.rangeUnderflow ? `Giá trị tối thiểu là ${control.getAttribute('min')}.`
        : validity.rangeOverflow ? `Giá trị tối đa là ${control.getAttribute('max')}.`
        : validity.stepMismatch ? `Nhập giá trị theo bước ${control.getAttribute('step')}.`
        : control.validationMessage,
    );
    if (event.currentTarget.querySelector('input:invalid, select:invalid') === control) {
      control.focus();
    }
  }

  async function run(work: () => Promise<void> | void) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError) {
        const entries = Object.entries(error.fields ?? {})
          .filter(([, message]) => typeof message === 'string')
          .map(([name, message]) => [apiFields[name] ?? name, message] as const);
        const field = errorCodes[error.code ?? ''];
        if (field && fieldNames.includes(field) && !entries.length) {
          setFieldError(field, actionError(error));
          return;
        }
        const matched = entries.filter(([name]) => fieldNames.includes(name));
        if (matched.length) {
          setFieldErrors(Object.fromEntries(matched));
          setError(entries.filter(([name]) => !fieldNames.includes(name))
            .map(([, message]) => message).join(' '));
          return;
        }
      }
      setError(actionError(error));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return { busy, error, fieldErrors, setError, setFieldError, rejectField, onChange, onInvalid, run };
}
