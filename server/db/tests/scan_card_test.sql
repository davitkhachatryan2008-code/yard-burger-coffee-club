-- Run against a scratch database AFTER migrations:  psql -v ON_ERROR_STOP=1 -f scan_card_test.sql
BEGIN;
\set tz '\'America/Los_Angeles\''
INSERT INTO staff_users (id,email,name,password_hash,role) VALUES ('00000000-0000-0000-0000-000000000001','a@x','Ana','x','staff');
INSERT INTO members (id,name,email) VALUES ('00000000-0000-0000-0000-0000000000aa','Maya','m@x');
INSERT INTO cards (member_id,kind,token,card_number) VALUES
 ('00000000-0000-0000-0000-0000000000aa','app','APPTOKEN','1000-0001'),
 ('00000000-0000-0000-0000-0000000000aa','physical','CARDTOKEN','1000-0002');

-- 1. no membership yet
SELECT result = 'no_membership' AS ok_no_membership FROM scan_card('APPTOKEN', NULL, NULL, :tz, false);
-- 2. activate -> 6 calendar months
INSERT INTO memberships (id,member_id) VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000aa');
SELECT (expires_at AT TIME ZONE :tz) = ((starts_at AT TIME ZONE :tz) + interval '6 months') AS ok_six_months
  FROM activate_membership('00000000-0000-0000-0000-0000000000b1', NULL, :tz);
-- 3. eligible on lookup, redeem via app card, physical card blocked same day
SELECT result = 'eligible' AS ok_eligible FROM scan_card('APPTOKEN', NULL, NULL, :tz, false);
SELECT result = 'redeemed' AS ok_redeemed FROM scan_card('APPTOKEN','00000000-0000-0000-0000-000000000001','k1', :tz, true);
SELECT result = 'already_redeemed' AND redeemed_by_name='Ana' AS ok_physical_blocked FROM scan_card('CARDTOKEN','00000000-0000-0000-0000-000000000001','k2', :tz, true);
SELECT result = 'already_redeemed' AS ok_card_number_blocked FROM scan_card('1000-0002','00000000-0000-0000-0000-000000000001','k3', :tz, true);
-- 4. idempotent replay of k1 reports success, not a second row
SELECT result = 'redeemed' AS ok_replay FROM scan_card('APPTOKEN','00000000-0000-0000-0000-000000000001','k1', :tz, true);
SELECT count(*) = 1 AS ok_one_row FROM redemptions;
-- 5. yesterday's redemption doesn't block today
UPDATE redemptions SET redeemed_on = redeemed_on - 1;
SELECT result = 'redeemed' AS ok_next_day FROM scan_card('CARDTOKEN','00000000-0000-0000-0000-000000000001','k4', :tz, true);
-- 6. unique index backstop
SAVEPOINT s; 
DO $$ BEGIN
  INSERT INTO redemptions (member_id,membership_id,card_id,staff_id,redeemed_on)
  SELECT member_id,membership_id,card_id,staff_id,redeemed_on FROM redemptions WHERE idempotency_key='k4';
  RAISE EXCEPTION 'FAIL: duplicate allowed';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok_unique_backstop';
END $$;
-- 7. revoked card
UPDATE cards SET status='revoked' WHERE token='CARDTOKEN';
SELECT result = 'card_revoked' AS ok_revoked FROM scan_card('CARDTOKEN', NULL, NULL, :tz, false);
-- 8. expiry
UPDATE memberships SET starts_at = now() - interval '7 months', expires_at = now() - interval '1 month';
SELECT result = 'expired' AS ok_expired FROM scan_card('APPTOKEN', NULL, NULL, :tz, false);
-- 9. month-end clamping + DST-safe wall clock
SELECT add_six_months('2026-08-31 09:30 America/Los_Angeles', :tz) AT TIME ZONE :tz = '2027-02-28 09:30' AS ok_aug31,
       add_six_months('2027-08-31 09:30 America/Los_Angeles', :tz) AT TIME ZONE :tz = '2028-02-29 09:30' AS ok_leap,
       add_six_months('2026-01-15 09:30 America/Los_Angeles', :tz) AT TIME ZONE :tz = '2026-07-15 09:30' AS ok_dst;
-- 10. renewal queues after current term
UPDATE memberships SET starts_at = now() - interval '1 month', expires_at = add_six_months(now() - interval '1 month', 'America/Los_Angeles');
INSERT INTO memberships (id,member_id) VALUES ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000aa');
SELECT m2.starts_at = m1.expires_at AS ok_renewal_queued
  FROM activate_membership('00000000-0000-0000-0000-0000000000b2', NULL, :tz) m2,
       memberships m1 WHERE m1.id='00000000-0000-0000-0000-0000000000b1';
ROLLBACK;
