-- Drive stores the reserved ID before uploading bytes. Preview R2 rows retain their old columns.
ALTER TABLE bill_images ADD COLUMN drive_folder_id TEXT CHECK (
    drive_folder_id IS NULL OR (length(drive_folder_id) > 0 AND drive_file_id IS NOT NULL)
);
