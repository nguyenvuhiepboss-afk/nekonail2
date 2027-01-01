export const auditCategories = {
  all: 'Tất cả',
  appointment: 'Lịch hẹn',
  bill: 'Bill',
  settings: 'Cài đặt',
} as const;

export type AuditCategory = keyof typeof auditCategories;

export const auditFields = {
  appointmentDate: 'Ngày hẹn',
  appointmentTime: 'Giờ hẹn',
  source: 'Nguồn khách',
  depositVnd: 'Tiền cọc',
  businessDate: 'Ngày làm',
  totalAmountVnd: 'Tổng tiền bill',
  paymentMethod: 'Thanh toán',
  staffName: 'Nhân viên',
  status: 'Trạng thái',
  imageNumber: 'Ảnh số',
  imageState: 'Trạng thái ảnh',
  role: 'Quyền',
  isActive: 'Tài khoản',
  rateBp: 'Tỷ lệ hoa hồng',
  effectiveFrom: 'Hiệu lực từ',
  name: 'Tên cửa hàng',
  address: 'Địa chỉ cửa hàng',
  openTime: 'Giờ mở cửa',
  closeTime: 'Giờ đóng cửa',
} as const;

export type AuditField = keyof typeof auditFields;
export type AuditValue = Exclude<AuditScalar, null>;
type AuditScalar = string | number | null;

export const auditActions = {
  'appointment.create': { category: 'appointment', label: 'Tạo lịch hẹn', fields: ['appointmentDate', 'appointmentTime', 'source', 'depositVnd', 'status'] },
  'appointment.update': { category: 'appointment', label: 'Sửa lịch hẹn', fields: ['appointmentDate', 'appointmentTime', 'source', 'depositVnd'] },
  'appointment.cancel': { category: 'appointment', label: 'Hủy lịch hẹn', fields: ['status'] },
  'bill.create': { category: 'bill', label: 'Lên bill', fields: ['businessDate', 'totalAmountVnd', 'paymentMethod', 'staffName', 'status'] },
  'bill.approve': { category: 'bill', label: 'Duyệt bill', fields: ['status'] },
  'bill.cancel': { category: 'bill', label: 'Hủy bill', fields: ['status'] },
  'bill.image.add': { category: 'bill', label: 'Thêm ảnh vào bill', fields: [] },
  'bill.image.ready': { category: 'bill', label: 'Tải ảnh bill', fields: ['imageNumber', 'imageState'] },
  'user.create': { category: 'settings', label: 'Tạo tài khoản', fields: ['role', 'isActive'] },
  'user.update': { category: 'settings', label: 'Đổi quyền hoặc trạng thái tài khoản', fields: ['role', 'isActive'] },
  'user.password.reset': { category: 'settings', label: 'Đặt lại mật khẩu nhân viên', fields: [] },
  'user.commission.create': { category: 'settings', label: 'Cập nhật hoa hồng', fields: ['rateBp', 'effectiveFrom'] },
  'store.update': { category: 'settings', label: 'Cập nhật cửa hàng', fields: ['name', 'address', 'openTime', 'closeTime'] },
} as const satisfies Record<string, {
  category: Exclude<AuditCategory, 'all'>;
  label: string;
  fields: readonly AuditField[];
}>;

export type AuditAction = keyof typeof auditActions;

export type AuditHistoryEntry = {
  id: string;
  action: AuditAction;
  actorName: string;
  createdAt: string;
  entityId: string;
  entityLabel: string | null;
  customerPhone: string | null;
  changes: Array<{ field: AuditField; before: AuditScalar; after: AuditScalar }>;
};
