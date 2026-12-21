import { handleAdminRequest } from '../server/api.ts';
import { idPattern } from '../server/http.ts';
import { googleDriveImages, r2PreviewImages } from '../server/images.ts';
import { handleCustomerLinkConfirmRequest, handleMcpRequest } from '../server/mcp.ts';
import { resolveMinPasswordLength } from '../server/password.ts';

interface Env {
  DB?: D1Database;
  ADMIN_PHASE2_DEMO?: string;
  MCP_ENABLED?: string;
  APP_ENV?: string;
  MCP_CUSTOMER_ASSERTION_SECRET?: string;
  MCP_ALLOWED_MESSENGER_PAGE_IDS?: string;
  MCP_PILOT_MESSENGER_ACCOUNTS?: string;
  // TEMPORARY (Preview only): only honored below 15 when APP_ENV === 'preview'. Restore to 15 before Production.
  PASSWORD_MIN_LENGTH?: string;
  PREVIEW_BILL_IMAGES?: R2Bucket;
  BILL_IMAGE_BACKEND?: string;
  DRIVE_BILL_FOLDER_ID?: string;
  DRIVE_CLIENT_ID?: string;
  DRIVE_CLIENT_SECRET?: string;
  DRIVE_REFRESH_TOKEN?: string;
}

function previewImageStore(env: Env) {
  if (env.BILL_IMAGE_BACKEND === 'drive') {
    const { DRIVE_BILL_FOLDER_ID: folderId, DRIVE_CLIENT_ID: clientId,
      DRIVE_CLIENT_SECRET: clientSecret, DRIVE_REFRESH_TOKEN: refreshToken } = env;
    if (folderId && idPattern.test(folderId) && clientId && clientSecret && refreshToken) {
      return googleDriveImages(folderId, { clientId, clientSecret, refreshToken });
    }
    return undefined;
  }
  if ((env.BILL_IMAGE_BACKEND === undefined || env.BILL_IMAGE_BACKEND === 'r2') && env.PREVIEW_BILL_IMAGES) {
    return r2PreviewImages(env.PREVIEW_BILL_IMAGES);
  }
}

export const onRequest: PagesFunction<Env> = ({ request, env, next }) => {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  const mcpOptions = {
    enabled: env.MCP_ENABLED === '1',
    env: env.APP_ENV,
    assertionSecret: env.MCP_CUSTOMER_ASSERTION_SECRET,
    allowedMessengerPageIds: env.MCP_ALLOWED_MESSENGER_PAGE_IDS,
    pilotMessengerAccounts: env.MCP_PILOT_MESSENGER_ACCOUNTS,
  };
  if (path === '/mcp') {
    return handleMcpRequest(request, env.DB, mcpOptions);
  }
  if (path === '/mcp/customer-links/confirm') {
    return handleCustomerLinkConfirmRequest(request, env.DB, mcpOptions);
  }
  const phase2 = env.ADMIN_PHASE2_DEMO === '1';
  const minPasswordLength = resolveMinPasswordLength(env.PASSWORD_MIN_LENGTH, env.APP_ENV);
  return handleAdminRequest(
    request,
    env.DB,
    () => next(),
    {
      phase2,
      images: phase2 ? previewImageStore(env) : undefined,
      minPasswordLength,
      allowedMessengerPageIds: env.MCP_ALLOWED_MESSENGER_PAGE_IDS,
    },
  );
};
