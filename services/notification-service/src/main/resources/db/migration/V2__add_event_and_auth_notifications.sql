-- CircleUp Notification Service — V2 schema migration
-- Additive extension for Event and Auth security notification types,
-- reference types, and recipient preference toggles.
-- Preserves all existing V1 notification rows and user preferences.

ALTER TABLE notifications DROP CONSTRAINT chk_notifications_type;
ALTER TABLE notifications ADD CONSTRAINT chk_notifications_type CHECK (type IN (
    'GROUP_INVITATION',
    'GROUP_MEMBER_ADDED',
    'GROUP_MEMBER_REMOVED',
    'GROUP_ROLE_CHANGED',
    'EXPENSE_CREATED',
    'EXPENSE_UPDATED',
    'SETTLEMENT_RECORDED',
    'CALL_STARTED',
    'CALL_MISSED',
    'REPORT_SUBMITTED',
    'REPORT_DECISION',
    'EVENT_CREATED',
    'EVENT_UPDATED',
    'EVENT_CANCELLED',
    'AUTH_PASSWORD_CHANGED',
    'AUTH_ROLE_CHANGED'
));

ALTER TABLE notifications DROP CONSTRAINT chk_notifications_reference_type;
ALTER TABLE notifications ADD CONSTRAINT chk_notifications_reference_type CHECK (
    reference_type IS NULL OR reference_type IN (
        'GROUP',
        'INVITATION',
        'EXPENSE',
        'SETTLEMENT',
        'CALL',
        'REPORT',
        'EVENT',
        'AUTH'
    )
);

ALTER TABLE notification_preferences
    ADD COLUMN event_events_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE notification_preferences
    ADD COLUMN security_events_enabled BOOLEAN NOT NULL DEFAULT TRUE;
