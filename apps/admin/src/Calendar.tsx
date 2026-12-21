import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from './Icons';
import {
  displayDate,
  isMaskedPhone,
  matchesCustomer,
  money,
  normalizePhone,
  sources,
  type AppointmentDraft,
  type AppointmentRow,
  type Source,
} from './model';
import {
  amountOf,
  Empty,
  Field,
  Heading,
  MoneyInput,
  parseTime,
  SearchBox,
  TimeInput,
  useViewportSync,
  viewport,
} from './ui';
import { useFormAction } from './useFormAction';

interface CalendarProps {
  appointments: AppointmentRow[];
  days: string[];
  today: string;
  jump: { day: string; focus: boolean; key: number };
  choosingBill: boolean;
  demo: boolean;
  allowPhoneSearch?: boolean;
  editing?: {
    addDay: (day: string) => void;
    save: (draft: AppointmentDraft) => Promise<void> | void;
    edit: (appointment: AppointmentRow) => void;
    cancel: (appointment: AppointmentRow) => void;
    notify: (message: string) => void;
  };
  bill: (appointment: AppointmentRow) => void;
}

function revealDay(group: HTMLElement, searchHeight: number) {
  const groupTop = window.scrollY + group.getBoundingClientRect().top;
  window.scrollTo({ top: groupTop - searchHeight - 8, behavior: 'instant' });
  group.querySelector('h2')?.focus({ preventScroll: true });
}

