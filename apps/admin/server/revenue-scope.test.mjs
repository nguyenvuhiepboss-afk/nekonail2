import assert from 'node:assert/strict';
import test from 'node:test';
import { setup } from './admin-test-harness.mjs';
import { AdminRepository } from './d1.ts';

function createDb(sqlite) {
  const prepare = (sql, values = []) => {
    const rows = () => sqlite.prepare(sql).all(...values);
    return {
      bind: (...bound) => prepare(sql, bound),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  return {
    prepare,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function seedTwoStaffBills(sqlite) {
  // Base fixture (admin-demo.sql):
  // - b1 (u1, 2026-12-19, 410000, cash, approved)
  // - b2 (u2, 2026-12-19, 280000, bank_transfer, pending)
  // - b3 (u1, 2026-12-19, 190000, cash, cancelled)
  sqlite.exec(`
    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, deposit_vnd, status, created_by)
    VALUES
      ('a-u1-bt', 'c1', '2026-12-20', '09:00', 'organic', 0, 'active', 'u0'),
      ('a-u1-pend', 'c2', '2026-12-20', '10:00', 'ads', 0, 'active', 'u0'),
      ('a-u2-app-cash', 'c1', '2026-12-19', '13:00', 'walk_in', 0, 'active', 'u0'),
      ('a-u2-app-bt', 'c2', '2026-12-20', '11:00', 'organic', 0, 'active', 'u0'),
      ('a-u2-cancel', 'c2', '2026-12-20', '14:00', 'organic', 0, 'active', 'u0');

    INSERT INTO bills (sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
      status, approved_by, approved_at, cancelled_by, cancelled_at, cancel_reason, created_by, created_at)
    VALUES
      (10, 'b-u1-bt', 'a-u1-bt', 'u1', '2026-12-20', 220000, 'bank_transfer',
        'approved', 'u0', '2026-12-20T03:00:00.000Z', NULL, NULL, NULL, 'u0', '2026-12-20T02:00:00.000Z'),
      (11, 'b-u1-pend', 'a-u1-pend', 'u1', '2026-12-20', 150000, 'cash',
        'pending', NULL, NULL, NULL, NULL, NULL, 'u0', '2026-12-20T02:30:00.000Z'),
      (12, 'b-u2-app-cash', 'a-u2-app-cash', 'u2', '2026-12-19', 300000, 'cash',
        'approved', 'u0', '2026-12-19T07:00:00.000Z', NULL, NULL, NULL, 'u0', '2026-12-19T06:00:00.000Z'),
      (13, 'b-u2-app-bt', 'a-u2-app-bt', 'u2', '2026-12-20', 500000, 'bank_transfer',
        'approved', 'u0', '2026-12-20T05:00:00.000Z', NULL, NULL, NULL, 'u0', '2026-12-20T04:00:00.000Z'),
      (14, 'b-u2-cancel', 'a-u2-cancel', 'u2', '2026-12-20', 990000, 'cash',
        'cancelled', NULL, NULL, 'u0', '2026-12-20T06:00:00.000Z', 'Khách hủy', 'u0', '2026-12-20T05:30:00.000Z');
  `);
}

test('AdminRepository fails closed when viewerRole is staff without a viewerId', (t) => {
  const { sqlite } = setup(t);
  const db = createDb(sqlite);
  assert.throws(() => new AdminRepository(db, { viewerRole: 'staff' }), /viewerId/);
  assert.throws(() => new AdminRepository(db, { viewerRole: 'staff', viewerId: '' }), /viewerId/);
  assert.throws(() => new AdminRepository(db, { viewerRole: 'staff', viewerId: '   ' }), /viewerId/);
  assert.doesNotThrow(() => new AdminRepository(db, { viewerRole: 'admin' }));
  assert.doesNotThrow(() => new AdminRepository(db));
});

test('getRevenue scopes totals strictly to logged-in staff and ignores attempts to widen via staffId', async (t) => {
  const { sqlite } = setup(t);
  seedTwoStaffBills(sqlite);
  const db = createDb(sqlite);
  const staff1 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  const staff2 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u2' });
  const admin = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });

  // Full range 2026-12-19..2026-12-20
  assert.deepEqual(await staff1.getRevenue('2026-12-19', '2026-12-20'), {
    approvedCount: 2, revenueVnd: 630000, cashVnd: 410000, bankTransferVnd: 220000,
  });
  assert.deepEqual(await staff2.getRevenue('2026-12-19', '2026-12-20'), {
    approvedCount: 2, revenueVnd: 800000, cashVnd: 300000, bankTransferVnd: 500000,
  });
  assert.deepEqual(await admin.getRevenue('2026-12-19', '2026-12-20'), {
    approvedCount: 4, revenueVnd: 1430000, cashVnd: 710000, bankTransferVnd: 720000,
  });

  // Own staffId matches default
  assert.deepEqual(await staff1.getRevenue('2026-12-19', '2026-12-20', 'u1'), {
    approvedCount: 2, revenueVnd: 630000, cashVnd: 410000, bankTransferVnd: 220000,
  });
  // Other staffId or bogus value cannot widen scope
  for (const spoofed of ['u2', 'all', '*']) {
    assert.deepEqual(await staff1.getRevenue('2026-12-19', '2026-12-20', spoofed), {
      approvedCount: 0, revenueVnd: 0, cashVnd: 0, bankTransferVnd: 0,
    });
  }
  assert.deepEqual(await staff2.getRevenue('2026-12-19', '2026-12-20', 'u1'), {
    approvedCount: 0, revenueVnd: 0, cashVnd: 0, bankTransferVnd: 0,
  });
});

test('getToday scopes revenue, approvedCount, pendingCount, and pendingBills to logged-in staff', async (t) => {
  const { sqlite } = setup(t);
  seedTwoStaffBills(sqlite);
  const db = createDb(sqlite);
  const staff1 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  const staff2 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u2' });
  const admin = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });

  const today1 = await staff1.getToday('2026-12-20', '00:05');
  const rev1 = await staff1.getRevenue('2026-12-20', '2026-12-20');
  assert.equal(today1.approvedCount, rev1.approvedCount);
  assert.equal(today1.revenueVnd, rev1.revenueVnd);
  assert.equal(today1.revenueVnd, 220000);
  assert.equal(today1.pendingCount, 1);
  assert.deepEqual(today1.pendingBills.map((b) => b.id), ['b-u1-pend']);
  assert.equal(today1.pendingBills[0].customer.phoneRaw, '000xxx0002');

  const today2 = await staff2.getToday('2026-12-20', '00:05');
  const rev2 = await staff2.getRevenue('2026-12-20', '2026-12-20');
  assert.equal(today2.approvedCount, rev2.approvedCount);
  assert.equal(today2.revenueVnd, rev2.revenueVnd);
  assert.equal(today2.revenueVnd, 500000);
  assert.equal(today2.pendingCount, 1);
  assert.deepEqual(today2.pendingBills.map((b) => b.id), ['b2']);
  assert.equal(today2.pendingBills[0].customer.phoneRaw, '000xxx0001');

  const todayAdmin = await admin.getToday('2026-12-20', '00:05');
  assert.equal(todayAdmin.approvedCount, 2);
  assert.equal(todayAdmin.revenueVnd, 720000);
  assert.equal(todayAdmin.pendingCount, 2);
  assert.deepEqual(todayAdmin.pendingBills.map((b) => b.id), ['b-u1-pend', 'b2']);
});

