-- Additive migration: optional group photo URL stored via Media Service
ALTER TABLE group_service.groups
    ADD COLUMN IF NOT EXISTS photo_url VARCHAR(512);
