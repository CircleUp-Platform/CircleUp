-- CircleUp Event Service — V2 additive migration
-- Adds durable, idempotent event reminders supporting configurable offsets,
-- restart-safe scheduling, retries, cancellation, and time-change rescheduling.

CREATE TABLE IF NOT EXISTS event_service.event_reminders (
    id                   UUID PRIMARY KEY,
    event_id             UUID         NOT NULL REFERENCES event_service.events (id) ON DELETE CASCADE,
    group_id             UUID         NOT NULL,
    offset_minutes       INTEGER      NOT NULL,
    scheduled_for        TIMESTAMP WITH TIME ZONE NOT NULL,
    event_start_snapshot TIMESTAMP WITH TIME ZONE NOT NULL,
    status               VARCHAR(24)  NOT NULL DEFAULT 'PENDING',
    attempt_count        INTEGER      NOT NULL DEFAULT 0,
    max_attempts         INTEGER      NOT NULL DEFAULT 3,
    next_attempt_at      TIMESTAMP WITH TIME ZONE NOT NULL,
    last_error           VARCHAR(255),
    sent_at              TIMESTAMP WITH TIME ZONE,
    created_at           TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL,

    CONSTRAINT chk_event_reminder_offset_positive CHECK (offset_minutes > 0),
    CONSTRAINT chk_event_reminder_attempts CHECK (attempt_count >= 0 AND max_attempts >= 1),
    CONSTRAINT chk_event_reminder_status CHECK (
        status IN ('PENDING', 'SENT', 'CANCELLED', 'FAILED')
    ),
    CONSTRAINT uq_event_reminder_schedule UNIQUE (event_id, offset_minutes, event_start_snapshot)
);

CREATE INDEX IF NOT EXISTS idx_event_reminders_due
    ON event_service.event_reminders (status, scheduled_for, next_attempt_at);

CREATE INDEX IF NOT EXISTS idx_event_reminders_event
    ON event_service.event_reminders (event_id, status);
