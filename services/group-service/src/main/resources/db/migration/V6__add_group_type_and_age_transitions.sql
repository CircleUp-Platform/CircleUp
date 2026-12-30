-- V4__add_group_type_and_age_transitions.sql
-- Additive migration for Major/Minor group types and 48-hour minor-admin role transfers.
-- Preserves all existing groups (defaulting to COMMON) and memberships untouched.

ALTER TABLE groups
    ADD COLUMN IF NOT EXISTS group_type VARCHAR(20) NOT NULL DEFAULT 'COMMON';

ALTER TABLE groups
    DROP CONSTRAINT IF EXISTS chk_groups_group_type;

ALTER TABLE groups
    ADD CONSTRAINT chk_groups_group_type
        CHECK (group_type IN ('MAJOR_ONLY', 'MINOR_ONLY', 'COMMON'));

CREATE TABLE IF NOT EXISTS admin_role_transfers (
    transfer_id            VARCHAR(255) NOT NULL,
    group_id               VARCHAR(255) NOT NULL,
    outgoing_admin_user_id VARCHAR(255) NOT NULL,
    status                 VARCHAR(24)  NOT NULL,
    deadline_at            TIMESTAMP    NOT NULL,
    promoted_admin_user_id VARCHAR(255),
    created_at             TIMESTAMP    NOT NULL,
    resolved_at            TIMESTAMP,
    CONSTRAINT pk_admin_role_transfers PRIMARY KEY (transfer_id),
    CONSTRAINT uq_admin_role_transfers_active UNIQUE (group_id, outgoing_admin_user_id),
    CONSTRAINT chk_admin_role_transfers_status
        CHECK (status IN ('PENDING', 'TRANSFERRED', 'AUTO_PROMOTED', 'GROUP_DELETED', 'CANCELLED'))
);

CREATE INDEX IF NOT EXISTS idx_admin_role_transfers_status_deadline
    ON admin_role_transfers (status, deadline_at);
