-- CircleUp Auth Service — V12 additive migration
-- Widens email_outbox email_type check constraint to support reliable async
-- guardian consent confirmation email delivery through the existing outbox worker.

ALTER TABLE auth.email_outbox DROP CONSTRAINT chk_auth_email_outbox_email_type;

ALTER TABLE auth.email_outbox
    ADD CONSTRAINT chk_auth_email_outbox_email_type
        CHECK (email_type IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET', 'GUARDIAN_CONSENT_CONFIRM'));
