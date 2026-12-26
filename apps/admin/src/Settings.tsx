import { useState, type ReactNode } from 'react';
import {
  addDays,
  commissionAt,
  displayDate,
  roles,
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
  getUsers,
  normalizeAccountDraft,
  type AccountChange,
  type AccountDraft,
} from './adminApi';
import type { AdminActions } from './useAdminActions';
import { useFormAction } from './useFormAction';

const permission = {
  admin: 'Lịch hẹn, bill và duyệt/hủy bill, báo cáo, lương, khách hàng, cài đặt.',
  staff:
    'Xem doanh thu của mình; thêm lịch hẹn (thêm khách mới) và xem lịch hẹn từ ngày mai về quá khứ cùng lịch do mình tạo (chỉ ghi bill với lịch đến ngày mai, không sửa hoặc hủy lịch); SĐT khách bị che (vd 093xxx8907); bill ghi mới và xem bill đã duyệt, chờ duyệt, đã hủy của mình (kèm lý do hủy); báo cáo chỉ hiện Doanh số và Lương của mình (ẩn Khách hàng); Cài đặt chỉ có Đổi mật khẩu và Đăng xuất.',
};

const staffDialogTitles = {
  edit: 'Sửa thông tin nhân viên',
  reset: 'Đặt lại mật khẩu',
  remove: 'Xóa tài khoản nhân viên?',
};
type StaffDialog = keyof typeof staffDialogTitles;

