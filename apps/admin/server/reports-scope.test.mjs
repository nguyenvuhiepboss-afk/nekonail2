import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clock, origin, setup } from './admin-test-harness.mjs';
import { AdminRepository } from './d1.ts';
import * as d1 from './d1.ts';
import { exportCsv } from './exports.ts';
import { ApiProblem } from './http.ts';
import { payroll } from './payroll.ts';
import { handlePhase3 } from './phase3.ts';

const phase3Fixture = readFileSync(new URL('../fixtures/admin-phase3-demo.sql', import.meta.url), 'utf8');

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

function seedTwoStaffReports(sqlite) {
  sqlite.exec(phase3Fixture);
  sqlite.exec(`
    INSERT INTO commission_history (id, user_id, rate_bp, effective_from, changed_by)
    VALUES ('commission-1-later', 'u1', 5000, '2026-12-20', 'u0');

    INSERT INTO appointments (id, customer_id, appointment_date, appointment_time, source, created_by)
    VALUES
      ('a-u2-dec-20', 'c1', '2026-12-20', '11:30', 'organic', 'u0'),
      ('a-u2-dec-19', 'c2', '2026-12-19', '16:00', 'ads', 'u0');

    INSERT INTO bills (sequence, id, appointment_id, staff_id, business_date, total_amount_vnd, payment_method,
      status, approved_by, approved_at, created_by, created_at)
    VALUES
      (20, 'b-u2-dec-19', 'a-u2-dec-19', 'u2', '2026-12-19', 300000, 'cash',
        'approved', 'u0', '2026-12-19T10:00:00.000Z', 'u0', '2026-12-19T09:00:00.000Z'),
      (21, 'b-u2-dec-20', 'a-u2-dec-20', 'u2', '2026-12-20', 500005, 'bank_transfer',
        'approved', 'u0', '2026-12-20T05:00:00.000Z', 'u0', '2026-12-20T04:00:00.000Z');

    INSERT INTO salary_history (id, staff_id, basis, amount_vnd, effective_from, changed_by)
    VALUES ('phase3-base-u2', 'u2', 'day', 200000, '2026-12-01', 'u0');

    INSERT INTO payroll_adjustments (id, staff_id, adjustment_date, kind, amount_vnd, reason, created_by)
    VALUES ('phase3-penalty-u2', 'u2', '2026-12-20', 'penalty', 25000, 'Điều chỉnh u2', 'u0');
  `);
}

function callPhase3(path, db, repository, actor = 'u1', method = 'GET') {
  return handlePhase3(
    new Request(origin + path, { method, headers: { Origin: origin } }),
    path.split('?')[0],
    db,
    repository,
    actor,
    'req-reports-scope',
    clock,
  );
}

test('resolveStaffScope and payroll reuse identity validation and fail closed for staff without viewerId', async (t) => {
  const { sqlite } = setup(t);
  const db = createDb(sqlite);
  assert.equal(typeof d1.resolveStaffScope, 'function');
  assert.equal(d1.resolveStaffScope({ viewerRole: 'admin' }), null);
  assert.equal(d1.resolveStaffScope({ viewerRole: 'staff', viewerId: 'u1' }), 'u1');
  assert.throws(() => d1.resolveStaffScope({ viewerRole: 'staff' }), /viewerId/);
  assert.throws(() => d1.resolveStaffScope({ viewerRole: 'staff', viewerId: '' }), /viewerId/);
  assert.throws(() => d1.resolveStaffScope({ viewerRole: 'staff', viewerId: '   ' }), /viewerId/);

  await assert.rejects(() => payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, { viewerRole: 'staff' }), /viewerId/);
  await assert.rejects(() => payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, { viewerRole: 'staff', viewerId: '' }), /viewerId/);
  await assert.rejects(() => payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, { viewerRole: 'staff', viewerId: '   ' }), /viewerId/);

  const staffRepo = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  const adminRepo = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });
  assert.equal(staffRepo.staffScope, 'u1');
  assert.deepEqual(staffRepo.viewerOptions, { viewerRole: 'staff', viewerId: 'u1' });
  assert.equal(adminRepo.staffScope, null);
  assert.deepEqual(adminRepo.viewerOptions, { viewerRole: 'admin' });
});

