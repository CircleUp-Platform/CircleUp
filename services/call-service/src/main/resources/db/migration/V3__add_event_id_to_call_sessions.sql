-- CircleUp Call Service — V3 additive migration
-- Associates group calls with an optional CircleUp event ID.
-- Existing group calls remain valid with event_id = NULL.

ALTER TABLE call_service.call_sessions ADD COLUMN event_id UUID;

CREATE INDEX IF NOT EXISTS idx_call_sessions_group_event
    ON call_service.call_sessions (group_id, event_id, status);
