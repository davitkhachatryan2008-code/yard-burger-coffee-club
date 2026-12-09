-- "Connect phone" for staff: a short-lived sign-in code shown as a QR, so staff can open the
-- staff app on their phone without typing email and password.
ALTER TABLE staff_users
  ADD COLUMN IF NOT EXISTS login_link_hash text,
  ADD COLUMN IF NOT EXISTS login_link_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS staff_users_login_link_hash_idx
  ON staff_users (login_link_hash) WHERE login_link_hash IS NOT NULL;
