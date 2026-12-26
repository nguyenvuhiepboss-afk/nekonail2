import { Fragment } from 'react';
import type { TodaySummary } from './adminApi';
import { Icon } from './Icons';
import {
  billDate,
  compactMoney,
  money,
  type AppointmentRow,
  type BillRow,
} from './model';
import { Heading, Metric } from './ui';

export default function Home({
  today,
  localTime,
  appointments,
  bills,
  summary,
  workspaceReady,
  demo,
  isStaff = false,
  showCalendar,
  addAppointment,
  chooseBill,
  showPending,
}: {
  today: string;
  localTime: string;
  appointments: AppointmentRow[];
  bills: BillRow[];
  summary?: TodaySummary;
  workspaceReady: boolean;
  demo: boolean;
  isStaff?: boolean;
  showCalendar: () => void;
  addAppointment?: () => void;
  chooseBill?: () => void;
  showPending: (id?: string) => void;
}) {
  const scheduled = appointments.filter(
    (appointment) =>
      appointment.status === 'active' && appointment.appointmentDate === today,
  );
  const upcoming = scheduled.filter(
    (appointment) => appointment.appointmentTime >= localTime,
  );
  const approved = bills.filter(
    (bill) => bill.status === 'approved' && bill.businessDate === today,
  );
  const revenue =
    summary?.revenueVnd ??
    approved.reduce((sum, bill) => sum + bill.totalAmountVnd, 0);
  const pending =
    summary?.pendingBills ?? bills.filter((bill) => bill.status === 'pending');

  return (
    <section
      className="page active"
      id="page-home"
      aria-labelledby="title-home"
    >
      <Heading
        kicker="Tổng quan cửa hàng"
        title="Hôm nay tại Neko"
        subtitle="Lịch và giao dịch cần theo dõi"
        id="title-home"
        demo={demo}
      />
      {workspaceReady && (
        <div className="metrics home-metrics">
          <Metric
            label={isStaff ? 'Doanh thu của tôi hôm nay' : 'Doanh thu hôm nay'}
            value={compactMoney(revenue)}
            caption={`${summary?.approvedCount ?? approved.length} bill đã duyệt`}
            featured
          />
          <button
            className="card metric home-pending-metric"
            type="button"
            onClick={showCalendar}
          >
            <span className="label">Lịch hẹn hôm nay</span>
            <strong>{summary?.activeCount ?? scheduled.length}</strong>
            <small>{upcoming.length} lịch sắp tới</small>
          </button>
          <button
            className="card metric home-pending-metric"
            type="button"
            onClick={() => showPending()}
          >
            <span className="label">Bill chờ duyệt</span>
            <strong>{summary?.pendingCount ?? pending.length}</strong>
            <small>Cần kiểm tra</small>
          </button>
        </div>
      )}
      {(addAppointment || chooseBill) && (
        <>
          <div className="section-head">
            <h2>Thao tác nhanh</h2>
          </div>
          <div className="quick">
            {addAppointment && (
              <button className="primary" type="button" onClick={addAppointment}>
                <Icon name="plus" />
                <span>Thêm lịch hẹn</span>
              </button>
            )}
            {chooseBill && (
              <button className="secondary" type="button" onClick={chooseBill}>
                <Icon name="bill" />
                <span>Ghi bill mới</span>
              </button>
            )}
          </div>
        </>
      )}
      {workspaceReady && (
        <div className="dashboard-grid">
          <div>
            <div className="section-head">
              <h2>Lịch tiếp theo</h2>
              <button
                className="text-button"
                type="button"
                onClick={showCalendar}
              >
                Xem lịch
              </button>
            </div>
            <div className="card pad stack">
              {upcoming.slice(0, 3).map((appointment, index) => (
                <Fragment key={appointment.id}>
                  {index > 0 && <hr className="divider" />}
                  <div className="appointment">
                    <div className="time">{appointment.appointmentTime}</div>
                    <div className="appt-body">
                      <h3>{appointment.customer.fullName}</h3>
                      <p>
                        {appointment.staffName
                          ? `${appointment.staffName} phụ trách`
                          : 'Chưa có bill'}
                      </p>
                    </div>
                  </div>
                </Fragment>
              ))}
              {!upcoming.length && (
                <p className="note compact-note">
                  Hôm nay không còn lịch sắp tới.
                </p>
              )}
            </div>
          </div>
          <div>
            <div className="section-head">
              <h2>Bill chờ duyệt</h2>
              <button
                className="text-button"
                type="button"
                onClick={() => showPending()}
              >
                Xem bill
              </button>
            </div>
            <div className="card pad">
              {pending.map((bill, index) => (
                <Fragment key={bill.id}>
                  {index > 0 && <hr className="divider" />}
                  <button
                    className="home-pending-row"
                    type="button"
                    onClick={() => showPending(bill.id)}
                  >
                    <span className="row-label">
                      <strong>
                        {bill.billCode} · {bill.customer.fullName}
                      </strong>
                      <small>{billDate(bill)}</small>
                    </span>
                    <span className="amount">{money(bill.totalAmountVnd)}</span>
                  </button>
                </Fragment>
              ))}
              {!pending.length && (
                <p className="note compact-note">Không có bill chờ duyệt.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
