-- Additive migration: allow ADMIN role alongside OWNER and MEMBER
ALTER TABLE group_service.group_memberships
    DROP CONSTRAINT IF EXISTS chk_group_memberships_role;

ALTER TABLE group_service.group_memberships
    ADD CONSTRAINT chk_group_memberships_role
        CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER'));