export default function Settings({
  demo, session, isStaff = false, actions, accountRevision, today, openAccount, notify,
}: {
  demo?: Demo;
  session?: AdminReadSession & { user: User; logout: () => void };
  isStaff?: boolean;
  actions?: AdminActions;
  accountRevision: number;
  today: string;
  openAccount: () => void;
  notify: (message: string) => void;
}) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [staffDialog, setStaffDialog] = useState<{ user: User; action: StaffDialog }>();
  const [localAccountRevision, setLocalAccountRevision] = useState(0);
  const setAccountRevisionSafe = () => setLocalAccountRevision((value) => value + 1);

  if (isStaff && session) {
    return (
      <section className="page active" id="page-settings" aria-labelledby="title-settings">
        <Heading
          kicker="Thiết lập"
          title="Cài đặt"
          subtitle="Đổi mật khẩu và đăng xuất"
          id="title-settings"
          demo={!!demo}
        />
        <div className="session-actions">
          <button className="secondary" type="button" onClick={() => setPasswordOpen(true)}>Đổi mật khẩu</button>
          <button className="secondary" type="button" onClick={session.logout}>Đăng xuất</button>
        </div>
        {passwordOpen && (
          <Dialog title="Đổi mật khẩu" onClose={() => setPasswordOpen(false)}>
            <PasswordForm session={session} />
          </Dialog>
        )}
      </section>
    );
  }

  function accounts(users: (User & { commissionRateBp?: number | null })[], reload?: () => void) {
    const writable = reload && actions;
    const staff = users.filter((user) => user.role === 'staff' && user.isActive);
    return (
      <>
        <div className="section-head">
          <h2>Tài khoản & phân quyền</h2>
          {(demo || writable) && (
            <button className="secondary account-create" type="button" onClick={openAccount}>
              Tạo tài khoản
            </button>
          )}
        </div>
        <AccountList
          users={users}
          change={writable ? async (id, changes) => {
            await writable.changeAccount(id, changes);
            reload();
            notify('Đã cập nhật quyền tài khoản.');
          } : undefined}
          openStaff={(user, action) => setStaffDialog({ user, action })}
        />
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
      </>
    );
  }

  return (
    <section className="page active" id="page-settings" aria-labelledby="title-settings">
      <Heading
        kicker="Thiết lập"
        title="Cài đặt"
        subtitle="Hoa hồng, tài khoản và phân quyền"
        id="title-settings"
        demo={!!demo}
      />
      <AuditHistory session={session} />
      {session ? (
        <Phase3Query key={`${accountRevision}:${localAccountRevision}`} load={getUsers} session={session} missing={
          <>
            <div className="section-head"><h2>Tài khoản đang đăng nhập</h2></div>
            <AccountList users={[session.user]} />
            <p className="note">Quản lý tài khoản và hoa hồng chưa khả dụng trong môi trường này.</p>
          </>
        }>
          {accounts}
        </Phase3Query>
      ) : accounts(demo?.users ?? [])}
      {staffDialog && (
        <Dialog title={staffDialogTitles[staffDialog.action]} onClose={() => setStaffDialog(undefined)}>
          {staffDialog.action === 'edit' ? (
            <>
              <Field label="Tên nhân viên"><input defaultValue={staffDialog.user.fullName} /></Field>
              <Field label="Số điện thoại"><input type="tel" defaultValue={staffDialog.user.phoneRaw ?? ''} /></Field>
              {staffDialog.user.email && (
                <Field label="Email"><input type="email" defaultValue={staffDialog.user.email} /></Field>
              )}
              <p className="note">Tính năng lưu thông tin nhân viên chưa khả dụng.</p>
              <button className="secondary full" type="button" onClick={() => setStaffDialog(undefined)}>
                Quay lại
              </button>
            </>
          ) : staffDialog.action === 'reset' ? (
            <ResetStaffPasswordForm
              user={staffDialog.user}
              demo={!!demo}
              onBack={() => setStaffDialog(undefined)}
              onConfirm={async (username) => {
                if (actions) {
                  await actions.resetStaffPassword(staffDialog.user.id, username);
                  setAccountRevisionSafe();
                  notify(`Đã đặt lại mật khẩu của ${staffDialog.user.fullName} về mật khẩu mặc định.`);
                } else {
                  notify('Đã đặt lại mật khẩu mẫu về mật khẩu mặc định.');
                }
                setStaffDialog(undefined);
              }}
            />
          ) : (
            <>
              <p className="account-dialog-copy">
                Tính năng xóa tài khoản nhân viên chưa khả dụng.
              </p>
              <button className="secondary full" type="button" onClick={() => setStaffDialog(undefined)}>
                Quay lại
              </button>
            </>
          )}
        </Dialog>
      )}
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
        <>
          <div className="session-actions">
            <button className="secondary" type="button" onClick={() => setPasswordOpen(true)}>Đổi mật khẩu</button>
            <button className="secondary" type="button" onClick={session.logout}>Đăng xuất</button>
          </div>
          {passwordOpen && (
            <Dialog title="Đổi mật khẩu" onClose={() => setPasswordOpen(false)}>
              <PasswordForm session={session} />
            </Dialog>
          )}
        </>
      ) : <p className="note">Tài khoản mẫu chỉ tồn tại trong phiên xem này.</p>}
    </section>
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

