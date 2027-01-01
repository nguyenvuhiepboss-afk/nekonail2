import { ApiProblem, idPattern } from './http.ts';
import type { DriveImageStore, StoredImage } from './images.ts';

export interface DriveImageEnv {
  DRIVE_BILL_FOLDER_ID?: string;
  DRIVE_CLIENT_ID?: string;
  DRIVE_CLIENT_SECRET?: string;
  DRIVE_REFRESH_TOKEN?: string;
}

interface DriveCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

interface DriveFile {
  id?: string;
  name?: string;
  parents?: string[];
  trashed?: boolean;
  sha256Checksum?: string;
  mimeType?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

type DriveStep = 'token_exchange' | 'reserve' | 'head' | 'put' | 'get';
type DriveErrorType =
  | 'timeout'
  | 'type_error'
  | 'network'
  | 'http_429'
  | 'http_4xx'
  | 'http_5xx'
  | 'http_redirect'
  | 'invalid_json'
  | 'missing_token'
  | 'missing_id'
  | 'invalid_metadata'
  | 'invalid_stream';

const api = 'https://www.googleapis.com/drive/v3/files';
const fields = 'id,parents,trashed,sha256Checksum,mimeType,size,appProperties';
const fileOptions = 'supportsAllDrives=true';
const formContentType = 'application/x-www-form-urlencoded;charset=UTF-8';
const defaultSend: typeof fetch = (input, init) => globalThis.fetch(input, init);

function classifyFetchError(error: unknown): DriveErrorType {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return 'timeout';
  }
  if (error instanceof TypeError) return 'type_error';
  return 'network';
}

function classifyHttpStatus(status: number): DriveErrorType {
  if (status === 429) return 'http_429';
  if (status >= 500) return 'http_5xx';
  if (status >= 300 && status < 400) return 'http_redirect';
  return 'http_4xx';
}

function logDriveError(step: DriveStep, errorType: DriveErrorType, requestId?: string, httpStatus?: number) {
  const entry: {
    event: 'drive_request_failed';
    step: DriveStep;
    errorType: DriveErrorType;
    requestId?: string;
    httpStatus?: number;
  } = { event: 'drive_request_failed', step, errorType };
  if (requestId && idPattern.test(requestId)) entry.requestId = requestId;
  if (typeof httpStatus === 'number' && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) {
    entry.httpStatus = httpStatus;
  }
  console.error(JSON.stringify(entry));
}

function denied(): never {
  throw new ApiProblem(502, 'DRIVE_DENIED', 'Không thể xác minh quyền hoặc nội dung trong kho ảnh.');
}

export type ArchiveDriveStore = DriveImageStore & {
  forFolder(id: string): DriveImageStore;
  ensureFolder(id: string, parent: string, name: string, requestId: string): Promise<void>;
};

export function configuredDriveImages(env: DriveImageEnv): ArchiveDriveStore | undefined {
  const { DRIVE_BILL_FOLDER_ID: folderId, DRIVE_CLIENT_ID: clientId,
    DRIVE_CLIENT_SECRET: clientSecret, DRIVE_REFRESH_TOKEN: refreshToken } = env;
  if (folderId && idPattern.test(folderId) && clientId && clientSecret && refreshToken) {
    return googleDriveImages(folderId, { clientId, clientSecret, refreshToken });
  }
}

