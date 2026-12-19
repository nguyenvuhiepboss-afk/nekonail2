import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleAdminRequest } from './api.ts';

const origin = 'https://preview.example.invalid';
export const issuer = 'https://identity.example.invalid';
export const clock = () => new Date('2026-12-19T17:05:00.000Z');

export function setup(t, options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
  sqlite.exec(options.fixture ?? readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  sqlite.prepare("INSERT INTO users (id, full_name, email_normalized, identity_issuer, identity_sub, role) VALUES ('u4', 'Admin 2', 'admin2@example.invalid', ?, 'admin-two', 'admin')").run(issuer);
  const prepare = (sql, values = []) => {
    const rows = () => sqlite.prepare(sql).all(...values);
    return {
      bind: (...bound) => prepare(sql, bound),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      execute: () => ({ results: rows() }),
    };
  };
  const db = {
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
  const stored = new Map();
  const images = {
    async head(id) { return stored.get(id) ?? null; },
    async put(id, bytes, metadata) {
      if (stored.has(id)) return null;
      const value = { ...metadata, size: bytes.byteLength, bytes };
      stored.set(id, value);
      return value;
    },
    async get(id) {
      const value = stored.get(id);
      return value ? { ...value, body: new Response(value.bytes).body } : null;
    },
  };

  async function api(path, method = 'GET', payload, key, subject = 'demo-admin') {
    const headers = new Headers({ Origin: origin });
    if (key) headers.set('Idempotency-Key', key);
    if (payload !== undefined) headers.set('Content-Type', method === 'PUT' ? 'image/webp' : 'application/json');
    const body = payload === undefined || method === 'PUT' ? payload : JSON.stringify(payload);
    const response = await handleAdminRequest(new Request(origin + '/api' + path, { method, headers, body }), db,
      async () => subject ? { issuer, subject, email: '', emailVerified: false } : null,
      () => Promise.resolve(new Response('shell')), { phase2: true, images, now: clock, ...options });
    const value = response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.arrayBuffer();
    return { status: response.status, ...value, bytes: value instanceof ArrayBuffer ? value : undefined, headers: response.headers };
  }

  return { api, sqlite, images };
}

