import { useState, type ReactNode } from 'react';
import {
  addDays,
  commissionAt,
  displayDate,
  isMaskedPhone,
  normalizePhone,
  roles,
  store,
  type Role,
  type User,
} from './model';
import type { Demo } from './useDemo';
import { Dialog, Empty, Field, Heading } from './ui';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import AuditHistory from './AuditHistory';
import {
  ApiError,
  changeAdminPassword,
  getStore,
  getUsers,
  normalizeAccountDraft,
  type AccountChange,
  type AccountDraft,
  type StoreDetails,
} from './adminApi';
import type { AdminActions } from './useAdminActions';
import { useFormAction } from './useFormAction';

const permission = {
  admin: 'Lịch hẹn, bill và duyệt bill, báo cáo, lương, khách hàng, cài đặt.',
  staff:
    'Quyền dự kiến: ghi và xem bill của mình, xem ảnh trong bill đó. Phạm vi xem lịch đang chờ chốt.',
};

export default function Settings({
  demo, session, actions, accountRevision, today, openAccount, notify,
}: {
  demo?: Demo;
  session?: AdminReadSession & { user: User; logout: () => void };
  actions?: AdminActions;
  accountRevision: number;
  today: string;
  openAccount: () => void;
  notify: (message: string) => void;
}) {
  if (session?.user.role === 'staff') {
    return (
      <section className="page active" id="page-settings" aria-labelledby="title-settings">
        <Heading
          kicker="Thiết lập"
          title="Cài đặt"
          subtitle="Quản lý mật khẩu của bạn"
          id="title-settings"
          demo={false}
        />
        <div className="session-actions">
          <PasswordAction session={session} label="Đặt lại mật khẩu" />
        </div>
      </section>
    );
  }

  function accounts(users: (User & { commissionRateBp?: number | null })[], reload?: () => void) {
    const writable = reload && actions;
    const staff = users.filter((user) => user.role === 'staff' && user.isActive);
    return (
      <>
        <div className="section-head"><h2>Hoa hồng nhân viên</h2></div>
        {!staff.length && <Empty>Chưa có nhân viên hoạt động</Empty>}
        <div className="list">
          {staff.map((user) => (
            <CommissionForm
              key={user.id}
              user={user}
              today={today}
              demo={!!demo}
              rateBp={demo
                ? commissionAt(demo.commissions, user.id, today)
                : user.commissionRateBp ?? 0}
              save={async (rateBp, effectiveFrom) => {
                if (writable) {
                  await writable.changeCommission(user.id, { rateBp, effectiveFrom });
                  reload();
                  notify(`Đã lưu hoa hồng từ ngày ${displayDate(effectiveFrom)}.`);
                } else if (demo) {
                  demo.changeCommission(user.id, rateBp, effectiveFrom);
                  notify('Đã lưu mốc hoa hồng mẫu.');
                }
              }}
            />
          ))}
        </div>
        <div className="section-head">
          <h2>Tài khoản & phân quyền</h2>
          {(demo || writable) && (
            <button className="text-button" type="button" onClick={openAccount}>
              Tạo tài khoản
            </button>
          )}
        </div>
        <AccountList users={users} change={writable ? async (id, changes) => {
          await writable.changeAccount(id, changes);
          reload();
          notify('Đã cập nhật quyền tài khoản.');
        } : undefined} />
      </>
    );
  }

  return (
    <section className="page active" id="page-settings" aria-labelledby="title-settings">
      <Heading
        kicker="Thiết lập"
        title="Cài đặt"
        subtitle="Cửa hàng, hoa hồng và tài khoản"
        id="title-settings"
        demo={!!demo}
      />
      <div className="section-head"><h2>Cửa hàng</h2></div>
      {session ? (
        <Phase3Query load={getStore} session={session} missing={<StoreCard details={store} />}>
          {(details) => <StoreCard details={details} />}
        </Phase3Query>
      ) : <StoreCard details={store} />}
      <AuditHistory session={session} />
      {session ? (
        <Phase3Query key={accountRevision} load={getUsers} session={session} missing={
          <>
            <div className="section-head"><h2>Tài khoản đang đăng nhập</h2></div>
            <AccountList users={[session.user]} />
            <p className="note">Quản lý tài khoản và hoa hồng chưa khả dụng trong môi trường này.</p>
          </>
        }>
          {accounts}
        </Phase3Query>
      ) : accounts(demo?.users ?? [])}
      <div className="section-head"><h2>Quyền theo vai trò</h2></div>
      <div className="card pad permission-list">
        {(['admin', 'staff'] as const).map((role) => (
          <div className="permission-row" key={role}>
            <strong>{roles[role]}</strong>
            <small>{permission[role]}</small>
          </div>
        ))}
      </div>
      {session ? (
        <div className="session-actions">
          <PasswordAction session={session} label="Đổi mật khẩu" />
          <button className="secondary" type="button" onClick={session.logout}>Đăng xuất</button>
        </div>
      ) : <p className="note">Tài khoản mẫu chỉ tồn tại trong phiên xem này.</p>}
    </section>
  );
}

