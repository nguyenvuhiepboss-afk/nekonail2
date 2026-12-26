import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type InputHTMLAttributes,
} from 'react';
import { Icon } from './Icons';
import { billStatuses, type BillStatus } from './model';

export function Heading({
  kicker,
  title,
  subtitle,
  id,
  demo,
}: {
  kicker: string;
  title: string;
  subtitle: string;
  id: string;
  demo: boolean;
}) {
  return (
    <>
      <div className="eyebrow">{kicker}</div>
      <div className="heading">
        <div>
          <h1 id={id} tabIndex={-1}>
            {title}
          </h1>
          <p>{subtitle}</p>
        </div>
        {demo && <span className="demo">Dữ liệu minh họa</span>}
      </div>
    </>
  );
}

export function Status({ status }: { status: BillStatus }) {
  return <span className={`status ${status}`}>{billStatuses[status]}</span>;
}

export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="search-box">
      <Icon name="search" />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function Metric({
  label,
  value,
  caption,
  featured,
}: {
  label: string;
  value: string | number;
  caption: string;
  featured?: boolean;
}) {
  return (
    <div className={`card metric${featured ? ' featured' : ''}`}>
      <div className="label">{label}</div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-slot">{children}</div>;
}

export function Field({
  label,
  children,
  error,
  hint,
}: {
  label: string;
  children: ReactElement<{
    id?: string;
    'aria-invalid'?: boolean;
    'aria-describedby'?: string;
  }>;
  error?: string;
  hint?: ReactNode;
}) {
  const generatedId = useId();
  const id = children.props.id ?? generatedId;
  const description = [
    children.props['aria-describedby'],
    hint && `${id}-hint`,
    error && `${id}-error`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        'aria-invalid': error ? true : children.props['aria-invalid'],
        'aria-describedby': description || undefined,
      })}
      {error && (
        <p className="field-error" id={`${id}-error`} role="alert">
          <strong>Lỗi:</strong> <span>{error}</span>
        </p>
      )}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function useFileUrl(file?: File) {
  const [source, setSource] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSource({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return source?.file === file ? source?.url : undefined;
}

export function viewport() {
  return {
    top: window.visualViewport?.offsetTop ?? 0,
    height: window.visualViewport?.height ?? window.innerHeight,
  };
}

export function useViewportSync(sync: () => void) {
  useLayoutEffect(() => {
    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    }
    sync();
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [sync]);
}

export function Dialog({
  title,
  children,
  onClose,
  edit = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  edit?: boolean;
}) {
  const frame = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const dialog = frame.current!;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      const target =
        previous?.isConnected && previous !== document.body
          ? previous
          : document.querySelector<HTMLElement>('.page.active h1');
      target?.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    if (sheet.current) sheet.current.scrollTop = 0;
    if (contents.current) contents.current.scrollTop = 0;
    close.current?.focus({ preventScroll: true });
  }, [title]);

  function sync() {
    const dialog = frame.current;
    if (!dialog) return;
    const visible = viewport();
    dialog.style.setProperty('--visible-height', `${visible.height}px`);
    dialog.style.setProperty('--visible-top', `${visible.top}px`);
    const fullscreen = edit && window.matchMedia('(max-width: 799px)').matches;
    const container = fullscreen ? contents.current : sheet.current;
    const active = document.activeElement;
    if (
      !(active instanceof HTMLElement) ||
      !container?.contains(active) ||
      !active.matches('input,select,textarea')
    )
      return;
    const bounds = container.getBoundingClientRect();
    const field = active.getBoundingClientRect();
    const top = Math.max(bounds.top, visible.top) + 12;
    const bottom = Math.min(bounds.bottom, visible.top + visible.height) - 12;
    if (fullscreen) container.scrollTop += field.top - top;
    else if (field.bottom > bottom)
      container.scrollTop += field.bottom - bottom;
    else if (field.top < top) container.scrollTop += field.top - top;
  }
  useViewportSync(sync);

  function requestClose() {
    if (!frame.current?.querySelector('[aria-busy="true"]')) onClose();
  }

  return (
    <dialog
      className={`modal open${edit ? ' edit-appointment-modal' : ''}`}
      ref={frame}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
      onFocus={(event) => {
        if (event.target.matches('input,select,textarea')) sync();
      }}
    >
      <div className="sheet" ref={sheet}>
        <div className="sheet-head">
          <h2 id="modal-title">{title}</h2>
          <button
            type="button"
            className="icon-btn"
            ref={close}
            aria-label="Đóng"
            onClick={requestClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div id="modal-content" ref={contents}>
          {children}
        </div>
      </div>
    </dialog>
  );
}

export function parseTime(value: string) {
  if (!/^(?:\d{3,4}|\d{2}:\d{2})$/.test(value)) return '';
  const digits = value.replace(':', '').padStart(4, '0');
  const hour = digits.slice(0, 2);
  const minute = digits.slice(2);
  return Number(hour) < 24 && Number(minute) < 60 ? `${hour}:${minute}` : '';
}

type TimeInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> & {
  value: string;
  onValue: (value: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
};
export function TimeInput({
  value,
  onValue,
  inputRef,
  ...props
}: TimeInputProps) {
  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      value={value}
      onChange={(event) => {
        const input = event.currentTarget;
        input.setCustomValidity('');
        const digits = input.value.replace(/\D/g, '').slice(0, 4);
        onValue(digits.length === 4 ? parseTime(digits) || digits : digits);
      }}
      onBlur={(event) => {
        const time = parseTime(event.currentTarget.value);
        if (time) onValue(time);
      }}
    />
  );
}

const thousandsFormat = new Intl.NumberFormat('en-US');
export const amountOf = (digits: string) => Number(digits) * 1000;
const digitsOnly = (value: string) => value.replace(/\D/g, '');
const formatPrefix = (digits: string) =>
  digits ? thousandsFormat.format(Number(digits)) : '';

type MoneyInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> & {
  digits: string;
  onDigits: (value: string) => void;
};

export function MoneyInput({ digits, onDigits, ...props }: MoneyInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const prefix = formatPrefix(digits);
  const display = digits && digits !== '0' ? `${prefix},000` : prefix;

  function edit(input: HTMLInputElement, text: string, inputType: string) {
    const rawIndex = (position: number) =>
      digitsOnly(prefix.slice(0, position)).length;
    let start = rawIndex(input.selectionStart ?? prefix.length);
    let end = rawIndex(input.selectionEnd ?? prefix.length);
    if (start === end && inputType === 'deleteContentBackward')
      start = Math.max(0, start - 1);
    if (start === end && inputType === 'deleteContentForward')
      end = Math.min(digits.length, end + 1);
    const inserted = digitsOnly(text);
    const next = (digits.slice(0, start) + inserted + digits.slice(end))
      .replace(/^0+(?=\d)/, '')
      .slice(0, 12);
    const nextPrefix = formatPrefix(next);
    const remaining = Math.max(0, digits.length - end);
    let position = nextPrefix.length;
    for (let right = remaining; position > 0 && right > 0; position--) {
      if (/\d/.test(nextPrefix[position - 1])) right--;
    }
    input.setCustomValidity('');
    input.value = next && next !== '0' ? `${nextPrefix},000` : nextPrefix;
    input.setSelectionRange(position, position);
    onDigits(next);
  }

  useLayoutEffect(() => {
    const input = ref.current!;
    function beforeInput(event: InputEvent) {
      if (!event.cancelable || event.isComposing) return;
      const { inputType, data } = event;
      const deletion =
        inputType === 'deleteContentBackward' ||
        inputType === 'deleteContentForward' ||
        inputType === 'deleteByCut';
      if (!deletion && (inputType !== 'insertText' || data === null)) return;
      event.preventDefault();
      if (deletion || /^\d+$/.test(data ?? ''))
        edit(input, data ?? '', inputType);
    }
    input.addEventListener('beforeinput', beforeInput);
    return () => input.removeEventListener('beforeinput', beforeInput);
  });
  return (
    <input
      {...props}
      ref={ref}
      type="text"
      inputMode="numeric"
      value={display}
      onPaste={(event) => {
        event.preventDefault();
        const text = event.clipboardData.getData('text').trim();
        if (/^\d[\d,]*$/.test(text))
          edit(
            event.currentTarget,
            text.endsWith(',000') ? text.slice(0, -4) : text,
            'insertText',
          );
      }}
      onFocus={(event) => {
        if (event.currentTarget.selectionStart === display.length)
          event.currentTarget.setSelectionRange(prefix.length, prefix.length);
      }}
      onChange={(event) => {
        const value = event.target.value;
        const numeric = value.endsWith(',000') ? value.slice(0, -4) : value;
        const next = digitsOnly(numeric)
          .replace(/^0+(?=\d)/, '')
          .slice(0, 12);
        onDigits(next);
        const position = formatPrefix(next).length;
        const input = event.currentTarget;
        requestAnimationFrame(() => {
          if (document.activeElement === input)
            input.setSelectionRange(position, position);
        });
      }}
    />
  );
}