-- CircleUp Auth Service — V13 additive migration
-- Adds backend-derived account_type ('MAJOR' or 'MINOR') on auth.users,
-- creates auth.email_verification_otps for hashed single-use email OTP verification,
-- and widens auth.email_outbox email_type constraint for EMAIL_VERIFICATION_OTP.
-- Preserves all historical guardian consent tables and records untouched.

ALTER TABLE auth.users
    ADD COLUMN IF NOT EXISTS account_type VARCHAR(16);

UPDATE auth.users
SET account_type = CASE
    WHEN EXTRACT(YEAR FROM age(CURRENT_DATE, date_of_birth)) < 18 THEN 'MINOR'
    ELSE 'MAJOR'
END
WHERE date_of_birth IS NOT NULL
  AND account_type IS NULL;

ALTER TABLE auth.users
    DROP CONSTRAINT IF EXISTS chk_auth_users_account_type;

ALTER TABLE auth.users
    ADD CONSTRAINT chk_auth_users_account_type
        CHECK (account_type IS NULL OR account_type IN ('MAJOR', 'MINOR'));

CREATE TABLE IF NOT EXISTS auth.email_verification_otps (
    id             UUID                     PRIMARY KEY,
    user_id        UUID                     NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    otp_hash       VARCHAR(64)              NOT NULL,
    attempt_count  INTEGER                  NOT NULL DEFAULT 0,
    max_attempts   INTEGER                  NOT NULL DEFAULT 5,
    expires_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at    TIMESTAMP WITH TIME ZONE,
    invalidated_at TIMESTAMP WITH TIME ZONE,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_email_otp_attempts CHECK (attempt_count >= 0 AND max_attempts > 0)
);

CREATE INDEX IF NOT EXISTS idx_email_verification_otps_user_created
    ON auth.email_verification_otps (user_id, created_at DESC);

ALTER TABLE auth.email_outbox DROP CONSTRAINT IF EXISTS chk_auth_email_outbox_email_type;

ALTER TABLE auth.email_outbox
    ADD CONSTRAINT chk_auth_email_outbox_email_type
        CHECK (email_type IN (
            'EMAIL_VERIFICATION',
            'EMAIL_VERIFICATION_OTP',
            'PASSWORD_RESET',
            'GUARDIAN_CONSENT_CONFIRM'
        ));