function PasswordAction({ session, label }: { session: AdminReadSession; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="secondary" type="button" onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Dialog title={label} onClose={() => setOpen(false)}>
          <PasswordForm session={session} />
        </Dialog>
      )}
    </>
  );
}

const defaultMinPasswordLength = 15;
const minPreviewPasswordLength = 9;
const maxPasswordBytes = 256;

// TEMPORARY (Preview only): only honor VITE_PASSWORD_MIN_LENGTH < 15 when VITE_APP_ENV === 'preview'.
// Restore to 15 before Production.
function resolveUiMinPasswordLength(): number {
  const raw = import.meta.env.VITE_PASSWORD_MIN_LENGTH;
  if (typeof raw !== 'string') return defaultMinPasswordLength;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return defaultMinPasswordLength;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < minPreviewPasswordLength || parsed > maxPasswordBytes) {
    return defaultMinPasswordLength;
  }
  if (parsed < defaultMinPasswordLength && import.meta.env.VITE_APP_ENV !== 'preview') {
    return defaultMinPasswordLength;
  }
  return parsed;
}

const minPasswordLength = resolveUiMinPasswordLength();

function PasswordForm({ session }: { session: AdminReadSession }) {
  const action = useFormAction(['currentPassword', 'newPassword', 'confirmation']);

  return (
    <form method="post" aria-busy={action.busy} onChange={action.onChange} onInvalid={action.onInvalid} onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const current = String(fields.get('currentPassword') ?? '');
      const next = String(fields.get('newPassword') ?? '');
      if ([...next].length < minPasswordLength || new TextEncoder().encode(next).length > maxPasswordBytes) {
        action.rejectField(form, 'newPassword', `Mật khẩu mới cần ít nhất ${minPasswordLength} ký tự và tối đa ${maxPasswordBytes} byte UTF-8.`);
        return;
      }
      if (current === next) {
        action.rejectField(form, 'newPassword', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
        return;
      }
      if (next !== fields.get('confirmation')) {
        action.rejectField(form, 'confirmation', 'Hai ô mật khẩu mới chưa khớp.');
        return;
      }
      void action.run(async () => {
        try {
          await changeAdminPassword(current, next, session.signal);
          form.reset();
          window.location.replace('/login?reason=password-changed');
        } catch (error) {
          if (session.signal.aborted) return;
          if (error instanceof ApiError && [401, 403].includes(error.status)) {
            session.revoke(error);
            return;
          }
          if (error instanceof ApiError && error.code === 'INVALID_CURRENT_PASSWORD') {
            action.setFieldError('currentPassword', 'Mật khẩu hiện tại không đúng.');
          } else if (error instanceof ApiError && error.status === 429) {
            action.setError('Quá nhiều lần thử đổi mật khẩu. Vui lòng đợi 15 phút rồi thử lại.');
          } else if (error instanceof ApiError && error.code === 'VALIDATION') {
            throw error;
          } else {
            action.setError('Chưa xác nhận được kết quả. Nếu phiên đã kết thúc, hãy thử đăng nhập bằng mật khẩu mới.');
          }
        }
      });
    }}>
      <p className="note" id="password-requirements">
        Dùng ít nhất {minPasswordLength} ký tự và tối đa {maxPasswordBytes} byte UTF-8. Sau khi đổi, mọi thiết bị sẽ cần đăng nhập lại.
      </p>
      <fieldset className="form-fields" disabled={action.busy}>
        <Field label="Mật khẩu hiện tại" error={action.fieldErrors.currentPassword}>
          <input type="password" name="currentPassword" autoComplete="current-password" maxLength={256} required />
        </Field>
        <Field label="Mật khẩu mới" error={action.fieldErrors.newPassword}>
          <input type="password" name="newPassword" autoComplete="new-password" maxLength={256} aria-describedby="password-requirements" onChange={() => {
            if (action.fieldErrors.confirmation) action.setFieldError('confirmation', '');
          }} required />
        </Field>
        <Field label="Nhập lại mật khẩu mới" error={action.fieldErrors.confirmation}>
          <input type="password" name="confirmation" autoComplete="new-password" maxLength={256} required />
        </Field>
      </fieldset>
      {action.error && <p className="form-error" role="alert">{action.error}</p>}
      <button className="primary full" type="submit" disabled={action.busy}>
        {action.busy ? 'Đang đổi mật khẩu…' : 'Lưu mật khẩu mới'}
      </button>
    </form>
  );
}