export default function Calendar({
  appointments,
  days,
  today,
  jump,
  choosingBill,
  demo,
  allowPhoneSearch = true,
  editing,
  bill,
}: CalendarProps) {
  const [query, setQuery] = useState('');
  const [activeDay, setActiveDay] = useState(jump.day);
  const [journey, setJourney] = useState(0);
  const [keyboardEntry, setKeyboardEntry] = useState(false);
  const [showTodayButton, setShowTodayButton] = useState(false);
  const search = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const todayGroup = useRef<HTMLElement>(null);
  const timeInput = useRef<HTMLInputElement>(null);
  const newDay = useFormAction(['day']);
  const target = useRef({ day: jump.day, focus: jump.focus });
  const groups = new Map<string, AppointmentRow[]>();
  const visible = appointments.filter(
    (appointment) =>
      appointment.status === 'active' &&
      matchesCustomer(appointment.customer, query, {
        allowPhone: allowPhoneSearch,
      }),
  );
  if (!query.trim()) {
    groups.set(today, []);
    if (editing)
      for (const day of [...days, activeDay]) groups.set(day, []);
  }
  for (const row of visible) {
    const group = groups.get(row.appointmentDate) ?? [];
    group.push(row);
    groups.set(row.appointmentDate, group);
  }

  useLayoutEffect(() => {
    target.current = jump;
    setQuery('');
    setActiveDay(jump.day);
    setJourney((value) => value + 1);
  }, [jump]);
  useLayoutEffect(() => {
    const group = panel.current?.querySelector<HTMLElement>(
      `[data-day="${target.current.day}"]`,
    );
    if (!group) return;
    if (target.current.focus) {
      group.scrollIntoView({ block: 'end', behavior: 'instant' });
      timeInput.current?.focus({ preventScroll: true });
      return;
    }
    revealDay(group, search.current?.offsetHeight ?? 0);
  }, [journey]);

  useLayoutEffect(() => {
    const group = todayGroup.current;
    const searchBar = search.current;
    if (!group || !searchBar) {
      setShowTodayButton(false);
      return;
    }

    const nav = document.querySelector<HTMLElement>('.bottom-nav');
    const visualViewport = window.visualViewport;
    let frame: number | undefined;

    const update = () => {
      frame = undefined;
      const visible = viewport();
      const top = Math.max(visible.top, searchBar.getBoundingClientRect().bottom);
      const navTop = nav?.offsetHeight ? nav.getBoundingClientRect().top : Infinity;
      const bottom = Math.min(visible.top + visible.height, navTop);
      const height = bottom - top;
      const bounds = group.getBoundingClientRect();
      const distance = Math.max(bounds.top - bottom, top - bounds.bottom);
      setShowTodayButton(height > 0 && distance >= height);
    };

    function schedule() {
      frame ??= requestAnimationFrame(update);
    }

    update();
    const observer = new ResizeObserver(schedule);
    observer.observe(group);
    observer.observe(searchBar);
    if (panel.current) observer.observe(panel.current);
    if (nav) observer.observe(nav);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    visualViewport?.addEventListener('scroll', schedule);
    visualViewport?.addEventListener('resize', schedule);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      visualViewport?.removeEventListener('scroll', schedule);
      visualViewport?.removeEventListener('resize', schedule);
    };
  }, [appointments, journey, query, today]);

  function start(day: string, focus = true) {
    setQuery('');
    setActiveDay(day);
    target.current = { day, focus };
    setJourney((value) => value + 1);
  }

  function keepInlineVisible() {
    const element = document.activeElement;
    if (
      !(element instanceof HTMLElement) ||
      !element.matches('.inline-appointment input,.inline-appointment select')
    )
      return;
    const visible = viewport();
    const field = element.getBoundingClientRect();
    const headerBottom = search.current?.getBoundingClientRect().bottom ?? 0;
    const nav =
      document.querySelector('.bottom-nav')?.getBoundingClientRect().top ??
      Infinity;
    const fab =
      document.querySelector('.notes-fab')?.getBoundingClientRect().top ??
      Infinity;
    const top = Math.max(visible.top, headerBottom) + 8;
    const bottom =
      Math.min(visible.top + visible.height, nav || Infinity, fab || Infinity) -
      8;
    if (field.bottom > bottom)
      window.scrollBy({ top: field.bottom - bottom, behavior: 'instant' });
    else if (field.top < top)
      window.scrollBy({ top: field.top - top, behavior: 'instant' });
  }

  useViewportSync(keepInlineVisible);

  return (
    <section
      className="page active notes-page"
      id="page-calendar"
      aria-labelledby="title-calendar"
    >
      <Heading
        kicker="Lịch hẹn"
        title="Lịch của khách"
        subtitle={
          editing
            ? 'Ghi lịch và chọn khách để lập bill'
            : 'Lịch đang giữ và bill liên quan'
        }
        demo={demo}
        id="title-calendar"
      />
      <div
        id="appointments-panel"
        className={keyboardEntry ? 'keyboard-entry' : ''}
        ref={panel}
        onFocus={(event) => {
          if (event.target.closest('.inline-appointment')) setKeyboardEntry(true);
        }}
        onBlur={(event) => {
          if (
            !(event.relatedTarget instanceof HTMLElement) ||
            !event.relatedTarget.closest('.inline-appointment')
          )
            setKeyboardEntry(false);
        }}
      >
        <div className="calendar-search-sticky" ref={search}>
          {choosingBill && (
            <div className="selection-note" role="status">
              Chọn một khách trong lịch hẹn để ghi bill.
            </div>
          )}
          <div className="calendar-search-actions">
            <SearchBox
              label={allowPhoneSearch ? 'Tìm tên hoặc SĐT' : 'Tìm tên khách'}
              value={query}
              onChange={setQuery}
            />
            {showTodayButton && (
              <button
                className="secondary back-to-today"
                type="button"
                onClick={() => {
                  if (todayGroup.current)
                    revealDay(todayGroup.current, search.current?.offsetHeight ?? 0);
                }}
              >
                Về hôm nay
              </button>
            )}
          </div>
        </div>
        <div className="appt-days">
          {[...groups]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([day, items]) => (
              <section
                className="day-group"
                key={day}
                ref={day === today ? todayGroup : undefined}
                data-day={day}
                aria-label={`Lịch hẹn ngày ${displayDate(day)}`}
              >
                <div className="day-group-title">
                  <div>
                    <small>{day === today ? 'HÔM NAY' : 'NGÀY HẸN'}</small>
                    <h2
                      tabIndex={-1}
                      aria-current={day === today ? 'date' : undefined}
                    >
                      {displayDate(day)}
                    </h2>
                  </div>
                  <span className="pill">{items.length} lịch</span>
                </div>
                <div className="day-columns" aria-hidden="true">
                  <span>Giờ</span>
                  <span>Tên khách</span>
                  <span>SĐT</span>
                  <span>NV</span>
                </div>
                <div className="day-rows">
                  {day === today && !items.length && (
                    <p className="day-empty">Hôm nay chưa có lịch hẹn.</p>
                  )}
                  {items.map((row) => (
                    <details className="day-entry" key={row.id}>
                      <summary className="day-three-col">
                        <span>{row.appointmentTime}</span>
                        <strong title={row.customer.fullName}>
                          {row.customer.fullName}
                        </strong>
                        <span className="day-phone">
                          {row.customer.phoneRaw}
                        </span>
                        {row.staffName ? (
                          <span
                            className="staff-short"
                            aria-label={`Nhân viên ${row.staffName}`}
                            title={row.staffName}
                          >
                            {row.staffName
                              .split(/\s+/)
                              .map((name) => name[0])
                              .join('')
                              .toLocaleUpperCase('vi')}
                          </span>
                        ) : (
                          <span aria-hidden="true" />
                        )}
                      </summary>
                      <div className="day-detail">
                        <p className="day-customer">Khách: {row.customer.fullName}</p>
                        <p className="deposit-info">
                          <span>Tiền cọc</span>
                          <strong>{money(row.depositVnd)}</strong>
                        </p>
                        {editing && (
                          <div className="appointment-actions">
                            <button
                              className="secondary appointment-action"
                              type="button"
                              onClick={() => editing.edit(row)}
                              disabled={!!row.billId}
                            >
                              Sửa lịch
                            </button>
                            <button
                              className="secondary appointment-action cancel-appointment"
                              type="button"
                              onClick={() => editing.cancel(row)}
                              disabled={!!row.billId}
                            >
                              Hủy lịch
                            </button>
                          </div>
                        )}
                        {(editing || row.billId) && (
                          <button
                            className={
                              row.billId
                                ? 'select-customer'
                                : 'select-customer appointment-action'
                            }
                            type="button"
                            onClick={() => bill(row)}
                          >
                            {row.billId ? 'Xem bill' : 'Ghi bill'}
                          </button>
                        )}
                      </div>
                    </details>
                  ))}
                  {editing &&
                    (activeDay === day && !query.trim() ? (
                      <InlineAppointment
                        day={day}
                        inputRef={timeInput}
                        save={editing.save}
                        onSaved={() => {
                          start(day);
                          editing.notify(
                            demo ? 'Đã thêm lịch mẫu.' : 'Đã thêm lịch hẹn.',
                          );
                        }}
                      />
                    ) : (
                      <button
                        className="add-in-day"
                        type="button"
                        onClick={() => start(day)}
                      >
                        <Icon name="plus" />
                        Ghi lịch ngày này
                      </button>
                    ))}
                </div>
              </section>
            ))}
          {!groups.size && <Empty>Không tìm thấy lịch hẹn</Empty>}
        </div>
        {editing && (
          <>
            <form
              className="new-day-form"
              onChange={newDay.onChange}
              onInvalid={newDay.onInvalid}
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const day = String(new FormData(form).get('day'));
                editing.addDay(day);
                start(day);
                form.reset();
              }}
            >
              <Field label="Thêm ngày hẹn" error={newDay.fieldErrors.day}>
                <input
                  id="new-day"
                  name="day"
                  type="date"
                  required
                  defaultValue={today}
                />
              </Field>
              <button className="secondary" type="submit">
                Thêm ngày
              </button>
            </form>
            {demo && (
              <p className="note">
                Lịch vừa nhập chỉ hiện trong phiên xem này.
              </p>
            )}
          </>
        )}
      </div>
      {editing && (
        <button
          className="notes-fab"
          type="button"
          onClick={() => start(days.at(-1) ?? today)}
          aria-label="Ghi lịch ở ngày mới nhất"
        >
          <Icon name="plus" />
        </button>
      )}
    </section>
  );
}

