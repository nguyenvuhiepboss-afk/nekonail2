import { cloudflareAccessVerifier } from '../server/access.ts';
import { handleAdminRequest } from '../server/api.ts';
import { idPattern } from '../server/http.ts';
import { googleDriveImages, r2PreviewImages } from '../server/images.ts';

interface Env {
  DB?: D1Database;
  ACCESS_ISSUER?: string;
  ACCESS_AUDIENCE?: string;
  ADMIN_PHASE2_DEMO?: string;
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
  const phase2 = env.ADMIN_PHASE2_DEMO === '1';
  return handleAdminRequest(
    request,
    env.DB,
    (incoming) => cloudflareAccessVerifier(env.ACCESS_ISSUER, env.ACCESS_AUDIENCE)(incoming),
    () => next(),
    { phase2, images: phase2 ? previewImageStore(env) : undefined },
  );
};