function StoreCard({ details }: { details: StoreDetails }) {
  const fields = [
    ['Tên cửa hàng', details.name],
    ['Giờ mở cửa', `${details.openTime} đến ${details.closeTime}`],
    ['Địa chỉ', details.address],
  ];
  return (
    <div className="card pad">
      {fields.map(([label, value]) => (
        <div className="setting-row" key={label}><div>
          <strong>{label}</strong>
          <small>{value}</small>
        </div></div>
      ))}
    </div>
  );
}

function AccountList({
  users, change,
}: {
  users: User[];
  change?: (id: string, changes: AccountChange) => Promise<void>;
}) {
  return (
    <div className="card pad">
      {users.map((user) => {
        const contact = [user.email, user.phoneRaw].filter(Boolean).join(' · ');
        const summary = (
          <span className="setting-row">
            <span>
              <strong>{user.fullName}</strong>
              <small>{contact ? `${contact} · ` : ''}{user.isActive ? 'Hoạt động' : 'Đã khóa'}</small>
            </span>
            <span className="pill">{roles[user.role]}</span>
          </span>
        );
        return change
          ? <AccountRow key={user.id} user={user} summary={summary} change={change} />
          : <div className="account-row" key={user.id}>{summary}</div>;
      })}
    </div>
  );
}

function AccountRow({
  user, summary, change,
}: {
  user: User;
  summary: ReactNode;
  change: (id: string, changes: AccountChange) => Promise<void>;
}) {
  const action = useFormAction(['role', 'isActive']);
  const [role, setRole] = useState(user.role);
  const [isActive, setActive] = useState(user.isActive);
  const unchanged = role === user.role && isActive === user.isActive;
  return (
    <details className="account-row">
      <summary>{summary}</summary>
      <form
        onChange={action.onChange}
        onSubmit={(event) => {
          event.preventDefault();
          if (!unchanged) void action.run(() => change(user.id, {
            ...(role !== user.role && { role }),
            ...(isActive !== user.isActive && { isActive }),
          }));
        }}
      >
        <Field label="Vai trò" error={action.fieldErrors.role}>
          <select name="role" value={role} disabled={action.busy} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="admin">Quản trị</option>
            <option value="staff">Nhân viên</option>
          </select>
        </Field>
        <Field label="Trạng thái tài khoản" error={action.fieldErrors.isActive}>
          <select name="isActive" value={isActive ? 'active' : 'locked'} disabled={action.busy}
            onChange={(event) => setActive(event.target.value === 'active')}>
            <option value="active">Hoạt động</option>
            <option value="locked">Đã khóa</option>
          </select>
        </Field>
        {action.error && <p className="form-error" role="alert">{action.error}</p>}
        <button type="submit" className="secondary full" disabled={unchanged || action.busy}>
          {action.busy ? 'Đang lưu…' : 'Lưu quyền tài khoản'}
        </button>
      </form>
    </details>
  );
}

function CommissionForm({
  user,
  today,
  rateBp,
  demo,
  save,
}: {
  user: User;
  today: string;
  rateBp: number;
  demo: boolean;
  save: (rate: number, day: string) => Promise<void>;
}) {
  const action = useFormAction(['rateBp', 'effectiveFrom']);
  return (
    <form
      className="card pad"
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void action.run(() => save(
          Math.round(Number(fields.get('rateBp')) * 100),
          String(fields.get('effectiveFrom')),
        ));
      }}
    >
      <div className="row">
        <div className="row-label">
          <strong>{user.fullName}</strong>
          <small>{demo ? 'Tỷ lệ minh họa hiện tại' : 'Tỷ lệ hiện tại'}</small>
        </div>
        <strong>{rateBp / 100}%</strong>
      </div>
      <Field label={`Điều chỉnh hoa hồng (%) · ${user.fullName}`} error={action.fieldErrors.rateBp}>
        <input
          name="rateBp"
          type="number"
          min="0"
          max="100"
          step="0.5"
          inputMode="decimal"
          defaultValue={rateBp / 100}
          disabled={action.busy}
          required
        />
      </Field>
      <Field label="Áp dụng từ ngày" error={action.fieldErrors.effectiveFrom}>
        <input
          name="effectiveFrom"
          type="date"
          min={today}
          defaultValue={addDays(today, 1)}
          disabled={action.busy}
          required
        />
      </Field>
      {action.error && <p className="form-error" role="alert">{action.error}</p>}
      <button type="submit" className="secondary full" disabled={action.busy}>
        {action.busy ? 'Đang lưu…' : demo ? 'Lưu tỷ lệ mẫu' : 'Lưu tỷ lệ hoa hồng'}
      </button>
    </form>
  );
}

