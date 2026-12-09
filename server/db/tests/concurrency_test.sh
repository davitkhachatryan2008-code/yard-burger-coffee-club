#!/usr/bin/env bash
# Fires 20 simultaneous redemptions (alternating app/physical card) from separate
# connections. Exactly one must succeed.   Usage: PSQL="psql -d mydb" ./concurrency_test.sh
set -euo pipefail
PSQL=${PSQL:-psql}
$PSQL -q -v ON_ERROR_STOP=1 <<SQL
DELETE FROM redemptions WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM cards WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM memberships WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM members WHERE id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM staff_users WHERE id='00000000-0000-0000-0000-0000000000f1';
INSERT INTO staff_users (id,email,name,password_hash,role) VALUES ('00000000-0000-0000-0000-0000000000f1','race@x','Racer','x','staff');
INSERT INTO members (id,name,email) VALUES ('00000000-0000-0000-0000-0000000000f2','Race','race@x');
INSERT INTO cards (member_id,kind,token,card_number) VALUES
  ('00000000-0000-0000-0000-0000000000f2','app','RACE-APP','9000-0001'),
  ('00000000-0000-0000-0000-0000000000f2','physical','RACE-CARD','9000-0002');
INSERT INTO memberships (id,member_id) VALUES ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f2');
SELECT activate_membership('00000000-0000-0000-0000-0000000000f3', NULL, 'America/Los_Angeles');
SQL
out=$(mktemp)
for i in $(seq 1 20); do
  tok=$([ $((i % 2)) -eq 0 ] && echo RACE-APP || echo RACE-CARD)
  $PSQL -At -c "SELECT result FROM scan_card('$tok','00000000-0000-0000-0000-0000000000f1','race-$i','America/Los_Angeles',true)" >>"$out" &
done
wait
sort "$out" | uniq -c
ok=$(grep -c '^redeemed$' "$out" || true)
rows=$($PSQL -At -c "SELECT count(*) FROM redemptions WHERE member_id='00000000-0000-0000-0000-0000000000f2'")
$PSQL -q -c "DELETE FROM redemptions WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM cards WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM memberships WHERE member_id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM members WHERE id='00000000-0000-0000-0000-0000000000f2'; DELETE FROM staff_users WHERE id='00000000-0000-0000-0000-0000000000f1';"
if [ "$ok" = 1 ] && [ "$rows" = 1 ]; then echo "PASS: exactly one redemption"; else echo "FAIL: $ok successes, $rows rows"; exit 1; fi
