-- CircleUp User Service — V5 additive migration
-- Adds nullable account_type ('MAJOR' or 'MINOR') derived from date_of_birth.
-- Preserves all existing rows; backfills rows that already have a date_of_birth.

ALTER TABLE user_service.users
    ADD COLUMN IF NOT EXISTS account_type VARCHAR(16);

UPDATE user_service.users
SET account_type = CASE
    WHEN EXTRACT(YEAR FROM age(CURRENT_DATE, date_of_birth)) < 18 THEN 'MINOR'
    ELSE 'MAJOR'
END
WHERE date_of_birth IS NOT NULL
  AND account_type IS NULL;

ALTER TABLE user_service.users
    DROP CONSTRAINT IF EXISTS chk_user_service_users_account_type;

ALTER TABLE user_service.users
    ADD CONSTRAINT chk_user_service_users_account_type
        CHECK (account_type IS NULL OR account_type IN ('MAJOR', 'MINOR'));
