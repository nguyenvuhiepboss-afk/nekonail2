import { archiveBillImages } from '../server/bill-image-archive.ts';
import { configuredDriveImages, type DriveImageEnv } from '../server/drive-images.ts';
import { r2PreviewImages } from '../server/images.ts';

interface Env extends DriveImageEnv {
  DB: D1Database;
  PREVIEW_BILL_IMAGES: R2Bucket;
}

export default {
  async scheduled(controller: ScheduledController, env: Env) {
    const drive = configuredDriveImages(env);
    if (!drive || !env.DB || !env.PREVIEW_BILL_IMAGES) {
      throw new Error('Thiếu cấu hình D1, R2 hoặc Google Drive cho tác vụ chuyển ảnh bill.');
    }
    const scheduledAt = new Date(controller.scheduledTime);
    if (scheduledAt.getUTCHours() === 19 && scheduledAt.getUTCMinutes() === 0) {
      const usage = await env.DB.prepare(`
        SELECT coalesce(sum(CASE WHEN preview_object_id IS NOT NULL THEN size_bytes ELSE 0 END), 0)
          + coalesce(sum(thumbnail_bytes), 0) AS bytes FROM bill_images
      `).first<{ bytes: number }>();
      if (usage && usage.bytes >= 8_000_000_000) {
        console.warn(JSON.stringify({ event: 'bill_image_r2_usage_high', estimatedBytes: usage.bytes }));
      }
    }
    const bucket = env.PREVIEW_BILL_IMAGES;
    const result = await archiveBillImages(env.DB, r2PreviewImages(bucket), drive,
      (id) => bucket.delete(id), new Date());
    console.log(JSON.stringify({ event: 'bill_image_archive_result', ...result }));
  },
};
