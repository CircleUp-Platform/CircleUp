-- CircleUp Notification Service — V3 schema migration
-- Additive extension for Location Service notification types,
-- reference type, and recipient preference toggle.
-- Preserves all existing V1 and V2 notification rows and user preferences.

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
    'AUTH_ROLE_CHANGED',
    'LOCATION_SHARING_STARTED',
    'LOCATION_SHARING_STOPPED'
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
        'AUTH',
        'LOCATION'
    )
);

ALTER TABLE notification_preferences
    ADD COLUMN location_events_enabled BOOLEAN NOT NULL DEFAULT TRUE;
