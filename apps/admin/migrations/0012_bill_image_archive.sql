ALTER TABLE bill_images ADD COLUMN thumbnail_bytes INTEGER;
ALTER TABLE bill_images ADD COLUMN archive_root_id TEXT;
ALTER TABLE bill_images ADD COLUMN archive_drive_id TEXT;
ALTER TABLE bill_images ADD COLUMN archive_folder_id TEXT;
ALTER TABLE bill_images ADD COLUMN archive_retry_at TEXT;
ALTER TABLE bill_images ADD COLUMN archive_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX bill_images_r2_archive ON bill_images(uploaded_at, id)
    WHERE state = 'ready' AND preview_object_id IS NOT NULL AND drive_folder_id IS NULL;
CREATE INDEX bill_images_r2_cleanup ON bill_images(archive_retry_at, id)
    WHERE state = 'ready' AND preview_object_id IS NOT NULL AND drive_folder_id IS NOT NULL;
CREATE TABLE bill_archive_folders (
    parent_id TEXT NOT NULL,
    name TEXT NOT NULL,
    drive_id TEXT NOT NULL UNIQUE,
    ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
    PRIMARY KEY (parent_id, name)
);