function InlineAppointment({
  day,
  inputRef,
  save,
  onSaved,
}: {
  day: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  save: NonNullable<CalendarProps['editing']>['save'];
  onSaved: () => void;
}) {
  const [time, setTime] = useState('');
  const [deposit, setDeposit] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const action = useFormAction(['appointmentTime', 'fullName', 'phoneRaw', 'source', 'depositVnd']);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const data = values.get.bind(values);
    const appointmentTime = parseTime(time);
    const fullName = String(data('fullName')).trim();
    const phoneRaw = String(data('phoneRaw')).trim();
    const submittedForm = event.currentTarget;
    if (!appointmentTime) {
      action.rejectField(submittedForm, 'appointmentTime', 'Nhập giờ hợp lệ từ 00:00 đến 23:59.');
      return;
    }
    if (!fullName) {
      action.rejectField(submittedForm, 'fullName', 'Nhập tên khách.');
      return;
    }
    const masked = isMaskedPhone(phoneRaw);
    if (masked || !/^0\d{9}$/.test(normalizePhone(phoneRaw))) {
      action.rejectField(submittedForm, 'phoneRaw', masked
        ? 'Không thể lưu số điện thoại đã che. Vui lòng nhập số điện thoại đầy đủ.'
        : 'Nhập số điện thoại 10 chữ số hoặc bắt đầu bằng +84.');
      return;
    }
    const draft = {
      fullName,
      phoneRaw,
      appointmentDate: day,
      appointmentTime,
      source: data('source') as Source,
      depositVnd: amountOf(deposit),
    };
    void action.run(async () => {
      await save(draft);
      form.current?.reset();
      setTime('');
      setDeposit('');
      onSaved();
      requestAnimationFrame(() =>
        inputRef.current?.focus({ preventScroll: true }),
      );
    });
  }

  return (
    <form
      className="inline-appointment"
      ref={form}
      onSubmit={submit}
      noValidate
      onChange={action.onChange}
    >
      <fieldset
        className="form-fields"
        disabled={action.busy}
        aria-busy={action.busy}
      >
        <div className="inline-fields">
          <Field label="Giờ hẹn" error={action.fieldErrors.appointmentTime}>
            <TimeInput
              name="appointmentTime"
              inputRef={inputRef}
              value={time}
              onValue={setTime}
              placeholder="HH:MM"
              required
            />
          </Field>
          <Field label="Tên khách" error={action.fieldErrors.fullName}>
            <input name="fullName" autoComplete="off" maxLength={100} required />
          </Field>
          <Field label="Số điện thoại" error={action.fieldErrors.phoneRaw}>
            <input name="phoneRaw" type="tel" autoComplete="off" maxLength={20} required />
          </Field>
        </div>
        <div className="inline-extra">
          <Field label="Nguồn" error={action.fieldErrors.source}>
            <select name="source" defaultValue="organic">
              {Object.entries(sources).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tiền cọc (đ)" error={action.fieldErrors.depositVnd}>
            <MoneyInput
              name="depositVnd"
              digits={deposit}
              onDigits={(value) => {
                setDeposit(value);
                if (action.fieldErrors.depositVnd) action.setFieldError('depositVnd', '');
              }}
              placeholder="0"
            />
          </Field>
        </div>
        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
        <button className="inline-submit" type="submit">
          <Icon name="plus" />
          {action.busy ? 'Đang ghi lịch…' : `Ghi vào ngày ${displayDate(day)}`}
        </button>
      </fieldset>
    </form>
  );
}

