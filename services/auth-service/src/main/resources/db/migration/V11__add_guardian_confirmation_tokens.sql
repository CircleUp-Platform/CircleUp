-- CircleUp Auth Service — V11 additive migration
-- Adds single-use SHA-256 hashed guardian email confirmation tokens and separates
-- email/contact confirmation from legal guardian identity verification.
-- Preserves all existing guardian_consents and auth.users records.

ALTER TABLE auth.guardian_consents ADD COLUMN contact_confirmation_status VARCHAR(24) NOT NULL DEFAULT 'PENDING';
ALTER TABLE auth.guardian_consents ADD COLUMN contact_confirmed_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE auth.guardian_consents ADD COLUMN legal_verification_status VARCHAR(24) NOT NULL DEFAULT 'NOT_VERIFIED';
ALTER TABLE auth.guardian_consents ADD COLUMN last_email_sent_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE auth.guardian_consents ADD COLUMN email_send_count INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS auth.guardian_consent_tokens (
    id             UUID PRIMARY KEY,
    consent_id     UUID        NOT NULL REFERENCES auth.guardian_consents (id) ON DELETE CASCADE,
    minor_user_id  UUID        NOT NULL,
    token_hash     VARCHAR(64) NOT NULL,
    expires_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at        TIMESTAMP WITH TIME ZONE,
    revoked_at     TIMESTAMP WITH TIME ZONE,
    action_taken   VARCHAR(24),
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uk_guardian_consent_token_hash UNIQUE (token_hash),
    CONSTRAINT chk_guardian_token_action CHECK (
        action_taken IS NULL OR action_taken IN ('CONFIRMED', 'DECLINED')
    )
);

CREATE INDEX IF NOT EXISTS idx_guardian_tokens_consent
    ON auth.guardian_consent_tokens (consent_id, created_at DESC);
