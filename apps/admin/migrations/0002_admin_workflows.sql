ALTER TABLE appointments ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0);

-- Object identity for the isolated preview store. Drive IDs keep their existing column.
ALTER TABLE bill_images ADD COLUMN preview_object_id TEXT;
ALTER TABLE bill_images ADD COLUMN upload_digest TEXT;
ALTER TABLE bill_images ADD COLUMN upload_request_key TEXT;
CREATE UNIQUE INDEX bill_images_preview_object ON bill_images(preview_object_id)
    WHERE preview_object_id IS NOT NULL;

CREATE TABLE admin_write_windows (
    actor_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id),
    minute INTEGER NOT NULL,
    requests INTEGER NOT NULL CHECK (requests > 0)
) STRICT;
