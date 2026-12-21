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
  type CustomerSummary,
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
    save: (
      draft: AppointmentDraft,
      customerId?: string,
    ) => Promise<CustomerSummary | undefined> | CustomerSummary | undefined;
    edit: (appointment: AppointmentRow) => void;
    cancel: (appointment: AppointmentRow) => void;
    notify: (message: string) => void;
  };
  bill: (appointment: AppointmentRow) => void;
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
  const search = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timeInput = useRef<HTMLInputElement>(null);
  const target = useRef({ day: jump.day, focus: jump.focus });
  const groups = new Map<string, AppointmentRow[]>();
  const visible = appointments.filter(
    (appointment) =>
      appointment.status === 'active' &&
      matchesCustomer(appointment.customer, query, {
        allowPhone: allowPhoneSearch,
      }),
  );
  if (editing && !query.trim())
    for (const day of [...days, activeDay]) groups.set(day, []);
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
    const group = panel.current?.querySelector(
      `[data-day="${target.current.day}"]`,
    );
    group?.scrollIntoView({ block: 'end', behavior: 'instant' });
    if (target.current.focus) timeInput.current?.focus({ preventScroll: true });
  }, [journey]);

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
          if (
            event.target.matches(
              '.inline-appointment input,.inline-appointment select',
            )
          )
            setKeyboardEntry(true);
        }}
        onBlur={(event) => {
          if (
            !(event.relatedTarget instanceof HTMLElement) ||
            !event.relatedTarget.matches(
              '.inline-appointment input,.inline-appointment select',
            )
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
          <SearchBox
            label={allowPhoneSearch ? 'Tìm tên hoặc SĐT' : 'Tìm tên khách'}
            value={query}
            onChange={setQuery}
          />
        </div>
        <div className="appt-days">
          {[...groups]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([day, items]) => (
              <section
                className="day-group"
                key={day}
                data-day={day}
                aria-label={`Lịch hẹn ngày ${displayDate(day)}`}
              >
                <div className="day-group-title">
                  <div>
                    <small>NGÀY HẸN</small>
                    <h2>{displayDate(day)}</h2>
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
                        <p className="deposit-info">
                          <span>Tiền cọc</span>
                          <strong>{money(row.depositVnd)}</strong>
                        </p>
                        {editing && (
                          <div className="appointment-actions">
                            <button
                              className="secondary"
                              type="button"
                              onClick={() => editing.edit(row)}
                              disabled={!!row.billId}
                            >
                              Sửa lịch
                            </button>
                            <button
                              className="secondary cancel-appointment"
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
                            className="select-customer"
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
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const day = String(new FormData(form).get('day'));
                editing.addDay(day);
                start(day);
                form.reset();
              }}
            >
              <label htmlFor="new-day">Thêm ngày hẹn</label>
              <div>
                <input
                  id="new-day"
                  name="day"
                  type="date"
                  required
                  defaultValue={today}
                />
                <button className="secondary" type="submit">
                  Thêm ngày
                </button>
              </div>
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
  const [conflict, setConflict] = useState<{
    customer: CustomerSummary;
    draft: AppointmentDraft;
  }>();
  const form = useRef<HTMLFormElement>(null);
  const action = useFormAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const data = values.get.bind(values);
    const appointmentTime = parseTime(time);
    const fullName = String(data('name')).trim();
    const phoneRaw = String(data('phone')).trim();
    if (!appointmentTime) {
      inputRef.current!.setCustomValidity(
        'Nhập giờ hợp lệ từ 00:00 đến 23:59.',
      );
      inputRef.current!.reportValidity();
      return;
    }
    const nameField = event.currentTarget.elements.namedItem(
      'name',
    ) as HTMLInputElement;
    const phoneField = event.currentTarget.elements.namedItem(
      'phone',
    ) as HTMLInputElement;
    const masked = isMaskedPhone(phoneRaw);
    if (!fullName || masked || !/^0\d{9}$/.test(normalizePhone(phoneRaw))) {
      const field = fullName ? phoneField : nameField;
      field.setCustomValidity(
        !fullName
          ? 'Nhập tên khách.'
          : masked
            ? 'Không thể lưu số điện thoại đã che. Vui lòng nhập số điện thoại đầy đủ.'
            : 'Nhập số điện thoại 10 chữ số hoặc bắt đầu bằng +84.',
      );
      field.reportValidity();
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
    void persist(draft);
  }

  function persist(draft: AppointmentDraft, customerId?: string) {
    return action.run(async () => {
      const customer = await save(draft, customerId);
      if (customer) {
        setConflict({ customer, draft });
      } else {
        reset();
        // A synchronous demo save and an API response use the same focus path.
        requestAnimationFrame(() =>
          inputRef.current?.focus({ preventScroll: true }),
        );
      }
    });
  }

  function reset() {
    form.current?.reset();
    setTime('');
    setDeposit('');
    setConflict(undefined);
    onSaved();
  }

  return (
    <form
      className="inline-appointment"
      ref={form}
      onSubmit={submit}
      onInput={(event) => {
        if (event.target instanceof HTMLInputElement)
          event.target.setCustomValidity('');
        if (conflict) setConflict(undefined);
      }}
    >
      <fieldset
        className="form-fields"
        disabled={action.busy}
        aria-busy={action.busy}
      >
        <div className="inline-fields day-three-col">
          <label>
            <span className="sr-only">Giờ hẹn</span>
            <TimeInput
              inputRef={inputRef}
              value={time}
              onValue={setTime}
              placeholder="Giờ"
              required
            />
          </label>
          <label>
            <span className="sr-only">Tên khách</span>
            <input
              name="name"
              placeholder="Tên khách"
              autoComplete="off"
              maxLength={100}
              required
            />
          </label>
          <label>
            <span className="sr-only">Số điện thoại</span>
            <input
              name="phone"
              type="tel"
              placeholder="SĐT"
              autoComplete="off"
              maxLength={20}
              required
            />
          </label>
          <span aria-hidden="true" />
        </div>
        <div className="inline-extra">
          <label>
            Nguồn
            <select name="source" defaultValue="organic">
              {Object.entries(sources).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="deposit-field">
            Tiền cọc (đ)
            <MoneyInput
              name="deposit"
              digits={deposit}
              onDigits={setDeposit}
              placeholder="0"
            />
          </label>
        </div>
        {conflict && (
          <div className="selection-note">
            <p role="alert">
              Số {conflict.customer.phoneRaw} đã có hồ sơ
              {conflict.customer.fullName
                ? ` của ${conflict.customer.fullName}`
                : ''}
              . Dùng hồ sơ hiện có?
            </p>
            <button
              type="button"
              className="secondary"
              onClick={() => void persist(conflict.draft, conflict.customer.id)}
            >
              Dùng hồ sơ hiện có
            </button>
          </div>
        )}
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
  const input = useRef<HTMLInputElement>(null);
  const action = useFormAction();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const appointmentTime = parseTime(time);
        if (!appointmentTime) {
          input.current!.setCustomValidity(
            'Nhập giờ hợp lệ từ 00:00 đến 23:59.',
          );
          input.current!.reportValidity();
          return;
        }
        const appointmentDate = String(
          new FormData(event.currentTarget).get('day'),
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
          <Field label="Ngày hẹn">
            <input
              name="day"
              type="date"
              defaultValue={appointment.appointmentDate}
              required
            />
          </Field>
          <Field label="Giờ hẹn">
            <TimeInput
              inputRef={input}
              value={time}
              onValue={setTime}
              required
            />
          </Field>
        </div>
        <Field label="Số tiền cọc (đ)">
          <MoneyInput digits={deposit} onDigits={setDeposit} placeholder="0" />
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
