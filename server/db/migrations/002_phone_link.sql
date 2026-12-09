-- "Connect phone": staff show a QR (with a short code), the member scans it with their phone
-- and is signed in to the member app without an email or password.
ALTER TABLE members
  ADD COLUMN login_link_hash       text,          -- sha256 of the short-lived code (never the code itself)
  ADD COLUMN login_link_expires_at timestamptz,
  ADD COLUMN app_linked_at         timestamptz;   -- last time a phone was connected this way

CREATE UNIQUE INDEX members_login_link_hash_idx ON members (login_link_hash) WHERE login_link_hash IS NOT NULL;
