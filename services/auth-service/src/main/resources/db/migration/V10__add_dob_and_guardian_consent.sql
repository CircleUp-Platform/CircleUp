-- CircleUp Auth Service — V10 additive migration
-- Adds nullable date_of_birth and minor/guardian-consent metadata on auth.users,
-- creates privacy-minimized guardian consent records and immutable audit trail.
-- Preserves all existing auth tables and legacy accounts (null DOB remains valid when policy allows).

ALTER TABLE auth.users ADD COLUMN date_of_birth DATE;
ALTER TABLE auth.users ADD COLUMN is_minor BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE auth.users ADD COLUMN guardian_consent_status VARCHAR(24);

CREATE TABLE IF NOT EXISTS auth.guardian_consents (
    id                        UUID PRIMARY KEY,
    minor_user_id             UUID         NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    guardian_contact_hash     VARCHAR(64)  NOT NULL,
    guardian_contact_masked   VARCHAR(160) NOT NULL,
    guardian_relationship     VARCHAR(32)  NOT NULL,
    status                    VARCHAR(24)  NOT NULL,
    verification_method       VARCHAR(48)  NOT NULL,
    verification_evidence_ref VARCHAR(255),
    policy_version            VARCHAR(32)  NOT NULL DEFAULT 'v1.0-dpdp',
    consented_at              TIMESTAMP WITH TIME ZONE,
    revoked_at                TIMESTAMP WITH TIME ZONE,
    expires_at                TIMESTAMP WITH TIME ZONE,
    created_at                TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_guardian_consent_status CHECK (
        status IN ('PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED')
    ),
    CONSTRAINT chk_guardian_relationship CHECK (
        guardian_relationship IN ('PARENT', 'LEGAL_GUARDIAN')
    ),
    CONSTRAINT uk_guardian_consent_minor UNIQUE (minor_user_id)
);

CREATE INDEX IF NOT EXISTS idx_guardian_consents_status
    ON auth.guardian_consents (status, created_at DESC);

CREATE TABLE IF NOT EXISTS auth.guardian_consent_audit_logs (
    id              UUID PRIMARY KEY,
    consent_id      UUID         NOT NULL REFERENCES auth.guardian_consents (id) ON DELETE CASCADE,
    minor_user_id   UUID         NOT NULL,
    action          VARCHAR(32)  NOT NULL,
    previous_status VARCHAR(24),
    new_status      VARCHAR(24)  NOT NULL,
    actor_user_id   UUID,
    policy_version  VARCHAR(32)  NOT NULL,
    note            VARCHAR(500),
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_guardian_audit_action CHECK (
        action IN ('REQUESTED', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED')
    )
);

CREATE INDEX IF NOT EXISTS idx_guardian_audit_consent_created
    ON auth.guardian_consent_audit_logs (consent_id, created_at DESC);

-- Dynamic policy rule: require verifiable guardian consent for users under 18 (enabled by default).
INSERT INTO auth.platform_rules (
    id, rule_key, name, description, category, value_type, rule_value, enabled, scope_type, scope_id, min_value, max_value, version
) VALUES (
    '10000000-0000-4000-8000-000000000013',
    'user.minor.guardian_consent.required',
    'Require guardian consent for minors',
    'Requires verified guardian consent before activating accounts for users under 18.',
    'USER',
    'BOOLEAN',
    'true',
    TRUE,
    'GLOBAL',
    NULL,
    NULL,
    NULL,
    1
);
