-- The owner: one protected admin account that no other admin can disable, demote, delete,
-- reset the password of, or sign in as. Which account it is comes from OWNER_EMAIL
-- (or ADMIN_EMAIL) on the server, set at every start — see server/src/index.js.
ALTER TABLE staff_users ADD COLUMN is_owner boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX staff_users_one_owner ON staff_users ((true)) WHERE is_owner;
