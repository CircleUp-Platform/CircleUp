-- CircleUp Call Service — V2 schema migration
-- Adds group-wide call ringing, accept/decline, missed, and cancelled invitation states.
-- Preserves all existing V1 call_sessions and call_participants rows.

ALTER TABLE call_sessions ADD COLUMN group_name VARCHAR(200) NULL;

ALTER TABLE call_participants ALTER COLUMN joined_at DROP NOT NULL;

ALTER TABLE call_participants ADD COLUMN invited_at TIMESTAMP WITH TIME ZONE NULL;
ALTER TABLE call_participants ADD COLUMN responded_at TIMESTAMP WITH TIME ZONE NULL;
ALTER TABLE call_participants ADD COLUMN ring_expires_at TIMESTAMP WITH TIME ZONE NULL;

ALTER TABLE call_participants DROP CONSTRAINT chk_call_participants_status;
ALTER TABLE call_participants ADD CONSTRAINT chk_call_participants_status CHECK (
    status IN ('RINGING', 'JOINED', 'DECLINED', 'LEFT', 'MISSED', 'CANCELLED')
);

CREATE INDEX idx_call_participants_ring_expires
    ON call_participants (status, ring_expires_at);
