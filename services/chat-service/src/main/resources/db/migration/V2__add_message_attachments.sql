ALTER TABLE messages DROP CONSTRAINT IF EXISTS chk_messages_type;

ALTER TABLE messages
    ADD CONSTRAINT chk_messages_type CHECK (message_type IN ('TEXT', 'SYSTEM', 'IMAGE'));

ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS attachment_media_id UUID,
    ADD COLUMN IF NOT EXISTS attachment_mime_type VARCHAR(100),
    ADD COLUMN IF NOT EXISTS attachment_size_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS attachment_filename VARCHAR(255);