test('payroll scopes monthly and daily reports strictly to the logged-in staff while keeping formulas exact', async (t) => {
  const { sqlite } = setup(t);
  seedTwoStaffReports(sqlite);
  const db = createDb(sqlite);

  const staff1Viewer = { viewerRole: 'staff', viewerId: 'u1' };
  const staff2Viewer = { viewerRole: 'staff', viewerId: 'u2' };
  const adminViewer = { viewerRole: 'admin', viewerId: 'u0' };

  // Monthly report:
  // u1: b1 (410000 @ 12.5% = 51250) + phase3-later (10003 @ 50% = 5002) = 56252; month base 7500000; penalty 10000; net 7546252
  // u2: b-u2-dec-19 (300000 @ 15% = 45000) + b-u2-dec-20 (500005 @ 15% = 75001) = 120001; day base 2*200000=400000; penalty 25000; net 495001
  const m1 = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, staff1Viewer);
  const m2 = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, staff2Viewer);
  const mAdmin = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, null, adminViewer);

  assert.deepEqual(m1.items, [{
    id: 'u1', staffId: 'u1', staffName: 'Linh', rateBp: 5000, billCount: 2,
    baseVnd: 7500000, commissionVnd: 56252, penaltyVnd: 10000, netVnd: 7546252,
  }]);
  assert.deepEqual([m1.billCount, m1.netVnd, m1.nextCursor], [2, 7546252, null]);

  assert.deepEqual(m2.items, [{
    id: 'u2', staffId: 'u2', staffName: 'Mai', rateBp: 1500, billCount: 2,
    baseVnd: 400000, commissionVnd: 120001, penaltyVnd: 25000, netVnd: 495001,
  }]);
  assert.deepEqual([m2.billCount, m2.netVnd, m2.nextCursor], [2, 495001, null]);

  assert.deepEqual([mAdmin.items.length, mAdmin.billCount, mAdmin.netVnd], [2, 4, 7546252 + 495001]);
  assert.deepEqual(mAdmin.items.find((r) => r.id === 'u1'), m1.items[0]);
  assert.deepEqual(mAdmin.items.find((r) => r.id === 'u2'), m2.items[0]);

  // Daily report (2026-12-20):
  const d1 = await payroll(db, '2026-12-20', '2026-12-20', false, null, 50, null, staff1Viewer);
  const d2 = await payroll(db, '2026-12-20', '2026-12-20', false, null, 50, null, staff2Viewer);
  assert.deepEqual(d1.items, [{
    id: 'u1', staffId: 'u1', staffName: 'Linh', rateBp: 5000, billCount: 1,
    baseVnd: 0, commissionVnd: 5002, penaltyVnd: 10000, netVnd: -4998,
  }]);
  assert.deepEqual([d1.billCount, d1.netVnd], [1, -4998]);
  assert.deepEqual(d2.items, [{
    id: 'u2', staffId: 'u2', staffName: 'Mai', rateBp: 1500, billCount: 1,
    baseVnd: 200000, commissionVnd: 75001, penaltyVnd: 25000, netVnd: 250001,
  }]);
  assert.deepEqual([d2.billCount, d2.netVnd], [1, 250001]);

  // Spoofed staffId cannot widen scope
  for (const spoofed of ['u2', 'all', '*']) {
    const res = await payroll(db, '2026-12-01', '2026-12-31', true, spoofed, 50, null, staff1Viewer);
    assert.deepEqual(res, { items: [], nextCursor: null, billCount: 0, netVnd: 0 });
  }
  const ownFiltered = await payroll(db, '2026-12-01', '2026-12-31', true, 'u1', 50, null, staff1Viewer);
  assert.deepEqual(ownFiltered, m1);

  // Passing another staff's id as cursor never leaks their row
  const crossCursor = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, 'u2', staff1Viewer);
  assert.deepEqual(crossCursor.items.map((r) => r.id), ['u1']);
  const crossCursor2 = await payroll(db, '2026-12-01', '2026-12-31', true, null, 50, 'u1', staff2Viewer);
  assert.deepEqual(crossCursor2.items, []);
});

