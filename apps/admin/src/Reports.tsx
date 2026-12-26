import { useCallback, useState, type ReactNode } from 'react';
import {
  appointmentOrder,
  billDate,
  commissionAt,
  compactMoney,
  dateRange,
  displayDate,
  inRange,
  matchesCustomer,
  money,
  payments,
  sources,
  type AppointmentRow,
  type BillRow,
  type CustomerSummary,
} from './model';
import {
  getCustomersPage,
  getCustomerHistory,
  getPayroll,
  getRevenue,
  type CustomerHistoryData,
  type CustomerRecord,
  type PayrollRow,
  type PeriodRange,
  type Revenue,
  type WorkspaceData,
} from './adminApi';
import { Phase3Query, type AdminReadSession } from './Phase3Query';
import type { Demo } from './useDemo';
import { Empty, Field, Heading, Metric, SearchBox, Status } from './ui';

const allTabs = [
  { id: 'sales', label: 'Doanh số' },
  { id: 'payroll', label: 'Lương nhân viên' },
  { id: 'customers', label: 'Khách hàng' },
] as const;
const staffTabs = [
  { id: 'sales', label: 'Doanh số của tôi' },
  { id: 'payroll', label: 'Lương của tôi' },
] as const;
const customerPageSize = 10;

export default function Reports({
  data,
  demo,
  today,
  isStaff = false,
  openCustomer,
  session,
}: {
  data: WorkspaceData;
  demo?: Demo;
  today: string;
  isStaff?: boolean;
  openCustomer: (customer: CustomerSummary) => void;
  session?: AdminReadSession;
}) {
  const tabs: readonly { id: (typeof allTabs)[number]['id']; label: string }[] = isStaff
    ? staffTabs
    : allTabs;
  const [tab, setTab] = useState<(typeof allTabs)[number]['id']>('sales');
  const activeTab = isStaff && tab === 'customers' ? 'sales' : tab;
  const [period, setPeriod] = useState<'day' | 'month'>('day');
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const value = period === 'day' ? day : month;
  const range = dateRange(period, value);
  const approved = data.bills.filter(
    (bill) =>
      bill.status === 'approved' && range && inRange(bill.businessDate, range),
  );
  const caption = value
    ? period === 'day'
      ? displayDate(value)
      : `Tháng ${displayDate(value)}`
    : 'Chọn kỳ báo cáo';

  return (
    <section
      className="page active"
      id="page-reports"
      aria-labelledby="title-reports"
    >
      <Heading
        kicker="Báo cáo"
        title={isStaff ? 'Doanh số & lương của tôi' : 'Doanh số & lương'}
        subtitle="Chọn ngày hoặc tháng để xem"
        id="title-reports"
        demo={!!demo}
      />
      <div
        className="tabs"
        role="tablist"
        aria-label="Loại báo cáo"
        onKeyDown={(event) => {
          const current = tabs.findIndex((item) => item.id === activeTab);
          const index =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? tabs.length - 1
                : event.key === 'ArrowLeft'
                  ? (current + tabs.length - 1) % tabs.length
                  : event.key === 'ArrowRight'
                    ? (current + 1) % tabs.length
                    : -1;
          if (index < 0) return;
          event.preventDefault();
          const next = tabs[index].id;
          setTab(next);
          document.getElementById(`report-tab-${next}`)?.focus();
        }}
      >
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`report-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls={`${id}-panel`}
            tabIndex={activeTab === id ? 0 : -1}
            className={activeTab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {activeTab !== 'customers' && (
        <div className="card pad period-card">
          <div
            className="period-mode"
            role="group"
            aria-label="Khoảng thời gian"
          >
            <button
              type="button"
              aria-pressed={period === 'day'}
              className={period === 'day' ? 'active' : ''}
              onClick={() => setPeriod('day')}
            >
              Theo ngày
            </button>
            <button
              type="button"
              aria-pressed={period === 'month'}
              className={period === 'month' ? 'active' : ''}
              onClick={() => setPeriod('month')}
            >
              Theo tháng
            </button>
          </div>
          <Field label={period === 'day' ? 'Chọn ngày' : 'Chọn tháng'}>
            <input
              type={period === 'day' ? 'date' : 'month'}
              value={value}
              onChange={(event) =>
                (period === 'day' ? setDay : setMonth)(event.target.value)
              }
            />
          </Field>
        </div>
      )}
      {tabs.map(({ id }) => (
        <div
          key={id}
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`report-tab-${id}`}
          hidden={activeTab !== id}
          tabIndex={0}
        >
          {activeTab === id && (
            id === 'customers' ? (
              <Customers data={data} session={session} open={openCustomer} />
            ) : !range ? (
              <Empty>Chọn kỳ báo cáo</Empty>
            ) : id === 'sales' ? (
              <SalesReport
                session={session}
                range={range}
                approved={approved}
                period={period}
                caption={caption}
                isStaff={isStaff}
              />
            ) : (
              <PayrollReport
                session={session}
                range={range}
                demo={demo}
                approved={approved}
                period={period}
                isStaff={isStaff}
              />
            )
          )}
        </div>
      ))}
    </section>
  );
}

function SalesReport({
  session, range, approved, period, caption, isStaff,
}: {
  session?: AdminReadSession;
  range: PeriodRange;
  approved: BillRow[];
  period: 'day' | 'month';
  caption: string;
  isStaff: boolean;
}) {
  const [from, to] = range;
  const load = useCallback((signal: AbortSignal) => getRevenue([from, to], signal), [from, to]);
  const local = () => {
    const bankTransferVnd = approved.reduce(
      (sum, bill) => sum + (bill.paymentMethod === 'bank_transfer' ? bill.totalAmountVnd : 0),
      0,
    );
    const revenueVnd = approved.reduce((sum, bill) => sum + bill.totalAmountVnd, 0);
    return <Sales period={period} caption={caption} isStaff={isStaff} revenue={{
      approvedCount: approved.length,
      revenueVnd,
      bankTransferVnd,
      cashVnd: revenueVnd - bankTransferVnd,
    }} />;
  };
  if (!session) return local();
  return (
    <Phase3Query load={load} session={session} missing={local()}>
      {(revenue) => <Sales revenue={revenue} period={period} caption={caption} isStaff={isStaff} />}
    </Phase3Query>
  );
}

function Sales({
  revenue, period, caption, isStaff,
}: {
  revenue: Revenue;
  period: 'day' | 'month';
  caption: string;
  isStaff: boolean;
}) {
  const label = period === 'day' ? 'ngày' : 'tháng';
  return (
    <>
      <div className="metrics report-metrics">
        <Metric
          label={isStaff ? `Doanh thu của tôi (${label})` : `Doanh thu ${label}`}
          value={compactMoney(revenue.revenueVnd)}
          caption={caption}
          featured
        />
        <Metric
          label={`Số bill trong ${label}`}
          value={revenue.approvedCount}
          caption="Đã duyệt"
        />
      </div>
      <div className="section-head">
        <h2>Thanh toán</h2>
      </div>
      <div className="card pad">
        <div className="row">
          <span>Chuyển khoản</span>
          <strong>{money(revenue.bankTransferVnd)}</strong>
        </div>
        <hr className="divider" />
        <div className="row">
          <span>Tiền mặt</span>
          <strong>{money(revenue.cashVnd)}</strong>
        </div>
      </div>
    </>
  );
}

function PayrollReport({
  session, range, demo, approved, period, isStaff,
}: {
  session?: AdminReadSession;
  range: PeriodRange;
  demo?: Demo;
  approved: BillRow[];
  period: 'day' | 'month';
  isStaff: boolean;
}) {
  const [from, to] = range;
  const load = useCallback((signal: AbortSignal) => getPayroll([from, to], signal), [from, to]);
  const missing = <Empty>Báo cáo lương chưa khả dụng trong môi trường này.</Empty>;
  if (session) return (
    <Phase3Query load={load} session={session} missing={missing}>
      {(entries) => <Payroll entries={entries} isStaff={isStaff} />}
    </Phase3Query>
  );
  if (!demo) return missing;
  return <Payroll entries={demoPayroll(demo, approved, period, to)} isStaff={isStaff} />;
}

function demoPayroll(
  data: Demo,
  approved: BillRow[],
  period: 'day' | 'month',
  lastDay: string,
): PayrollRow[] {
  return data.users
    .filter(
      (user) =>
        user.role === 'staff' ||
        approved.some((bill) => bill.staffId === user.id),
    )
    .map((user) => {
      const bills = approved.filter((bill) => bill.staffId === user.id);
      const rateBp = commissionAt(data.commissions, user.id, lastDay);
      const commissionVnd = bills.reduce(
        (sum, bill) =>
          sum +
          Math.round(
            (bill.totalAmountVnd *
              commissionAt(data.commissions, user.id, bill.businessDate)) /
              10_000,
          ),
        0,
      );
      const baseVnd = bills.length
        ? period === 'day'
          ? 300_000
          : 7_500_000
        : 0;
      const penaltyVnd = 0;
      return {
        id: user.id,
        staffId: user.id,
        staffName: user.fullName,
        rateBp,
        billCount: bills.length,
        baseVnd,
        commissionVnd,
        penaltyVnd,
        netVnd: baseVnd + commissionVnd - penaltyVnd,
      };
    });
}

function Payroll({ entries, isStaff }: { entries: PayrollRow[]; isStaff: boolean }) {
  return (
    <>
      <div className="section-head">
        <h2>{isStaff ? 'Lương của tôi' : 'Lương nhân viên'}</h2>
      </div>
      <div className="card pad payroll-summary">
        <div>
          <small>Tổng lương theo kỳ</small>
          <strong>
            {money(entries.reduce((sum, row) => sum + row.netVnd, 0))}
          </strong>
        </div>
        <span className="pill">{entries.reduce((sum, row) => sum + row.billCount, 0)} bill</span>
      </div>
      <div
        className="payroll-table"
        role="table"
        aria-label="Bảng lương minh họa"
      >
        <div className="payroll-head" role="row">
          {['Nhân viên', '% Hoa hồng', 'Lương', 'Phạt', 'Tổng lương'].map(
            (label) => (
              <span key={label} role="columnheader">
                {label}
              </span>
            ),
          )}
        </div>
        {entries.map((row) => (
          <div className="payroll-person" role="row" key={row.staffId}>
            <div className="person-name" role="rowheader">
              <strong>{row.staffName}</strong>
              <small>{row.billCount} bill trong kỳ</small>
            </div>
            <div role="cell">
              <small>% Hoa hồng</small>
              <strong>{row.rateBp / 100}%</strong>
            </div>
            <div role="cell">
              <small>Lương</small>
              <strong>{money(row.baseVnd)}</strong>
            </div>
            <div role="cell">
              <small>Phạt</small>
              <strong>{money(row.penaltyVnd)}</strong>
            </div>
            <div role="cell" className="total-cell">
              <small>Tổng lương</small>
              <strong>{money(row.netVnd)}</strong>
            </div>
          </div>
        ))}
      </div>
      <p className="note">
        Lương cơ bản, hoa hồng và cách làm tròn đang dùng quy tắc minh họa.
      </p>
    </>
  );
}

function Customers({
  data, session, open,
}: {
  data: WorkspaceData;
  session?: AdminReadSession;
  open: (customer: CustomerSummary) => void;
}) {
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<Array<string | null>>([null]);
  const [localPage, setLocalPage] = useState(0);
  const term = query.trim();
  const cursor = pages[pages.length - 1];
  const load = useCallback(
    (signal: AbortSignal) => getCustomersPage(term, cursor, signal, customerPageSize),
    [term, cursor],
  );
  function updateQuery(value: string) {
    setQuery(value);
    setPages([null]);
    setLocalPage(0);
  }
  function list(customers: CustomerRecord[]) {
    return (
      <div className="customer-list">
        {customers.map((customer) => (
          <CustomerCard key={customer.id} customer={customer} onClick={() => open(customer)} />
        ))}
        {!customers.length && <Empty>Không tìm thấy khách hàng</Empty>}
      </div>
    );
  }
  const local = () => {
    const matched = data.customers.filter((customer) => matchesCustomer(customer, term));
    const totalPages = Math.max(1, Math.ceil(matched.length / customerPageSize));
    const pageIndex = Math.min(localPage, totalPages - 1);
    const slice = matched
      .slice(pageIndex * customerPageSize, (pageIndex + 1) * customerPageSize)
      .map((customer) => localCustomerRecord(customer, data));
    return (
      <>
        {list(slice)}
        {totalPages > 1 && (
          <nav className="audit-pages customer-pages" aria-label="Phân trang khách hàng">
            <button
              className="secondary"
              type="button"
              disabled={pageIndex === 0}
              onClick={() => setLocalPage((current) => Math.max(0, current - 1))}
            >
              Trang trước
            </button>
            <span>Trang {pageIndex + 1}/{totalPages}</span>
            <button
              className="secondary"
              type="button"
              disabled={pageIndex >= totalPages - 1}
              onClick={() => setLocalPage((current) => Math.min(totalPages - 1, current + 1))}
            >
              Trang sau
            </button>
          </nav>
        )}
      </>
    );
  };
  return (
    <>
      <SearchBox label="Tìm tên hoặc số điện thoại" value={query} onChange={updateQuery} />
      {session ? (
        <Phase3Query
          load={load}
          session={session}
          missing={<>{local()}<p className="note">Danh sách gồm khách có lịch đang giữ hoặc bill đang hiệu lực.</p></>}
        >
          {({ items, nextCursor }) => (
            <>
              {list(items)}
              {(pages.length > 1 || nextCursor) && (
                <nav className="audit-pages customer-pages" aria-label="Phân trang khách hàng">
                  <button
                    className="secondary"
                    type="button"
                    disabled={pages.length === 1}
                    onClick={() => setPages((current) => current.slice(0, -1))}
                  >
                    Trang trước
                  </button>
                  <span>Trang {pages.length}</span>
                  <button
                    className="secondary"
                    type="button"
                    disabled={!nextCursor}
                    onClick={() => nextCursor && setPages((current) => [...current, nextCursor])}
                  >
                    Trang sau
                  </button>
                </nav>
              )}
            </>
          )}
        </Phase3Query>
      ) : local()}
      <p className="note">Số lần làm và tổng bill tính từ bill đã duyệt.</p>
    </>
  );
}

function localCustomerRecord(customer: CustomerSummary, data: WorkspaceData): CustomerRecord {
  const latest = data.appointments
    .filter((row) => row.customerId === customer.id)
    .at(-1);
  const liveBills = data.bills.filter(
    (bill) => bill.customer.id === customer.id && bill.status !== 'cancelled',
  );
  const approved = liveBills.filter((bill) => bill.status === 'approved');
  return {
    ...customer,
    latestAppointmentStatus: latest?.status ?? null,
    latestSource: latest?.source ?? null,
    visitCount: approved.length,
    totalVnd: approved.reduce((sum, bill) => sum + bill.totalAmountVnd, 0),
    lastVisitDate: approved[0]?.businessDate ?? null,
    latestStaffName: liveBills[0]?.staffName ?? null,
  };
}

function CustomerCard({ customer, onClick }: { customer: CustomerRecord; onClick: () => void }) {
  const facts = [
    ['Số lần đã làm', customer.visitCount],
    ['Tổng bill đã làm', money(customer.totalVnd)],
    ['Lần làm gần nhất', customer.lastVisitDate
      ? displayDate(customer.lastVisitDate)
      : 'Chưa có bill duyệt'],
    ['Nguồn khách gần nhất', customer.latestSource ? sources[customer.latestSource] : 'Chưa có lịch'],
    ['Nhân viên làm gần nhất', customer.latestStaffName ?? 'Chưa có bill'],
  ];
  return (
    <button type="button" className="card customer-card" onClick={onClick}>
      <span className="customer-title">
        <strong>{customer.fullName}</strong>
        {customer.latestAppointmentStatus === 'cancelled' && (
          <span className="status cancelled">Đã hủy lịch</span>
        )}
      </span>
      <span className="customer-phone">{customer.phoneRaw}</span>
      <span className="customer-facts">
        {facts.map(([label, value]) => (
          <span key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </span>
        ))}
      </span>
    </button>
  );
}

function History({
  title,
  empty,
  items,
}: {
  title: string;
  empty: string;
  items: ReactNode[];
}) {
  return (
    <section className="history-section">
      <h3>
        {title}
        <span>{items.length}</span>
      </h3>
      <div className="card history-list">
        {items.length ? items : <p className="history-empty">{empty}</p>}
      </div>
    </section>
  );
}

function AppointmentHistory({ row }: { row: AppointmentRow }) {
  return (
    <div className="history-row">
      <div>
        <strong>
          {displayDate(row.appointmentDate)} · {row.appointmentTime}
        </strong>
        <small>{row.customer.fullName}</small>
        <small>
          {row.staffName && `${row.staffName} làm · `}Cọc{' '}
          {money(row.depositVnd)}
        </small>
      </div>
      {row.status === 'cancelled' && (
        <span className="status cancelled">Đã hủy lịch</span>
      )}
    </div>
  );
}

function BillHistory({ row }: { row: BillRow }) {
  return (
    <div className="history-row">
      <div>
        <strong>{billDate(row)}</strong>
        <small>{row.customer.fullName}</small>
        <small>{row.staffName} làm</small>
        <small>
          {row.billCode} · {payments[row.paymentMethod]}
        </small>
      </div>
      <div className="history-side">
        <strong>{money(row.totalAmountVnd)}</strong>
        <Status status={row.status} />
      </div>
    </div>
  );
}

export function CustomerHistory({
  customer, data, session,
}: {
  customer: CustomerSummary;
  data: WorkspaceData;
  session?: AdminReadSession;
}) {
  const id = customer.id;
  const load = useCallback((signal: AbortSignal) => getCustomerHistory(id, signal), [id]);
  const visits = () => data.appointments.filter((row) => row.customerId === id);
  const bills = () => data.bills.filter((row) => row.customer.id === id);
  const local = (complete: boolean) => <HistoryDetails
    customer={customer}
    appointments={visits().filter((row) => row.status === 'active')}
    bills={bills().filter((row) => row.status !== 'cancelled')}
    cancellations={complete ? [
      ...visits().filter((row) => row.status === 'cancelled').reverse()
        .map((appointment) => ({ kind: 'appointment' as const, appointment })),
      ...bills().filter((row) => row.status === 'cancelled')
        .map((bill) => ({ kind: 'bill' as const, bill })),
    ] : undefined}
  />;
  if (!session) return local(true);
  return (
    <Phase3Query load={load} session={session} missing={local(false)}>
      {(history) => <HistoryDetails {...history} />}
    </Phase3Query>
  );
}

function HistoryDetails({
  customer, appointments, bills, cancellations,
}: Omit<CustomerHistoryData, 'cancellations'> & {
  cancellations?: CustomerHistoryData['cancellations'];
}) {
  const visits = [...appointments].sort((a, b) => appointmentOrder(b, a));
  return (
    <>
      <div className="card pad customer-history-head">
        <strong>{customer.fullName}</strong>
        <small>{customer.phoneRaw}</small>
      </div>
      <History
        title="Lịch sử đặt lịch"
        empty="Chưa có lịch đang giữ"
        items={visits.map((row) => (
            <AppointmentHistory key={row.id} row={row} />
          ))}
      />
      <History
        title="Lịch sử làm và bill"
        empty="Chưa có bill"
        items={bills.map((row) => (
            <BillHistory key={row.id} row={row} />
          ))}
      />
      {cancellations ? (
        <History
          title="Lịch sử hủy"
          empty="Chưa có lịch hoặc bill hủy"
          items={cancellations.map((row) =>
            row.kind === 'appointment' ? (
              <AppointmentHistory key={`appointment:${row.appointment.id}`} row={row.appointment} />
            ) : (
              <BillHistory key={`bill:${row.bill.id}`} row={row.bill} />
            ),
          )}
        />
      ) : (
        <p className="note">
          Lịch và bill đã hủy sẽ hiển thị khi API lịch sử sẵn sàng.
        </p>
      )}
    </>
  );
}
