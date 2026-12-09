-- Admin-only "Deactivate" then "Delete" for members and staff.
-- Deleting hides the person everywhere but keeps payments and free-coffee history for accounting.
ALTER TABLE members ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- A deleted staff member's email can be used again for a new account.
DROP INDEX IF EXISTS staff_users_email_uq;
CREATE UNIQUE INDEX staff_users_email_uq ON staff_users (lower(email)) WHERE deleted_at IS NULL;