test('handlePhase3 scopes revenue and payroll reports for staff and blocks direct customer report access', async (t) => {
  const { sqlite } = setup(t);
  seedTwoStaffReports(sqlite);
  const db = createDb(sqlite);
  const staff1 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  const staff2 = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u2' });
  const admin = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });

  // Revenue report via handlePhase3
  const rev1 = await (await callPhase3('/api/reports/revenue?from=2026-12-01&to=2026-12-31', db, staff1, 'u1')).json();
  const rev2 = await (await callPhase3('/api/reports/revenue?from=2026-12-01&to=2026-12-31', db, staff2, 'u2')).json();
  const revSpoof = await (await callPhase3('/api/reports/revenue?from=2026-12-01&to=2026-12-31&staffId=u2', db, staff1, 'u1')).json();
  assert.deepEqual(rev1.data, { approvedCount: 2, revenueVnd: 420003, cashVnd: 410000, bankTransferVnd: 10003 });
  assert.deepEqual(rev2.data, { approvedCount: 2, revenueVnd: 800005, cashVnd: 300000, bankTransferVnd: 500005 });
  assert.deepEqual(revSpoof.data, { approvedCount: 0, revenueVnd: 0, cashVnd: 0, bankTransferVnd: 0 });

  // Payroll report via handlePhase3
  const pay1 = await (await callPhase3('/api/reports/payroll?from=2026-12-01&to=2026-12-31', db, staff1, 'u1')).json();
  const pay2 = await (await callPhase3('/api/reports/payroll?from=2026-12-01&to=2026-12-31', db, staff2, 'u2')).json();
  const paySpoof = await (await callPhase3('/api/reports/payroll?from=2026-12-01&to=2026-12-31&staffId=u2', db, staff1, 'u1')).json();
  const payAdmin = await (await callPhase3('/api/reports/payroll?from=2026-12-01&to=2026-12-31', db, admin, 'u0')).json();
  assert.deepEqual(pay1.data.items.map((r) => r.id), ['u1']);
  assert.equal(pay1.data.netVnd, 7546252);
  assert.deepEqual(pay2.data.items.map((r) => r.id), ['u2']);
  assert.equal(pay2.data.netVnd, 495001);
  assert.deepEqual(paySpoof.data, { items: [], nextCursor: null, billCount: 0, netVnd: 0 });
  assert.equal(payAdmin.data.items.length, 2);

  // Customer routes blocked with 403 before touching repository reads
  let customerReads = 0;
  const guardedStaff = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  guardedStaff.listCustomers = async () => { customerReads++; throw new Error('must not query customers'); };
  guardedStaff.getCustomerHistory = async () => { customerReads++; throw new Error('must not query customer history'); };

  for (const [path, method] of [
    ['/api/customers', 'GET'],
    ['/api/customers?q=a', 'GET'],
    ['/api/customers/c1', 'GET'],
    ['/api/customers/invalid-id', 'GET'],
    ['/api/customers', 'POST'],
  ]) {
    await assert.rejects(
      () => callPhase3(path, db, guardedStaff, 'u1', method),
      (err) => err instanceof ApiProblem && err.status === 403 && err.code === 'FORBIDDEN',
      `${method} ${path}`,
    );
  }
  assert.equal(customerReads, 0);

  // Admin can still access customers
  const customersRes = await callPhase3('/api/customers', db, admin, 'u0');
  assert.equal(customersRes.status, 200);
});

test('exportCsv blocks customers.csv for staff before querying customers or touching rate limits/audit', async (t) => {
  const { sqlite } = setup(t);
  const db = createDb(sqlite);
  let reads = 0;
  const staffRepo = new AdminRepository(db, { viewerRole: 'staff', viewerId: 'u1' });
  staffRepo.listCustomers = async () => { reads++; throw new Error('must not query customers'); };

  await assert.rejects(
    () => exportCsv('customers', new URLSearchParams(), {}, db, staffRepo, 'u0', 'req-export-block', clock()),
    (err) => err instanceof ApiProblem && err.status === 403 && err.code === 'FORBIDDEN',
  );
  assert.equal(reads, 0);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'export.customers'").get().n, 0);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_write_windows').get().n, 0);
});

test('phase 3 settings reject staff reads and writes before validating settings inputs', async (t) => {
  const { sqlite } = setup(t);
  const db = createDb(sqlite);
  for (const actor of ['u1', 'u2']) {
    const staff = new AdminRepository(db, { viewerRole: 'staff', viewerId: actor });
    for (const [method, path] of [
      ['GET', '/api/store'],
      ['PATCH', '/api/store'],
      ['GET', '/api/users'],
      ['POST', '/api/users'],
      ['PATCH', `/api/users/${actor}`],
      ['PATCH', '/api/users/u0'],
      ['POST', '/api/users/u2/commissions'],
    ]) {
      await assert.rejects(
        () => callPhase3(path, db, staff, actor, method),
        (err) => err instanceof ApiProblem && err.status === 403 && err.code === 'FORBIDDEN',
        `${actor}: ${method} ${path}`,
      );
    }
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM admin_write_windows').get().n, 0);
  const admin = new AdminRepository(db, { viewerRole: 'admin', viewerId: 'u0' });
  const response = await callPhase3('/api/store', db, admin, 'u0');
  assert.equal((await response.json()).data.name, 'Neko Nail');
});
