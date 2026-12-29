-- CircleUp Call Service — V4 schema migration
-- Additive extension for 1-to-1 direct calls (accepted friends only),
-- conversation linkage for in-chat call history, and BUSY / NO_ANSWER states.
-- Preserves all existing V1, V2, and V3 rows.

ALTER TABLE call_sessions ALTER COLUMN group_id DROP NOT NULL;
ALTER TABLE call_sessions ADD COLUMN recipient_user_id UUID NULL;
ALTER TABLE call_sessions ADD COLUMN conversation_id UUID NULL;

ALTER TABLE call_sessions DROP CONSTRAINT chk_call_sessions_active_group;
ALTER TABLE call_sessions ADD CONSTRAINT chk_call_sessions_active_group CHECK (
    (status = 'ACTIVE' AND (
        (group_id IS NOT NULL AND active_group_id = group_id)
        OR (group_id IS NULL AND active_group_id IS NULL)
    ))
    OR (status = 'ENDED' AND active_group_id IS NULL)
);

ALTER TABLE call_participants DROP CONSTRAINT chk_call_participants_status;
ALTER TABLE call_participants ADD CONSTRAINT chk_call_participants_status CHECK (
    status IN ('RINGING', 'JOINED', 'DECLINED', 'LEFT', 'MISSED', 'CANCELLED', 'BUSY', 'NO_ANSWER')
);

CREATE INDEX idx_call_sessions_conversation_created
    ON call_sessions (conversation_id, created_at DESC);
