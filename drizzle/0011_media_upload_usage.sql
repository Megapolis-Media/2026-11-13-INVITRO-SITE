CREATE TABLE media_upload_usage (
    object_key TEXT PRIMARY KEY NOT NULL,
    bytes INTEGER NOT NULL CHECK (bytes >= 0),
    owner TEXT
);
--> statement-breakpoint
CREATE INDEX media_upload_usage_owner ON media_upload_usage(owner);
--> statement-breakpoint
INSERT INTO media_upload_usage (object_key, bytes, owner)
SELECT key, MAX(size, 0), user FROM media
WHERE key <> ''
ON CONFLICT(object_key) DO NOTHING;