test('listBills, getBill, and exportBills enforce staff ownership across totals, filters, cursors, and CSV rows', async (t) => {
  const { sqlite } = setup(t);
  seedTwoStaffBills(sqlite);
  const db = createDb(sqlite);
  const staff1 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  const staff2 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u2' });
  const admin = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });

  // Staff 1 sees only u1's non-cancelled bills (b-u1-pend, b-u1-bt, b1) = 780,000
  const bills1 = await staff1.listBills({ from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual([bills1.count, bills1.totalVnd], [3, 780000]);
  assert.deepEqual(bills1.items.map((b) => b.id), ['b-u1-pend', 'b-u1-bt', 'b1']);
  assert.ok(bills1.items.every((b) => b.staffId === 'u1'));

  // Staff 2 sees only u2's non-cancelled bills (b-u2-app-bt, b-u2-app-cash, b2) = 1,080,000
  const bills2 = await staff2.listBills({ from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual([bills2.count, bills2.totalVnd], [3, 1080000]);
  assert.deepEqual(bills2.items.map((b) => b.id), ['b-u2-app-bt', 'b-u2-app-cash', 'b2']);
  assert.ok(bills2.items.every((b) => b.staffId === 'u2'));

  // Admin sees all 6 non-cancelled bills = 1,860,000
  const adminBills = await admin.listBills({ from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual([adminBills.count, adminBills.totalVnd], [6, 1860000]);

  // Status filter stays scoped
  const approved1 = await staff1.listBills({ status: 'approved', from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual([approved1.count, approved1.totalVnd], [2, 630000]);
  const pending1 = await staff1.listBills({ status: 'pending', from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual([pending1.count, pending1.totalVnd], [1, 150000]);

  // Spoofed staffId cannot widen scope
  const spoofed1 = await staff1.listBills({ staffId: 'u2', from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual(spoofed1, { items: [], nextCursor: null, count: 0, totalVnd: 0 });
  const spoofedAll = await staff1.listBills({ staffId: 'all', from: '2026-12-19', to: '2026-12-20' });
  assert.deepEqual(spoofedAll, { items: [], nextCursor: null, count: 0, totalVnd: 0 });

  // Passing a cursor from another staff's bill still never exposes other staff rows
  const u2Page = await staff2.listBills({ limit: 1 });
  assert.ok(u2Page.nextCursor);
  const crossCursor = await staff1.listBills({ cursor: u2Page.nextCursor, limit: 10 });
  assert.ok(crossCursor.items.every((b) => b.staffId === 'u1'));
  assert.deepEqual([crossCursor.count, crossCursor.totalVnd], [3, 780000]);

  // getBill enforces ownership (including pending and cancelled bills)
  assert.equal((await staff1.getBill('b1')).id, 'b1');
  assert.equal((await staff1.getBill('b1')).customer.phoneRaw, '000xxx0001');
  assert.equal((await staff1.getBill('b3')).id, 'b3');
  assert.equal(await staff1.getBill('b2'), null);
  assert.equal(await staff1.getBill('b-u2-app-cash'), null);
  assert.equal(await staff1.getBill('b-u2-cancel'), null);
  assert.equal(await staff2.getBill('b1'), null);
  assert.equal(await staff2.getBill('b3'), null);
  assert.equal((await staff2.getBill('b-u2-app-cash')).id, 'b-u2-app-cash');
  assert.equal((await admin.getBill('b1')).customer.phoneRaw, '000 000 0001');
  assert.equal((await admin.getBill('b2')).id, 'b2');

  // exportBills enforces ownership and ignores spoofed staffId
  const export1 = await staff1.exportBills({ from: '2026-12-19', to: '2026-12-20' }, 100);
  assert.equal(export1.length, 3);
  assert.ok(export1.every((r) => r.staffName === 'Linh'));
  assert.ok(export1.every((r) => r.customerPhone.includes('xxx')));
  const exportSpoofed = await staff1.exportBills({ staffId: 'u2', from: '2026-12-19', to: '2026-12-20' }, 100);
  assert.deepEqual(exportSpoofed, []);
  const exportAdmin = await admin.exportBills({ from: '2026-12-19', to: '2026-12-20' }, 100);
  assert.equal(exportAdmin.length, 6);
});

test('HTTP routes reject duplicate staffId query parameters', async (t) => {
  const { api } = setup(t);
  for (const path of [
    '/bills?staffId=u1&staffId=u2',
    '/bills.csv?staffId=u1&staffId=u2',
    '/reports/revenue?from=2026-12-19&to=2026-12-20&staffId=u1&staffId=u2',
    '/reports/payroll?from=2026-12-19&to=2026-12-19&staffId=u1&staffId=u2',
  ]) {
    const response = await api(path);
    assert.equal(response.status, 422, path);
  }
});
