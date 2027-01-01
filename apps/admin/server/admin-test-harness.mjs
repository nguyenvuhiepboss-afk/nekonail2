import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleAdminRequest } from './api.ts';
import { sessionCookie } from './auth.ts';

export const origin = 'https://preview.example.invalid';
export const clock = () => new Date('2026-12-19T17:05:00.000Z');

export function seedAdminTestSession(sqlite, userId, now) {
  const token = randomBytes(32).toString('hex');
  const tokenDigest = createHash('sha256').update(token).digest('hex');
  sqlite.prepare("INSERT INTO admin_credentials (user_id, username, password_hash) VALUES (?, ?, 'test-only')").run(userId, 'fixture-' + userId);
  sqlite.prepare('INSERT INTO admin_sessions VALUES (?, ?, ?)').run(tokenDigest, userId, now.getTime() / 1000 + 3600);
  return sessionCookie + '=' + token;
}

export function setup(t, options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
  sqlite.exec(options.fixture ?? readFileSync(new URL('../fixtures/admin-demo.sql', import.meta.url), 'utf8'));
  sqlite.exec("INSERT INTO users (id, full_name, email_normalized, role) VALUES ('u4', 'Admin 2', 'admin2@example.invalid', 'admin')");
  const sessions = new Map();
  for (const [userId, actor] of [['u0', 'demo-admin'], ['u1', 'u1'], ['u2', 'u2'], ['u3', 'demo-locked'], ['u4', 'admin-two']]) {
    // Seed session rows directly for business tests. Sign-in is tested separately with real hashes.
    sessions.set(actor, seedAdminTestSession(sqlite, userId, clock()));
  }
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

  function request(path, init = {}) {
    return handleAdminRequest(new Request(origin + path, init), db,
      () => Promise.resolve(new Response('shell')), { phase2: true, images, now: clock, ...options });
  }

  async function api(path, method = 'GET', payload, key, subject = 'demo-admin') {
    const headers = new Headers({ Origin: origin });
    if (sessions.has(subject)) headers.set('Cookie', sessions.get(subject));
    if (key) headers.set('Idempotency-Key', key);
    if (payload !== undefined) headers.set('Content-Type',
      method === 'PUT' ? (payload instanceof Blob ? payload.type : 'image/webp') : 'application/json');
    const body = payload === undefined || method === 'PUT' ? payload : JSON.stringify(payload);
    const response = await request('/api' + path, { method, headers, body });
    const value = response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.arrayBuffer();
    return { status: response.status, ...value, bytes: value instanceof ArrayBuffer ? value : undefined, headers: response.headers };
  }

  return { api, db, sqlite, images, request, stored };
}

