import assert from 'node:assert/strict';
import test from 'node:test';
import { googleDriveImages } from './drive-images.ts';
import { setup } from './admin-test-harness.mjs';

const folderId = 'fixture-folder-id';
const credentials = {
  clientId: 'fixture-client-id-secret',
  clientSecret: 'fixture-client-secret-value',
  refreshToken: 'fixture-refresh-token-value',
};
const sensitiveSecrets = [
  credentials.clientId,
  credentials.clientSecret,
  credentials.refreshToken,
  folderId,
  'bearer-secret-token',
  'Authorization',
  'oauth2.googleapis.com',
  'googleapis.com',
  'raw-response-body-secret',
  'secret-error-message',
  'bill-sensitive-id',
  'image-sensitive-id',
];

function captureConsoleError(fn) {
  const logs = [];
  const original = console.error;
  console.error = (...args) => {
    logs.push(args.map(String).join(' '));
  };
  return Promise.resolve()
    .then(fn)
    .finally(() => { console.error = original; })
    .then((result) => ({ result, logs }));
}

function assertNoSecrets(logs) {
  const joined = logs.join('\n');
  for (const secret of sensitiveSecrets) {
    assert.equal(joined.includes(secret), false, `log leaked sensitive value: ${secret}`);
  }
}

test('default fetch invokes globalThis.fetch with globalThis receiver (no Illegal invocation)', async () => {
  const originalFetch = globalThis.fetch;
  let seenContentType = '';
  let seenRedirect = '';
  let seenHasSignal = false;
  globalThis.fetch = async function (input, init) {
    if (this !== globalThis) throw new TypeError('Illegal invocation');
    const url = new URL(input);
    seenRedirect = init.redirect;
    seenHasSignal = Boolean(init.signal);
    if (url.origin === 'https://oauth2.googleapis.com') {
      seenContentType = new Headers(init.headers).get('content-type') ?? '';
      return Response.json({ access_token: 'bearer-secret-token' });
    }
    return Response.json({ ids: ['drive-id-1'] });
  };
  try {
    const store = googleDriveImages(folderId, credentials);
    const id = await store.reserve('req-1');
    assert.equal(id, 'drive-id-1');
    assert.equal(seenRedirect, 'error');
    assert.equal(seenHasSignal, true);
    assert.match(seenContentType, /^application\/x-www-form-urlencoded/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reserve logs allowlisted fields only for TypeError, timeout, network, HTTP and payload errors', async () => {
  const cases = [
    {
      name: 'token_exchange TypeError',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'token_exchange', errorType: 'type_error', requestId: 'req-type' },
      requestId: 'req-type',
      send: async () => { throw new TypeError('secret-error-message ' + credentials.clientSecret); },
    },
    {
      name: 'token_exchange TimeoutError',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'token_exchange', errorType: 'timeout', requestId: 'req-timeout' },
      requestId: 'req-timeout',
      send: async () => { throw new DOMException('secret-error-message', 'TimeoutError'); },
    },
    {
      name: 'token_exchange network Error',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'token_exchange', errorType: 'network', requestId: 'req-net' },
      requestId: 'req-net',
      send: async () => { throw new Error('secret-error-message ' + credentials.refreshToken); },
    },
    {
      name: 'token_exchange missing_token',
      expectedStatus: 502,
      expectedLog: { event: 'drive_request_failed', step: 'token_exchange', errorType: 'missing_token', requestId: 'req-notok', httpStatus: 200 },
      requestId: 'req-notok',
      send: async () => Response.json({ raw: 'raw-response-body-secret' }),
    },
    {
      name: 'reserve http_5xx',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'http_5xx', requestId: 'req-503', httpStatus: 503 },
      requestId: 'req-503',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : new Response('raw-response-body-secret', { status: 503 }),
    },
    {
      name: 'reserve http_429',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'http_429', requestId: 'req-429', httpStatus: 429 },
      requestId: 'req-429',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : new Response('raw-response-body-secret', { status: 429 }),
    },
    {
      name: 'reserve http_4xx',
      expectedStatus: 502,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'http_4xx', requestId: 'req-403', httpStatus: 403 },
      requestId: 'req-403',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : new Response('raw-response-body-secret', { status: 403 }),
    },
    {
      name: 'reserve http_redirect',
      expectedStatus: 502,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'http_redirect', requestId: 'req-302', httpStatus: 302 },
      requestId: 'req-302',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } }),
    },
    {
      name: 'reserve invalid_json',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'invalid_json', requestId: 'req-json', httpStatus: 200 },
      requestId: 'req-json',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : new Response('raw-response-body-secret', { status: 200 }),
    },
    {
      name: 'reserve missing_id',
      expectedStatus: 502,
      expectedLog: { event: 'drive_request_failed', step: 'reserve', errorType: 'missing_id', requestId: 'req-noid', httpStatus: 200 },
      requestId: 'req-noid',
      send: async (input) => String(input).includes('oauth2.googleapis.com')
        ? Response.json({ access_token: 'bearer-secret-token' })
        : Response.json({ ids: [] }),
    },
    {
      name: 'unsafe requestId omitted from log',
      expectedStatus: 503,
      expectedLog: { event: 'drive_request_failed', step: 'token_exchange', errorType: 'network' },
      requestId: 'bad\nrequestId ' + credentials.refreshToken,
      send: async () => { throw new Error('secret-error-message'); },
    },
  ];

  for (const item of cases) {
    const store = googleDriveImages(folderId, credentials, item.send);
    const { logs } = await captureConsoleError(async () => {
      await assert.rejects(() => store.reserve(item.requestId), { status: item.expectedStatus });
    });
    assert.equal(logs.length, 1, `${item.name}: expected 1 log line`);
    assert.deepEqual(JSON.parse(logs[0]), item.expectedLog, item.name);
    assertNoSecrets(logs);
  }
});