export function googleDriveImages(
  rootFolderId: string,
  credentials: DriveCredentials,
  send: typeof fetch = defaultSend,
): ArchiveDriveStore {
  let token: Promise<string> | undefined;

  async function call(step: DriveStep, url: string, init: RequestInit = {}, requestId?: string) {
    let response: Response;
    try {
      // Keep redirect: 'error' so Authorization headers are never forwarded on 3xx.
      // Note: Cloudflare Workers requires compatibility_flags: ["fetch_redirect_error"] when compatibility_date < 2026-12-22.
      response = await send(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    } catch (error) {
      logDriveError(step, classifyFetchError(error), requestId);
      throw unavailable();
    }
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel().catch(() => {});
      logDriveError(step, classifyHttpStatus(response.status), requestId, response.status);
      throw unavailable();
    }
    return response;
  }

  async function readJson<T>(step: DriveStep, response: Response, requestId?: string): Promise<T> {
    try {
      return await response.json() as T;
    } catch {
      logDriveError(step, 'invalid_json', requestId, response.status);
      throw unavailable();
    }
  }

  function unavailable() {
    return new ApiProblem(503, 'UNAVAILABLE', 'Kho ảnh tạm thời không khả dụng. Vui lòng thử lại.');
  }

  async function exchange(requestId?: string) {
    const response = await call('token_exchange', 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': formContentType },
      body: new URLSearchParams({
        grant_type: 'refresh_token', client_id: credentials.clientId, client_secret: credentials.clientSecret,
        refresh_token: credentials.refreshToken,
      }),
    }, requestId);
    if (!response.ok) await reject('token_exchange', response, requestId);
    const { access_token: accessToken } = await readJson<{ access_token?: string }>('token_exchange', response, requestId);
    if (!accessToken) {
      logDriveError('token_exchange', 'missing_token', requestId, response.status);
      denied();
    }
    return accessToken;
  }

  function currentToken(requestId?: string): Promise<string> {
    if (!token) {
      token = exchange(requestId).catch((error) => {
        token = undefined;
        throw error;
      });
    }
    return token;
  }

  async function request(step: DriveStep, url: string, init: RequestInit = {}, requestId?: string) {
    const headers = new Headers(init.headers);
    const current = currentToken(requestId);
    headers.set('Authorization', 'Bearer ' + await current);
    let response = await call(step, url, { ...init, headers }, requestId);
    if (response.status === 401) {
      await response.body?.cancel().catch(() => {});
      if (token === current) token = undefined;
      headers.set('Authorization', 'Bearer ' + await currentToken(requestId));
      response = await call(step, url, { ...init, headers }, requestId);
    }
    return response;
  }

  async function reject(step: DriveStep, response: Response, requestId?: string): Promise<never> {
    await response.body?.cancel().catch(() => {});
    logDriveError(step, classifyHttpStatus(response.status), requestId, response.status);
    return denied();
  }

  function verified(step: DriveStep, file: DriveFile, id: string, folderId: string, requestId?: string, httpStatus?: number): StoredImage {
    const { appProperties, sha256Checksum, mimeType } = file;
    const size = Number(file.size);
    if (file.id !== id || file.trashed !== false || file.parents?.length !== 1 || file.parents[0] !== folderId
        || !sha256Checksum || sha256Checksum !== appProperties?.digest || !appProperties?.billId || !appProperties?.imageId
        || !mimeType || !Number.isSafeInteger(size) || size <= 0) {
      logDriveError(step, 'invalid_metadata', requestId, httpStatus);
      denied();
    }
    return { billId: appProperties.billId, imageId: appProperties.imageId, digest: sha256Checksum, mime: mimeType, size };
  }

  function fileUrl(id: string) {
    return api + '/' + encodeURIComponent(id) + '?' + fileOptions;
  }

  async function ensureFolder(id: string, parent: string, name: string, requestId: string) {
    const mimeType = 'application/vnd.google-apps.folder';
    const folderFields = 'id,name,parents,mimeType,trashed';
    const query = fileOptions + '&fields=' + folderFields;
    let response = await request('put', api + '?' + query, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name, mimeType, parents: [parent] }),
    }, requestId);
    if (response.status === 409) {
      await response.body?.cancel().catch(() => {});
      response = await request('head', api + '/' + encodeURIComponent(id) + '?' + query, {}, requestId);
    }
    if (!response.ok) await reject('put', response, requestId);
    const file = await readJson<DriveFile>('put', response, requestId);
    if (file.id !== id || file.name !== name || file.mimeType !== mimeType || file.trashed !== false
        || file.parents?.length !== 1 || file.parents[0] !== parent) denied();
  }

  function forFolder(folderId: string): DriveImageStore {
    async function head(id: string, requestId?: string) {
      const response = await request('head', fileUrl(id) + '&fields=' + fields, {}, requestId);
      if (response.status === 404) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      if (!response.ok) await reject('head', response, requestId);
      return verified('head', await readJson<DriveFile>('head', response, requestId), id, folderId, requestId, response.status);
    }

    return {
      folderId,
      async reserve(requestId) {
        const response = await request('reserve', api + '/generateIds?count=1&space=drive&type=files', {}, requestId);
        if (!response.ok) await reject('reserve', response, requestId);
        const { ids } = await readJson<{ ids?: string[] }>('reserve', response, requestId);
        const id = ids?.[0];
        if (!id || !idPattern.test(id)) {
          logDriveError('reserve', 'missing_id', requestId, response.status);
          denied();
        }
        return id;
      },
      head,
      async put(id, bytes, attributes, requestId) {
        const boundary = crypto.randomUUID();
        const metadata = {
          id, name: (attributes.name ?? crypto.randomUUID()) + (attributes.mime === 'image/jpeg' ? '.jpg' : '.webp'),
          parents: [folderId], mimeType: attributes.mime,
          appProperties: { billId: attributes.billId, imageId: attributes.imageId, digest: attributes.digest },
        };
        const body = new Blob([
          '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
          JSON.stringify(metadata),
          '\r\n--' + boundary + '\r\nContent-Type: ' + attributes.mime + '\r\n\r\n',
          bytes, '\r\n--' + boundary + '--\r\n',
        ]);
        const response = await request('put', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&'
          + fileOptions + '&fields=' + fields, {
          method: 'POST',
          headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
          body,
        }, requestId);
        if (response.status === 409) {
          await response.body?.cancel().catch(() => {});
          return null;
        }
        if (!response.ok) await reject('put', response, requestId);
        return verified('put', await readJson<DriveFile>('put', response, requestId), id, folderId, requestId, response.status);
      },
      async get(id, requestId) {
        const metadata = await head(id, requestId);
        if (!metadata) return null;
        const response = await request('get', fileUrl(id) + '&alt=media', {}, requestId);
        if (response.status === 404) {
          await response.body?.cancel().catch(() => {});
          return null;
        }
        const length = response.headers.get('Content-Length');
        if (response.status !== 200 || !response.body || (length !== null && Number(length) !== metadata.size)) {
          if (response.status === 200) {
            await response.body?.cancel().catch(() => {});
            logDriveError('get', 'invalid_stream', requestId, response.status);
            denied();
          }
          return reject('get', response, requestId);
        }
        return { ...metadata, body: response.body };
      },
    };
  }
  return { ...forFolder(rootFolderId), forFolder, ensureFolder };
}
