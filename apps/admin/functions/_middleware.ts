import { handleAdminRequest } from '../server/api.ts';
import { configuredDriveImages, type DriveImageEnv } from '../server/drive-images.ts';
import { r2PreviewImages } from '../server/images.ts';
import { handleMcpRequest } from '../server/mcp.ts';
import { resolveMinPasswordLength } from '../server/password.ts';

interface Env extends DriveImageEnv {
  DB?: D1Database;
  ADMIN_PHASE2_DEMO?: string;
  MCP_ENABLED?: string;
  APP_ENV?: string;
  // TEMPORARY (Preview only): only honored below 15 when APP_ENV === 'preview'. Restore to 15 before Production.
  PASSWORD_MIN_LENGTH?: string;
  DEFAULT_STAFF_PASSWORD?: string;
  PREVIEW_BILL_IMAGES?: R2Bucket;
  BILL_IMAGE_BACKEND?: string;
}

export const onRequest: PagesFunction<Env> = ({ request, env, next }) => {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path === '/mcp') {
    return handleMcpRequest(request, env.DB, {
      enabled: env.MCP_ENABLED === '1',
      env: env.APP_ENV,
    });
  }
  const phase2 = env.ADMIN_PHASE2_DEMO === '1';
  const r2 = phase2 && env.PREVIEW_BILL_IMAGES ? r2PreviewImages(env.PREVIEW_BILL_IMAGES) : undefined;
  const drive = phase2 ? configuredDriveImages(env) : undefined;
  const images = env.BILL_IMAGE_BACKEND === 'drive' ? drive
    : env.BILL_IMAGE_BACKEND === 'r2' || env.BILL_IMAGE_BACKEND === undefined ? r2
      : undefined;
  const minPasswordLength = resolveMinPasswordLength(env.PASSWORD_MIN_LENGTH, env.APP_ENV);
  return handleAdminRequest(
    request,
    env.DB,
    () => next(),
    {
      phase2,
      images,
      imageReaders: { r2, drive },
      minPasswordLength,
      defaultStaffPassword: env.DEFAULT_STAFF_PASSWORD,
    },
  );
};