export function CreateAccount({
  demo, save,
}: {
  demo: boolean;
  save: (body: AccountDraft) => Promise<void>;
}) {
  const [role, setRole] = useState<Role>('staff');
  const action = useFormAction(['fullName', 'phoneRaw', 'email', 'role'], {
    errorCodes: { EMAIL_EXISTS: 'email', PHONE_EXISTS: 'phoneRaw' },
  });
  const isAdmin = role === 'admin';
  return (
    <form
      noValidate
      aria-busy={action.busy}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const draft = normalizeAccountDraft({
          fullName: String(fields.get('fullName') ?? ''),
          phoneRaw: String(fields.get('phoneRaw') ?? ''),
          email: String(fields.get('email') ?? ''),
          role,
        });
        if (!draft.fullName) {
          action.rejectField(form, 'fullName', 'Nhập tên người dùng.');
          return;
        }
        if (isAdmin && !/^[^@\s]+@[^@\s]+$/.test(draft.email ?? '')) {
          action.rejectField(form, 'email', 'Nhập email hợp lệ cho tài khoản quản trị.');
          return;
        }
        if (draft.phoneRaw && isMaskedPhone(draft.phoneRaw)) {
          action.rejectField(form, 'phoneRaw', 'Không thể lưu số điện thoại đã che. Vui lòng nhập số điện thoại đầy đủ.');
          return;
        }
        if (!isAdmin) {
          if (!draft.phoneRaw) {
            action.rejectField(form, 'phoneRaw', 'Nhập số điện thoại nhân viên.');
            return;
          }
          if (!/^0[0-9]{9,10}$/.test(normalizePhone(draft.phoneRaw))) {
            action.rejectField(form, 'phoneRaw', 'Nhập số điện thoại 10–11 chữ số hoặc bắt đầu bằng +84.');
            return;
          }
        }
        void action.run(() => save(draft));
      }}
      onChange={action.onChange}
    >
      <Field label="Tên người dùng" error={action.fieldErrors.fullName}>
        <input
          name="fullName"
          placeholder={isAdmin ? 'Nhập tên quản trị viên' : 'Nhập tên nhân viên'}
          maxLength={100}
          disabled={action.busy}
          required
        />
      </Field>
      <Field label="Số điện thoại" error={action.fieldErrors.phoneRaw}>
        <input
          name="phoneRaw"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={32}
          disabled={action.busy}
          placeholder={isAdmin ? 'Không bắt buộc' : '0901 234 567'}
          required={!isAdmin}
          aria-required={!isAdmin}
          aria-describedby="create-account-hint"
        />
      </Field>
      <Field label="Email đăng nhập" error={action.fieldErrors.email}>
        <input
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          disabled={action.busy}
          placeholder={isAdmin ? 'ten@example.test' : 'Không bắt buộc'}
          required={isAdmin}
          aria-required={isAdmin}
          aria-describedby="create-account-hint"
        />
      </Field>
      <Field label="Vai trò" error={action.fieldErrors.role}>
        <select
          name="role"
          value={role}
          disabled={action.busy}
          onChange={(event) => {
            action.setFieldError('email', '');
            action.setFieldError('phoneRaw', '');
            setRole(event.target.value as Role);
          }}
        >
          <option value="staff">Nhân viên</option>
          <option value="admin">Quản trị</option>
        </select>
      </Field>
      <div className="card pad">
        <strong>{demo ? 'Quyền minh họa' : 'Quyền theo vai trò'}</strong>
        <p className="note">{permission[role]}</p>
      </div>
      {action.error && (
        <p className="form-error" role="alert">
          {action.error}
        </p>
      )}
      <p className="note" id="create-account-hint">{demo
        ? 'Tài khoản chỉ tồn tại trong phiên xem này.'
        : isAdmin
          ? 'Tài khoản quản trị bắt buộc có email hợp lệ.'
          : 'Nhân viên chỉ cần tên và số điện thoại. Để trống email nếu không dùng.'}</p>
      <button className="primary full" type="submit" disabled={action.busy}>
        {action.busy ? 'Đang lưu…' : demo ? 'Tạo tài khoản mẫu' : 'Tạo tài khoản'}
      </button>
    </form>
  );
}
