import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isMaskedPhone, matchesCustomer } from './model.ts';

const srcDir = dirname(fileURLToPath(import.meta.url));
const readSrc = (file) => readFileSync(join(srcDir, file), 'utf8');

test('isMaskedPhone recognizes masked values and allows full phone inputs', () => {
  for (const masked of [
    '093xxx8907',
    '09xxx25',
    'xxx',
    '093 XXX 8907',
    '093***8907',
    '******8907',
    '093•••8907',
    '093…8907',
  ]) {
    assert.equal(isMaskedPhone(masked), true, masked);
  }

  for (const validOrEmpty of [
    '',
    '   ',
    '0931238907',
    '093 123 8907',
    '+84 931 238 907',
    '093-123-8907',
  ]) {
    assert.equal(isMaskedPhone(validOrEmpty), false, validOrEmpty);
  }
});

test('matchesCustomer blocks phone probing when allowPhone is false while keeping admin matching', () => {
  const customer = {
    id: 'c1',
    fullName: 'Khách An',
    phoneRaw: '093xxx8907',
  };
  const namedWithDigits = {
    id: 'c2',
    fullName: 'Lan 09',
    phoneRaw: '091xxx2222',
  };

  // Staff mode (allowPhone: false)
  assert.equal(matchesCustomer(customer, '', { allowPhone: false }), true);
  assert.equal(matchesCustomer(customer, '   ', { allowPhone: false }), true);
  assert.equal(matchesCustomer(customer, 'an', { allowPhone: false }), true);
  assert.equal(matchesCustomer(customer, '093', { allowPhone: false }), false);
  assert.equal(matchesCustomer(customer, '0 9', { allowPhone: false }), false);
  assert.equal(matchesCustomer(customer, '8907', { allowPhone: false }), false);
  assert.equal(matchesCustomer(customer, '093xxx8907', { allowPhone: false }), false);
  assert.equal(matchesCustomer(customer, 'xxx', { allowPhone: false }), false);
  assert.equal(matchesCustomer(customer, '0', { allowPhone: false }), false);
  assert.equal(matchesCustomer(namedWithDigits, '09', { allowPhone: false }), false);
  assert.equal(matchesCustomer(namedWithDigits, 'Lan 1', { allowPhone: false }), false);
  assert.equal(matchesCustomer(namedWithDigits, 'Lan', { allowPhone: false }), true);

  // Admin / demo default (allowPhone: true)
  assert.equal(matchesCustomer(customer, '093'), true);
  assert.equal(matchesCustomer(customer, '8907'), true);
  assert.equal(matchesCustomer(customer, '093xxx8907'), true);
  assert.equal(matchesCustomer(customer, 'an'), true);
});

test('frontend sources have no tel links, clipboard copy of phones, or phone edits on existing records', () => {
  const uiFiles = [
    'App.tsx',
    'Home.tsx',
    'Calendar.tsx',
    'Bills.tsx',
    'Reports.tsx',
    'Settings.tsx',
    'AccessWorkspace.tsx',
    'adminApi.ts',
    'useAdminActions.ts',
    'useDemo.ts',
    'ui.tsx',
  ];

  for (const file of uiFiles) {
    const content = readSrc(file);
    assert.doesNotMatch(content, /href\s*=\s*["'{`]*\s*tel:/i, `${file} must not expose tel: links`);
    assert.doesNotMatch(content, /window\.open\([^)]*tel:/i, `${file} must not open tel: links`);
    assert.doesNotMatch(content, /navigator\.clipboard|execCommand\(\s*['"]copy['"]/i, `${file} must not copy phone numbers`);
    assert.doesNotMatch(content, /data-phone|localStorage|sessionStorage/i, `${file} must not persist/embed phone numbers`);
  }

  const adminApi = readSrc('adminApi.ts');
  const changeType = adminApi.match(/export type AppointmentChange =[\s\S]*?;/)?.[0] ?? '';
  assert.ok(changeType.length > 0);
  assert.doesNotMatch(changeType, /phoneRaw/, 'AppointmentChange must not include phoneRaw');

  const calendar = readSrc('Calendar.tsx');
  const editAppointment = calendar.slice(calendar.indexOf('export function EditAppointment'));
  assert.doesNotMatch(editAppointment, /name=["']phone["']|type=["']tel["']/, 'EditAppointment must not render a phone input');
  assert.match(calendar, /isMaskedPhone/, 'InlineAppointment must guard against masked phone input');

  const bills = readSrc('Bills.tsx');
  assert.doesNotMatch(bills, /name=["']phone["']|type=["']tel["']/, 'Bills must not render a phone input');

  const settings = readSrc('Settings.tsx');
  assert.match(settings, /isMaskedPhone/, 'CreateAccount must guard against masked phone input');
});
