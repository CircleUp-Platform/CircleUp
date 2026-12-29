ALTER TABLE messages DROP CONSTRAINT IF EXISTS chk_messages_type;

ALTER TABLE messages
    ADD CONSTRAINT chk_messages_type CHECK (message_type IN ('TEXT', 'SYSTEM', 'IMAGE', 'VIDEO', 'AUDIO', 'FILE'));

ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS reply_to_message_id UUID,
    ADD COLUMN IF NOT EXISTS attachment_object_key VARCHAR(512),
    ADD COLUMN IF NOT EXISTS attachment_category VARCHAR(20);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_type ON messages (conversation_id, message_type);
