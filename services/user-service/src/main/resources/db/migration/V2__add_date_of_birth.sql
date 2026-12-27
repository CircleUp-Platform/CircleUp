-- CircleUp User Service — V2 additive migration
-- Adds nullable date_of_birth on user_service.users.
-- Preserves all existing profile rows (legacy users remain NULL).
-- DOB is never exposed in public profile/search/batch DTOs.

ALTER TABLE user_service.users ADD COLUMN date_of_birth DATE;
