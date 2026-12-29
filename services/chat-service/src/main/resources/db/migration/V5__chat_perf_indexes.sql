CREATE INDEX IF NOT EXISTS idx_messages_conv_active_created
    ON messages (conversation_id, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_sender_created
    ON messages (conversation_id, sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user_conv
    ON conversation_participants (user_id, conversation_id);

CREATE INDEX IF NOT EXISTS idx_conv_participants_conv
    ON conversation_participants (conversation_id);