export function PasswordForm({ session }: { session: AdminReadSession }) {
  const action = useFormAction();

  return (
    <form method="post" aria-busy={action.busy} onChange={() => action.setError('')} onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      void action.run(async () => {
        const fields = new FormData(form);
        const current = String(fields.get('currentPassword') ?? '');
        const next = String(fields.get('newPassword') ?? '');
        if ([...next].length < minPasswordLength || new TextEncoder().encode(next).length > maxPasswordBytes) {
          action.setError(`Mật khẩu mới cần ít nhất ${minPasswordLength} ký tự và tối đa ${maxPasswordBytes} byte UTF-8.`);
          return;
        }
        if (current === next) {
          action.setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
          return;
        }
        if (next !== fields.get('confirmation')) {
          action.setError('Hai ô mật khẩu mới chưa khớp.');
          return;
        }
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
            action.setError('Mật khẩu hiện tại không đúng.');
          } else if (error instanceof ApiError && error.status === 429) {
            action.setError('Quá nhiều lần thử đổi mật khẩu. Vui lòng đợi 15 phút rồi thử lại.');
          } else if (error instanceof ApiError && error.code === 'VALIDATION') {
            action.setError('Vui lòng kiểm tra yêu cầu mật khẩu và thử lại.');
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
        <Field label="Mật khẩu hiện tại">
          <input type="password" name="currentPassword" autoComplete="current-password" maxLength={256} required />
        </Field>
        <Field label="Mật khẩu mới">
          <input type="password" name="newPassword" autoComplete="new-password" maxLength={256} aria-describedby="password-requirements" required />
        </Field>
        <Field label="Nhập lại mật khẩu mới">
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

function AccountList({
  users, change, openStaff,
}: {
  users: User[];
  change?: (id: string, changes: AccountChange) => Promise<void>;
  openStaff?: (user: User, action: StaffDialog) => void;
}) {
  return (
    <div className="card pad">
      {users.map((user) => {
        const contact = user.phoneRaw || user.email || 'Chưa có liên hệ';
        const summary = (
          <span className="setting-row">
            <span>
              <strong>{user.fullName}</strong>
              <small>{contact} · {user.isActive ? 'Hoạt động' : 'Đã khóa'}</small>
            </span>
            <span className="pill">{roles[user.role]}</span>
          </span>
        );
        return change || (user.role === 'staff' && openStaff)
          ? <AccountRow key={user.id} user={user} summary={summary} change={change} openStaff={openStaff} />
          : <div className="account-row" key={user.id}>{summary}</div>;
      })}
    </div>
  );
}

function AccountRow({
  user, summary, change, openStaff,
}: {
  user: User;
  summary: ReactNode;
  change?: (id: string, changes: AccountChange) => Promise<void>;
  openStaff?: (user: User, action: StaffDialog) => void;
}) {
  const staff = user.role === 'staff' && openStaff;
  return (
    <details className="account-row">
      <summary>{summary}</summary>
      {staff ? (
        <div className="account-details">
          <section className="staff-information">
            <div className="staff-information-head">
              <h3>Thông tin nhân viên</h3>
              <button className="text-button" type="button" onClick={() => staff(user, 'edit')}
                aria-label="Sửa thông tin nhân viên">
                Sửa thông tin
              </button>
            </div>
            <dl>
              <dt>Tên nhân viên</dt><dd>{user.fullName}</dd>
              {user.phoneRaw && (
                <><dt>Số điện thoại</dt><dd>{user.phoneRaw}</dd></>
              )}
              {user.email && (
                <><dt>Email</dt><dd>{user.email}</dd></>
              )}
              {user.username && (
                <><dt>Tên đăng nhập</dt><dd>{user.username}</dd></>
              )}
              {user.hasLogin !== undefined && (
                <><dt>Đăng nhập</dt><dd>{user.hasLogin ? 'Đã cấp mật khẩu' : 'Chưa có mật khẩu'}</dd></>
              )}
            </dl>
          </section>
          <AccountPermissions user={user} change={change} />
          <div className="account-actions">
            <button className="secondary" type="button" onClick={() => staff(user, 'reset')}>
              Đặt lại mật khẩu
            </button>
            <button className="secondary" type="button" onClick={() => staff(user, 'remove')}>
              Xóa tài khoản
            </button>
          </div>
        </div>
      ) : <AccountPermissions user={user} change={change} />}
    </details>
  );
}

function AccountPermissions({ user, change }: {
  user: User;
  change?: (id: string, changes: AccountChange) => Promise<void>;
}) {
  const action = useFormAction();
  const [role, setRole] = useState(user.role);
  const [isActive, setActive] = useState(user.isActive);
  const unchanged = role === user.role && isActive === user.isActive;
  const staff = user.role === 'staff';
  return (
    <form
      onChange={() => action.setError('')}
      onSubmit={(event) => {
        event.preventDefault();
        if (change && !unchanged) void action.run(() => change(user.id, {
          ...(role !== user.role && { role }),
          ...(isActive !== user.isActive && { isActive }),
        }));
      }}
    >
      <div className={staff ? 'staff-access-fields' : undefined}>
        <Field label={staff ? 'Quyền' : 'Vai trò'}>
          <select value={role} disabled={action.busy} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="admin">Quản trị</option>
            <option value="staff">Nhân viên</option>
          </select>
        </Field>
        <Field label="Trạng thái tài khoản">
          <select value={isActive ? 'active' : 'locked'} disabled={!change || action.busy}
            onChange={(event) => setActive(event.target.value === 'active')}>
            <option value="active">Hoạt động</option>
            <option value="locked">Đã khóa</option>
          </select>
        </Field>
      </div>
      {action.error && <p className="form-error" role="alert">{action.error}</p>}
      <button type="submit" className="secondary full" disabled={!change || unchanged || action.busy}>
        {action.busy ? 'Đang lưu…' : 'Lưu quyền tài khoản'}
      </button>
    </form>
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
  const action = useFormAction(['rate', 'effectiveFrom'], {
    apiFields: { rateBp: 'rate' },
  });
  return (
    <form
      className="card pad"
      noValidate
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;
        const fields = new FormData(form);
        void action.run(() => save(
          Math.round(Number(fields.get('rate')) * 100),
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
      <Field label={`Điều chỉnh hoa hồng (%) · ${user.fullName}`} error={action.fieldErrors.rate}>
        <input
          name="rate"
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

const staffUsernamePattern = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function CreateAccount({
  demo, save,
}: {
  demo: boolean;
  save: (body: AccountDraft) => Promise<string | undefined>;
}) {
  const [role, setRole] = useState<Role>('staff');
  const action = useFormAction(['name', 'username', 'phone', 'email'], {
    apiFields: { fullName: 'name', username: 'username', phoneRaw: 'phone' },
    errorCodes: { DUPLICATE_PHONE: 'phone', DUPLICATE_EMAIL: 'email', USERNAME_EXISTS: 'username' },
  });
  const isAdmin = role === 'admin';
  return (
    <form
      noValidate
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const name = String(fields.get('name') ?? '').trim();
        const username = isAdmin ? '' : String(fields.get('username') ?? '').trim().toLowerCase();
        const phoneRaw = isAdmin ? '' : String(fields.get('phone') ?? '').trim();
        const email = isAdmin ? String(fields.get('email') ?? '').trim() : '';
        if (!name) {
          action.rejectField(form, 'name', 'Nhập tên người dùng.');
          return;
        }
        if (isAdmin && !email) {
          action.rejectField(form, 'email', 'Cần email hợp lệ cho tài khoản quản trị.');
          return;
        }
        if (!isAdmin && !username) {
          action.rejectField(form, 'username', 'Nhập tên đăng nhập cho nhân viên.');
          return;
        }
        if (!isAdmin && !staffUsernamePattern.test(username)) {
          action.rejectField(form, 'username', 'Tên đăng nhập dài 3-64 ký tự: chữ thường, số, dấu chấm, gạch dưới, gạch nối.');
          return;
        }
        if (!isAdmin && !phoneRaw) {
          action.rejectField(form, 'phone', 'Nhập số điện thoại nhân viên.');
          return;
        }
        const draft = normalizeAccountDraft({ fullName: name, role, username, phoneRaw, email });
        void action.run(async () => {
          const failure = await save(draft);
          if (failure) action.setError(failure);
        });
      }}
    >
      <Field label="Tên người dùng" error={action.fieldErrors.name}>
        <input
          name="name"
          placeholder="Nhập tên nhân viên"
          maxLength={100}
          disabled={action.busy}
          required
        />
      </Field>
      {!isAdmin && (
        <>
          <Field
            label="Tên đăng nhập"
            error={action.fieldErrors.username}
            hint="3-64 ký tự: chữ thường, số, dấu . _ - (bắt đầu bằng chữ hoặc số)."
          >
            <input
              name="username"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={action.busy}
              placeholder="vd: linh.nail"
              maxLength={64}
              required
            />
          </Field>
          <Field label="Số điện thoại" error={action.fieldErrors.phone}>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              disabled={action.busy}
              placeholder="0901 234 567"
              maxLength={32}
              required
            />
          </Field>
        </>
      )}
      {isAdmin && (
        <Field label="Email đăng nhập" error={action.fieldErrors.email}>
          <input
            name="email"
            type="email"
            autoComplete="email"
            disabled={action.busy}
            placeholder="ten@example.test"
            maxLength={254}
            required
          />
        </Field>
      )}
      <Field label="Vai trò">
        <select
          name="role"
          value={role}
          disabled={action.busy}
          onChange={(event) => setRole(event.target.value as Role)}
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
      <p className="note">{demo
        ? 'Tài khoản chỉ tồn tại trong phiên xem này.'
        : isAdmin
          ? 'Tài khoản quản trị cần email hợp lệ.'
          : 'Mật khẩu ban đầu dùng mật khẩu mặc định do quản trị cấu hình. Nhân viên có thể tự đổi sau khi đăng nhập.'}</p>
      <button className="primary full" type="submit" disabled={action.busy}>
        {action.busy ? 'Đang lưu…' : demo ? 'Tạo tài khoản mẫu' : 'Tạo tài khoản'}
      </button>
    </form>
  );
}

function ResetStaffPasswordForm({
  user,
  demo,
  onBack,
  onConfirm,
}: {
  user: User;
  demo: boolean;
  onBack: () => void;
  onConfirm: (username?: string) => Promise<void>;
}) {
  const needsUsername = !user.hasLogin && !user.username;
  const action = useFormAction(['username'], {
    apiFields: { username: 'username' },
    errorCodes: { USERNAME_EXISTS: 'username' },
  });
  return (
    <form
      noValidate
      aria-busy={action.busy}
      onChange={action.onChange}
      onInvalid={action.onInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        let username: string | undefined;
        if (needsUsername) {
          username = String(new FormData(form).get('username') ?? '').trim().toLowerCase();
          if (!username) {
            action.rejectField(form, 'username', 'Nhập tên đăng nhập cho nhân viên.');
            return;
          }
          if (!staffUsernamePattern.test(username)) {
            action.rejectField(form, 'username', 'Tên đăng nhập dài 3-64 ký tự: chữ thường, số, dấu chấm, gạch dưới, gạch nối.');
            return;
          }
        }
        void action.run(() => onConfirm(username));
      }}
    >
      <p className="account-dialog-copy">
        Mật khẩu của <strong>{user.fullName}</strong> sẽ được đặt lại về mật khẩu mặc định của cửa hàng
        {user.username ? ` (tên đăng nhập: ${user.username})` : ''}. Nhân viên sẽ cần đăng nhập lại và có thể tự đổi mật khẩu mới.
      </p>
      {needsUsername && (
        <Field
          label="Tên đăng nhập"
          error={action.fieldErrors.username}
          hint="Nhân viên này chưa có tên đăng nhập. Đặt 1 lần (3-64 ký tự: chữ thường, số, dấu . _ -)."
        >
          <input
            name="username"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={action.busy}
            placeholder="vd: linh.nail"
            maxLength={64}
            required
          />
        </Field>
      )}
      {action.error && (
        <p className="form-error" role="alert">
          {action.error}
        </p>
      )}
      <div className="appointment-actions">
        <button className="secondary" type="button" disabled={action.busy} onClick={onBack}>
          Quay lại
        </button>
        <button className="primary" type="submit" disabled={action.busy}>
          {action.busy
            ? 'Đang đặt lại…'
            : demo
              ? 'Xác nhận đặt lại mẫu'
              : 'Xác nhận đặt lại'}
        </button>
      </div>
    </form>
  );
}
