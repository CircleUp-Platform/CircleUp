-- CircleUp Auth Service — V9 additive migration
-- Dynamic Admin Rules Catalog and immutable change-history audit log.
-- Preserves all existing auth tables and data. No executable scripts stored.

CREATE TABLE IF NOT EXISTS auth.platform_rules (
    id                  UUID PRIMARY KEY,
    rule_key            VARCHAR(100) NOT NULL,
    name                VARCHAR(160) NOT NULL,
    description         VARCHAR(500) NOT NULL,
    category            VARCHAR(32)  NOT NULL,
    value_type          VARCHAR(16)  NOT NULL,
    rule_value          VARCHAR(255) NOT NULL,
    enabled             BOOLEAN      NOT NULL DEFAULT FALSE,
    scope_type          VARCHAR(24)  NOT NULL DEFAULT 'GLOBAL',
    scope_id            VARCHAR(100),
    min_value           BIGINT,
    max_value           BIGINT,
    version             BIGINT       NOT NULL DEFAULT 1,
    created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_admin_id UUID,
    updated_by_admin_id UUID,

    CONSTRAINT chk_platform_rules_category CHECK (
        category IN ('GROUP', 'USER', 'MEDIA', 'CALL', 'FEATURE', 'SECURITY')
    ),
    CONSTRAINT chk_platform_rules_value_type CHECK (
        value_type IN ('BOOLEAN', 'INTEGER', 'LONG', 'STRING')
    ),
    CONSTRAINT chk_platform_rules_scope_type CHECK (
        scope_type IN ('GLOBAL', 'REGION', 'ORGANIZATION')
    ),
    CONSTRAINT chk_platform_rules_scope_consistency CHECK (
        (scope_type = 'GLOBAL' AND scope_id IS NULL)
        OR (scope_type IN ('REGION', 'ORGANIZATION') AND scope_id IS NOT NULL AND length(trim(scope_id)) > 0)
    ),
    CONSTRAINT chk_platform_rules_key_non_blank CHECK (length(trim(rule_key)) > 0),
    CONSTRAINT chk_platform_rules_value_non_blank CHECK (length(trim(rule_value)) > 0),
    CONSTRAINT chk_platform_rules_version_positive CHECK (version >= 1),
    CONSTRAINT chk_platform_rules_bounds CHECK (
        min_value IS NULL OR max_value IS NULL OR min_value <= max_value
    ),
    CONSTRAINT uk_platform_rules_key_scope UNIQUE (rule_key, scope_type, scope_id)
);

CREATE INDEX IF NOT EXISTS idx_platform_rules_category
    ON auth.platform_rules (category);

CREATE INDEX IF NOT EXISTS idx_platform_rules_scope
    ON auth.platform_rules (scope_type, scope_id);

CREATE TABLE IF NOT EXISTS auth.platform_rule_audit_logs (
    id               UUID PRIMARY KEY,
    rule_id          UUID         NOT NULL REFERENCES auth.platform_rules (id),
    rule_key         VARCHAR(100) NOT NULL,
    scope_type       VARCHAR(24)  NOT NULL,
    scope_id         VARCHAR(100),
    action           VARCHAR(24)  NOT NULL,
    previous_value   VARCHAR(255),
    new_value        VARCHAR(255),
    previous_enabled BOOLEAN,
    new_enabled      BOOLEAN,
    revision         BIGINT       NOT NULL,
    actor_admin_id   UUID         NOT NULL,
    created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_platform_rule_audit_action CHECK (
        action IN ('CREATED', 'UPDATED', 'ENABLED', 'DISABLED')
    )
);

CREATE INDEX IF NOT EXISTS idx_platform_rule_audit_rule_created
    ON auth.platform_rule_audit_logs (rule_id, created_at DESC);

-- Safe default GLOBAL seed rules (optional caps default to enabled=false so existing behavior is unchanged).
INSERT INTO auth.platform_rules (
    id, rule_key, name, description, category, value_type, rule_value, enabled, scope_type, scope_id, min_value, max_value, version
) VALUES
    ('10000000-0000-4000-8000-000000000001', 'group.size.min', 'Minimum group size', 'Minimum number of members allowed in a group.', 'GROUP', 'INTEGER', '1', FALSE, 'GLOBAL', NULL, 1, 1000, 1),
    ('10000000-0000-4000-8000-000000000002', 'group.size.max', 'Maximum group size', 'Maximum number of members allowed in a group.', 'GROUP', 'INTEGER', '100', FALSE, 'GLOBAL', NULL, 2, 10000, 1),
    ('10000000-0000-4000-8000-000000000003', 'user.registration.min_age', 'Minimum registration age', 'Minimum allowed age in years for new account registration.', 'USER', 'INTEGER', '13', FALSE, 'GLOBAL', NULL, 13, 120, 1),
    ('10000000-0000-4000-8000-000000000004', 'user.registration.max_age', 'Maximum registration age', 'Maximum allowed age in years for new account registration.', 'USER', 'INTEGER', '120', FALSE, 'GLOBAL', NULL, 13, 150, 1),
    ('10000000-0000-4000-8000-000000000005', 'group.join.min_age', 'Minimum group joining age', 'Minimum allowed age in years to join a group.', 'GROUP', 'INTEGER', '13', FALSE, 'GLOBAL', NULL, 13, 120, 1),
    ('10000000-0000-4000-8000-000000000006', 'group.join.max_age', 'Maximum group joining age', 'Maximum allowed age in years to join a group.', 'GROUP', 'INTEGER', '120', FALSE, 'GLOBAL', NULL, 13, 150, 1),
    ('10000000-0000-4000-8000-000000000007', 'feature.registration.enabled', 'Allow new user registration', 'Controls whether public account registration is permitted.', 'FEATURE', 'BOOLEAN', 'true', TRUE, 'GLOBAL', NULL, NULL, NULL, 1),
    ('10000000-0000-4000-8000-000000000008', 'feature.calls.enabled', 'Enable group calls', 'Controls whether group audio/video calling is available platform-wide.', 'FEATURE', 'BOOLEAN', 'true', TRUE, 'GLOBAL', NULL, NULL, NULL, 1),
    ('10000000-0000-4000-8000-000000000009', 'media.image.max_size_bytes', 'Maximum image upload size (bytes)', 'Maximum allowed image upload size per file (default 10 MB).', 'MEDIA', 'LONG', '10485760', TRUE, 'GLOBAL', NULL, 1024, 104857600, 1),
    ('10000000-0000-4000-8000-000000000010', 'media.group.storage_quota_bytes', 'Group storage quota (bytes)', 'Maximum total media storage permitted per group (default 500 MB).', 'MEDIA', 'LONG', '524288000', FALSE, 'GLOBAL', NULL, 1048576, 107374182400, 1),
    ('10000000-0000-4000-8000-000000000011', 'call.participants.max', 'Maximum call participants', 'Maximum simultaneous participants permitted per active group call.', 'CALL', 'INTEGER', '16', FALSE, 'GLOBAL', NULL, 2, 500, 1),
    ('10000000-0000-4000-8000-000000000012', 'call.duration.max_minutes', 'Maximum call duration (minutes)', 'Maximum allowed duration for an active group call.', 'CALL', 'INTEGER', '120', FALSE, 'GLOBAL', NULL, 5, 1440, 1);
