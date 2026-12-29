ALTER TABLE media_items ADD COLUMN IF NOT EXISTS thumbnail_key VARCHAR(512) NULL;
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS thumbnail_content_type VARCHAR(100) NULL;
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS thumbnail_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

ALTER TABLE media_items
    ADD CONSTRAINT chk_media_items_thumbnail_status
    CHECK (thumbnail_status IN ('PENDING', 'READY', 'FAILED', 'NOT_APPLICABLE'));

CREATE TABLE IF NOT EXISTS group_storage_quotas (
    group_id UUID PRIMARY KEY,
    quota_bytes BIGINT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_group_storage_quotas_non_negative CHECK (quota_bytes IS NULL OR quota_bytes >= 0)
);
