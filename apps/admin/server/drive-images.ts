import { ApiProblem, idPattern } from './http.ts';
import type { BillImageStore, StoredImage } from './images.ts';

interface DriveCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

interface DriveFile {
  id?: string;
  parents?: string[];
  trashed?: boolean;
  sha256Checksum?: string;
  mimeType?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

const api = 'https://www.googleapis.com/drive/v3/files';
const fields = 'id,parents,trashed,sha256Checksum,mimeType,size,appProperties';
const fileOptions = 'supportsAllDrives=true';

function denied(): never {
  throw new ApiProblem(502, 'DRIVE_DENIED', 'Không thể xác minh quyền hoặc nội dung trong kho ảnh.');
}

export function googleDriveImages(folderId: string, credentials: DriveCredentials, send = fetch): BillImageStore {
  let token: Promise<string> | undefined;

  async function call(url: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await send(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    } catch {
      throw unavailable();
    }
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel().catch(() => {});
      throw unavailable();
    }
    return response;
  }

  async function readJson<T>(response: Response): Promise<T> {
    try {
      return await response.json() as T;
    } catch {
      throw unavailable();
    }
  }

  function unavailable() {
    return new ApiProblem(503, 'UNAVAILABLE', 'Kho ảnh tạm thời không khả dụng. Vui lòng thử lại.');
  }

  async function exchange() {
    const response = await call('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token', client_id: credentials.clientId, client_secret: credentials.clientSecret,
        refresh_token: credentials.refreshToken,
      }),
    });
    if (!response.ok) await reject(response);
    const { access_token: accessToken } = await readJson<{ access_token?: string }>(response);
    if (!accessToken) denied();
    return accessToken;
  }

  function currentToken(): Promise<string> {
    if (!token) {
      token = exchange().catch((error) => {
        token = undefined;
        throw error;
      });
    }
    return token;
  }

  async function request(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    const current = currentToken();
    headers.set('Authorization', 'Bearer ' + await current);
    let response = await call(url, { ...init, headers });
    if (response.status === 401) {
      await response.body?.cancel().catch(() => {});
      if (token === current) token = undefined;
      headers.set('Authorization', 'Bearer ' + await currentToken());
      response = await call(url, { ...init, headers });
    }
    return response;
  }

  async function reject(response: Response): Promise<never> {
    await response.body?.cancel().catch(() => {});
    return denied();
  }

  function verified(file: DriveFile, id: string): StoredImage {
    const { appProperties, sha256Checksum, mimeType } = file;
    const size = Number(file.size);
    if (file.id !== id || file.trashed !== false || file.parents?.length !== 1 || file.parents[0] !== folderId
        || !sha256Checksum || sha256Checksum !== appProperties?.digest || !appProperties?.billId || !appProperties?.imageId
        || !mimeType || !Number.isSafeInteger(size) || size <= 0) denied();
    return { billId: appProperties.billId, imageId: appProperties.imageId, digest: sha256Checksum, mime: mimeType, size };
  }

  function fileUrl(id: string) {
    return api + '/' + encodeURIComponent(id) + '?' + fileOptions;
  }

  async function head(id: string) {
    const response = await request(fileUrl(id) + '&fields=' + fields);
    if (response.status === 404) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (!response.ok) await reject(response);
    return verified(await readJson<DriveFile>(response), id);
  }

  return {
    folderId,
    async reserve() {
      const response = await request(api + '/generateIds?count=1&space=drive&type=files');
      if (!response.ok) await reject(response);
      const { ids } = await readJson<{ ids?: string[] }>(response);
      const id = ids?.[0];
      if (!id || !idPattern.test(id)) denied();
      return id;
    },
    head,
    async put(id, bytes, attributes) {
      const boundary = crypto.randomUUID();
      const metadata = {
        id, name: crypto.randomUUID() + (attributes.mime === 'image/jpeg' ? '.jpg' : '.webp'),
        parents: [folderId], mimeType: attributes.mime,
        appProperties: { billId: attributes.billId, imageId: attributes.imageId, digest: attributes.digest },
      };
      const body = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        JSON.stringify(metadata),
        '\r\n--' + boundary + '\r\nContent-Type: ' + attributes.mime + '\r\n\r\n',
        bytes, '\r\n--' + boundary + '--\r\n',
      ]);
      const response = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&'
        + fileOptions + '&fields=' + fields, {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body,
      });
      if (response.status === 409) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      if (!response.ok) await reject(response);
      return verified(await readJson<DriveFile>(response), id);
    },
    async get(id) {
      const metadata = await head(id);
      if (!metadata) return null;
      const response = await request(fileUrl(id) + '&alt=media');
      if (response.status === 404) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const length = response.headers.get('Content-Length');
      if (response.status !== 200 || !response.body || (length !== null && Number(length) !== metadata.size)) {
        return reject(response);
      }
      return { ...metadata, body: response.body };
    },
  };
}