test('head and get log invalid_metadata and invalid_stream without leaking billId or imageId', async () => {
  const store = googleDriveImages(folderId, credentials, async (input) => {
    const url = new URL(input);
    if (url.origin === 'https://oauth2.googleapis.com') {
      return Response.json({ access_token: 'bearer-secret-token' });
    }
    if (url.searchParams.get('alt') === 'media') {
      return new Response('abc', { status: 200, headers: { 'Content-Length': '99' } });
    }
    return Response.json({
      id: 'drive-id-1',
      parents: [folderId],
      trashed: false,
      sha256Checksum: 'digest',
      mimeType: 'image/webp',
      size: '10',
      appProperties: { billId: 'bill-sensitive-id', imageId: 'image-sensitive-id', digest: 'digest' },
    });
  });

  const { logs: streamLogs } = await captureConsoleError(async () => {
    await assert.rejects(() => store.get('drive-id-1', 'req-stream'), { status: 502 });
  });
  assert.deepEqual(JSON.parse(streamLogs[0]), {
    event: 'drive_request_failed', step: 'get', errorType: 'invalid_stream', requestId: 'req-stream', httpStatus: 200,
  });
  assertNoSecrets(streamLogs);

  const badMetaStore = googleDriveImages(folderId, credentials, async (input) => {
    if (String(input).includes('oauth2.googleapis.com')) {
      return Response.json({ access_token: 'bearer-secret-token' });
    }
    return Response.json({
      id: 'drive-id-1',
      parents: ['wrong-folder'],
      trashed: false,
      sha256Checksum: 'digest',
      mimeType: 'image/webp',
      size: '10',
      appProperties: { billId: 'bill-sensitive-id', imageId: 'image-sensitive-id', digest: 'digest' },
    });
  });
  const { logs: metaLogs } = await captureConsoleError(async () => {
    await assert.rejects(() => badMetaStore.head('drive-id-1', 'req-meta'), { status: 502 });
  });
  assert.deepEqual(JSON.parse(metaLogs[0]), {
    event: 'drive_request_failed', step: 'head', errorType: 'invalid_metadata', requestId: 'req-meta', httpStatus: 200,
  });
  assertNoSecrets(metaLogs);
});

test('handleBillImage passes requestId to store.reserve on PUT', async (t) => {
  const { readFileSync } = await import('node:fs');
  const photo = readFileSync(new URL('../src/demo-assets/bill-1.webp', import.meta.url));
  const seenRequestIds = [];
  const store = {
    folderId,
    async reserve(requestId) {
      seenRequestIds.push(['reserve', requestId]);
      throw Object.assign(new Error('boom'), { status: 503 });
    },
    async head() { return null; },
    async put() { return null; },
    async get() { return null; },
  };
  const { api } = setup(t, { images: store });
  const { data: created } = await api('/bills', 'POST', {
    appointmentId: 'a3', staffId: 'u1', businessDate: '2026-12-20',
    totalAmountVnd: 500000, paymentMethod: 'cash', uploadKeys: ['take1'],
  }, 'create-bill-reqid');
  const { logs } = await captureConsoleError(async () => {
    const res = await api('/bills/' + created.id + '/images/' + created.images[0].id, 'PUT', photo, 'put-reqid');
    assert.equal(res.status, 503);
    assert.equal(seenRequestIds.length, 1);
    assert.equal(seenRequestIds[0][0], 'reserve');
    assert.equal(seenRequestIds[0][1], res.error.requestId);
  });
  assert.equal(logs.length, 1);
});
