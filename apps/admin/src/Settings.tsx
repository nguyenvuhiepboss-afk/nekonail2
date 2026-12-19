import { useState, type ReactNode } from 'react';
import {
  addDays,
  commissionAt,
  displayDate,
  roles,
  store,
  type Role,
  type User,
} from './model';
import type { Demo } from './useDemo';
import { Empty, Field, Heading } from './ui';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import {
  getStore,
  getUsers,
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
        <div className="section-head">
          <p className="note">Môi trường thử dành cho Quản trị.</p>
          <button className="secondary" type="button" onClick={session.logout}>Đăng xuất</button>
        </div>
      ) : <p className="note">Tài khoản mẫu chỉ tồn tại trong phiên xem này.</p>}
    </section>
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
        const summary = (
          <span className="setting-row">
            <span>
              <strong>{user.fullName}</strong>
              <small>{user.email} · {user.isActive ? 'Hoạt động' : 'Đã khóa'}</small>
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
  const action = useFormAction();
  const [role, setRole] = useState(user.role);
  const [isActive, setActive] = useState(user.isActive);
  const unchanged = role === user.role && isActive === user.isActive;
  return (
    <details className="account-row">
      <summary>{summary}</summary>
      <form
        onChange={() => action.setError('')}
        onSubmit={(event) => {
          event.preventDefault();
          if (!unchanged) void action.run(() => change(user.id, {
            ...(role !== user.role && { role }),
            ...(isActive !== user.isActive && { isActive }),
          }));
        }}
      >
        <Field label="Vai trò">
          <select value={role} disabled={action.busy} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="admin">Quản trị</option>
            <option value="staff">Nhân viên</option>
          </select>
        </Field>
        <Field label="Trạng thái tài khoản">
          <select value={isActive ? 'active' : 'locked'} disabled={action.busy}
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
  const action = useFormAction();
  return (
    <form
      className="card pad"
      onChange={() => action.setError('')}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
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
      <Field label={`Điều chỉnh hoa hồng (%) · ${user.fullName}`}>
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
      <Field label="Áp dụng từ ngày">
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
  save: (body: AccountDraft) => Promise<boolean>;
}) {
  const [role, setRole] = useState<Role>('staff');
  const action = useFormAction();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const name = String(fields.get('name')).trim();
        const email = String(fields.get('email')).trim();
        if (!name) {
          action.setError('Nhập tên người dùng.');
          return;
        }
        void action.run(async () => {
          if (!(await save({ fullName: name, email, role })))
            action.setError('Email này đã có tài khoản mẫu.');
        });
      }}
      onChange={() => action.setError('')}
    >
      <Field label="Tên người dùng">
        <input
          name="name"
          placeholder="Nhập tên nhân viên"
          maxLength={100}
          disabled={action.busy}
          required
        />
      </Field>
      <Field label="Email đăng nhập">
        <input
          name="email"
          type="email"
          autoComplete="email"
          disabled={action.busy}
          placeholder="ten@example.test"
          required
        />
      </Field>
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
        : 'Email cần được cấp quyền truy cập ở Cloudflare Access trước khi đăng nhập.'}</p>
      <button className="primary full" type="submit" disabled={action.busy}>
        {action.busy ? 'Đang lưu…' : demo ? 'Tạo tài khoản mẫu' : 'Tạo tài khoản'}
      </button>
    </form>
  );
}