export function EditAppointment({
  appointment,
  demo,
  onSave,
}: {
  appointment: AppointmentRow;
  demo: boolean;
  onSave: (
    change: Pick<
      AppointmentDraft,
      'appointmentDate' | 'appointmentTime' | 'depositVnd'
    >,
  ) => Promise<void> | void;
}) {
  const [time, setTime] = useState(appointment.appointmentTime);
  const [deposit, setDeposit] = useState(
    appointment.depositVnd
      ? String(Math.floor(appointment.depositVnd / 1000))
      : '',
  );
  const action = useFormAction(['appointmentDate', 'appointmentTime', 'depositVnd']);
  return (
    <form
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const appointmentTime = parseTime(time);
        if (!appointmentTime) {
          action.rejectField(event.currentTarget, 'appointmentTime', 'Nhập giờ hợp lệ từ 00:00 đến 23:59.');
          return;
        }
        const appointmentDate = String(
          new FormData(event.currentTarget).get('appointmentDate'),
        );
        const originalDigits = appointment.depositVnd
          ? String(Math.floor(appointment.depositVnd / 1000))
          : '';
        void action.run(() =>
          onSave({
            appointmentDate,
            appointmentTime,
            depositVnd:
              deposit === originalDigits
                ? appointment.depositVnd
                : amountOf(deposit),
          }),
        );
      }}
    >
      <fieldset
        className="form-fields"
        disabled={action.busy}
        aria-busy={action.busy}
      >
        <div className="card pad row-label">
          <strong>{appointment.customer.fullName}</strong>
          <small>{appointment.customer.phoneRaw}</small>
        </div>
        <div className="form-grid">
          <Field label="Ngày hẹn" error={action.fieldErrors.appointmentDate}>
            <input
              name="appointmentDate"
              type="date"
              defaultValue={appointment.appointmentDate}
              required
            />
          </Field>
          <Field label="Giờ hẹn" error={action.fieldErrors.appointmentTime}>
            <TimeInput
              name="appointmentTime"
              value={time}
              onValue={setTime}
              required
            />
          </Field>
        </div>
        <Field label="Số tiền cọc (đ)" error={action.fieldErrors.depositVnd}>
          <MoneyInput
            name="depositVnd"
            digits={deposit}
            onDigits={(value) => {
              setDeposit(value);
              if (action.fieldErrors.depositVnd) action.setFieldError('depositVnd', '');
            }}
            placeholder="0"
          />
        </Field>
        {demo && (
          <p className="note">Thay đổi chỉ tồn tại trong phiên xem này.</p>
        )}
        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
        <button className="primary full" type="submit">
          {action.busy ? 'Đang lưu lịch…' : demo ? 'Lưu lịch mẫu' : 'Lưu lịch'}
        </button>
      </fieldset>
    </form>
  );
}
