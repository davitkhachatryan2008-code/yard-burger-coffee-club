-- Coffee Club membership system — initial schema
-- All business-critical rules (expiry, one coffee per day) are enforced in the
-- database so they hold no matter how many API instances or staff devices run.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- staff
CREATE TABLE staff_users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  name           text NOT NULL,
  password_hash  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('admin', 'staff')),
  active         boolean NOT NULL DEFAULT true,
  token_version  integer NOT NULL DEFAULT 0,   -- bump to revoke all sessions
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_users_email_uq ON staff_users (lower(email));

-- ---------------------------------------------------------------- members
CREATE TABLE members (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                       text NOT NULL,
  email                      text,
  phone                      text,
  password_hash              text,             -- null until the member claims the app account
  activation_code_hash       text,             -- one-time code for counter-registered members
  activation_code_expires_at timestamptz,
  token_version              integer NOT NULL DEFAULT 0,
  notes                      text,
  created_by                 uuid REFERENCES staff_users(id),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  deleted_at                 timestamptz
);
CREATE UNIQUE INDEX members_email_uq ON members (lower(email))
  WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX members_name_idx ON members (lower(name));

-- ---------------------------------------------------------------- memberships
-- status: pending (awaiting payment), active, cancelled.
-- "expired" is derived: status = 'active' AND expires_at <= now().
CREATE TABLE memberships (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      uuid NOT NULL REFERENCES members(id),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'cancelled')),
  starts_at      timestamptz,
  expires_at     timestamptz,
  activated_by   uuid REFERENCES staff_users(id),
  cancelled_at   timestamptz,
  cancelled_by   uuid REFERENCES staff_users(id),
  cancel_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'active' OR (starts_at IS NOT NULL AND expires_at > starts_at))
);
CREATE INDEX memberships_member_idx ON memberships (member_id, expires_at DESC);

-- ---------------------------------------------------------------- payments
CREATE TABLE payments (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id                   uuid NOT NULL REFERENCES members(id),
  membership_id               uuid REFERENCES memberships(id),
  amount_cents                integer NOT NULL CHECK (amount_cents > 0),
  currency                    text NOT NULL DEFAULT 'usd',
  method                      text NOT NULL CHECK (method IN ('cash', 'card_terminal', 'stripe', 'other')),
  status                      text NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid', 'refunded')),
  reference                   text,
  stripe_checkout_session_id  text UNIQUE,
  recorded_by                 uuid REFERENCES staff_users(id),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  refunded_at                 timestamptz
);
CREATE INDEX payments_member_idx ON payments (member_id, created_at DESC);

-- ---------------------------------------------------------------- cards (QR codes)
-- Each member has at most one active 'app' card and one active 'physical' card.
-- Both point at the member, so redemptions are shared across them.
CREATE TABLE cards (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      uuid NOT NULL REFERENCES members(id),
  kind           text NOT NULL CHECK (kind IN ('app', 'physical')),
  token          text NOT NULL UNIQUE,          -- random, encoded in the QR code
  card_number    text NOT NULL UNIQUE,          -- short human-readable number printed on the card
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  printed_at     timestamptz,
  revoked_at     timestamptz,
  revoked_by     uuid REFERENCES staff_users(id),
  revoke_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cards_one_active_per_kind ON cards (member_id, kind) WHERE status = 'active';

-- ---------------------------------------------------------------- redemptions
CREATE TABLE redemptions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id        uuid NOT NULL REFERENCES members(id),
  membership_id    uuid NOT NULL REFERENCES memberships(id),
  card_id          uuid NOT NULL REFERENCES cards(id),
  staff_id         uuid NOT NULL REFERENCES staff_users(id),
  redeemed_on      date NOT NULL,                -- calendar day in the restaurant's time zone
  redeemed_at      timestamptz NOT NULL DEFAULT now(),
  idempotency_key  text UNIQUE,
  voided_at        timestamptz,
  voided_by        uuid REFERENCES staff_users(id),
  void_reason      text
);
-- The hard guarantee: one non-voided free coffee per member per calendar day,
-- regardless of which card (app or physical) was scanned.
CREATE UNIQUE INDEX redemptions_one_per_day ON redemptions (member_id, redeemed_on) WHERE voided_at IS NULL;
CREATE INDEX redemptions_day_idx ON redemptions (redeemed_on DESC, redeemed_at DESC);

-- ---------------------------------------------------------------- audit log
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  actor_type  text NOT NULL CHECK (actor_type IN ('staff', 'member', 'system')),
  actor_id    uuid,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   uuid,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id, created_at DESC);

-- ================================================================ functions

-- Exactly six calendar months later, computed on the local wall clock of the
-- restaurant (so DST changes don't shift the time). Postgres clamps to the end
-- of shorter months: Aug 31 -> Feb 28 (or Feb 29 in a leap year).
CREATE FUNCTION add_six_months(p_ts timestamptz, p_tz text)
RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT ((p_ts AT TIME ZONE p_tz) + interval '6 months') AT TIME ZONE p_tz
$$;

-- Activates a pending membership. If the member already has active time left,
-- the new term starts when the current one ends (a renewal); otherwise now.
CREATE FUNCTION activate_membership(p_membership_id uuid, p_staff_id uuid, p_tz text)
RETURNS memberships LANGUAGE plpgsql AS $$
DECLARE
  v_ms     memberships;
  v_start  timestamptz;
BEGIN
  SELECT * INTO v_ms FROM memberships WHERE id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'membership_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_ms.status = 'active' THEN RETURN v_ms; END IF;            -- idempotent
  IF v_ms.status = 'cancelled' THEN RAISE EXCEPTION 'membership_cancelled' USING ERRCODE = 'P0001'; END IF;

  -- Serialize activations for the same member.
  PERFORM 1 FROM members WHERE id = v_ms.member_id FOR UPDATE;

  SELECT greatest(now(), coalesce(max(expires_at), now())) INTO v_start
    FROM memberships
   WHERE member_id = v_ms.member_id AND status = 'active' AND expires_at > now();

  UPDATE memberships
     SET status = 'active', starts_at = v_start,
         expires_at = add_six_months(v_start, p_tz), activated_by = p_staff_id
   WHERE id = p_membership_id
  RETURNING * INTO v_ms;
  RETURN v_ms;
END $$;

-- Result of looking up / redeeming a QR code.
CREATE TYPE scan_result AS (
  result             text,         -- redeemed | eligible | already_redeemed | expired | cancelled
                                   -- | not_started | no_membership | card_revoked | unknown_card
  member_id          uuid,
  member_name        text,
  card_id            uuid,
  card_kind          text,
  card_number        text,
  membership_id      uuid,
  starts_at          timestamptz,
  expires_at         timestamptz,
  redemption_id      uuid,
  redeemed_at        timestamptz,
  redeemed_by_name   text,
  redeemed_on        date
);

-- Look up a card (p_commit = false) or redeem today's free coffee (p_commit = true).
-- Concurrency: the member row is locked FOR UPDATE before the "already redeemed"
-- check, so two staff scanning the app QR and the physical card at the same
-- instant are serialized; the partial unique index is a second safety net.
CREATE FUNCTION scan_card(p_token text, p_staff_id uuid, p_idempotency_key text, p_tz text, p_commit boolean)
RETURNS scan_result LANGUAGE plpgsql AS $$
DECLARE
  v_today  date := (now() AT TIME ZONE p_tz)::date;
  v_card   cards;
  v_member members;
  v_ms     memberships;
  v_red    redemptions;
  r        scan_result;
BEGIN
  -- Replay of a request that already succeeded (e.g. a network retry).
  IF p_commit AND p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_red FROM redemptions WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT * INTO v_card FROM cards WHERE id = v_red.card_id;
      p_token := v_card.token;   -- fall through and report the stored redemption
    END IF;
  END IF;

  SELECT * INTO v_card FROM cards WHERE token = p_token OR card_number = p_token LIMIT 1;
  IF NOT FOUND THEN r.result := 'unknown_card'; RETURN r; END IF;

  r.card_id := v_card.id; r.card_kind := v_card.kind; r.card_number := v_card.card_number;

  IF p_commit THEN
    SELECT * INTO v_member FROM members WHERE id = v_card.member_id FOR UPDATE;
  ELSE
    SELECT * INTO v_member FROM members WHERE id = v_card.member_id;
  END IF;
  IF v_member.deleted_at IS NOT NULL THEN r.result := 'unknown_card'; RETURN r; END IF;

  r.member_id := v_member.id; r.member_name := v_member.name;

  IF v_card.status <> 'active' THEN r.result := 'card_revoked'; RETURN r; END IF;

  -- Current membership: active and inside its term.
  SELECT * INTO v_ms FROM memberships
   WHERE member_id = v_member.id AND status = 'active'
     AND starts_at <= now() AND expires_at > now()
   ORDER BY starts_at LIMIT 1;

  IF NOT FOUND THEN
    -- Explain why: most recent relevant membership wins.
    SELECT * INTO v_ms FROM memberships
     WHERE member_id = v_member.id AND status IN ('active', 'cancelled')
     ORDER BY coalesce(expires_at, created_at) DESC LIMIT 1;
    IF NOT FOUND THEN r.result := 'no_membership';
    ELSE
      r.membership_id := v_ms.id; r.starts_at := v_ms.starts_at; r.expires_at := v_ms.expires_at;
      IF v_ms.status = 'cancelled' THEN r.result := 'cancelled';
      ELSIF v_ms.starts_at > now() THEN r.result := 'not_started';
      ELSE r.result := 'expired';
      END IF;
    END IF;
    RETURN r;
  END IF;

  r.membership_id := v_ms.id; r.starts_at := v_ms.starts_at; r.expires_at := v_ms.expires_at;

  -- Already had today's coffee (with either card)?
  SELECT * INTO v_red FROM redemptions
   WHERE member_id = v_member.id AND redeemed_on = v_today AND voided_at IS NULL;
  IF FOUND THEN
    r.redemption_id := v_red.id; r.redeemed_at := v_red.redeemed_at; r.redeemed_on := v_red.redeemed_on;
    SELECT name INTO r.redeemed_by_name FROM staff_users WHERE id = v_red.staff_id;
    IF p_commit AND p_idempotency_key IS NOT NULL AND v_red.idempotency_key = p_idempotency_key THEN
      r.result := 'redeemed';            -- same request replayed: report success again
    ELSE
      r.result := 'already_redeemed';
    END IF;
    RETURN r;
  END IF;

  IF NOT p_commit THEN r.result := 'eligible'; RETURN r; END IF;

  BEGIN
    INSERT INTO redemptions (member_id, membership_id, card_id, staff_id, redeemed_on, idempotency_key)
    VALUES (v_member.id, v_ms.id, v_card.id, p_staff_id, v_today, p_idempotency_key)
    RETURNING * INTO v_red;
  EXCEPTION WHEN unique_violation THEN
    -- Should be impossible thanks to the row lock, but never double-redeem.
    r.result := 'already_redeemed'; RETURN r;
  END;

  r.result := 'redeemed';
  r.redemption_id := v_red.id; r.redeemed_at := v_red.redeemed_at; r.redeemed_on := v_red.redeemed_on;
  SELECT name INTO r.redeemed_by_name FROM staff_users WHERE id = p_staff_id;

  -- Fan out to every API instance (they LISTEN and push to dashboards).
  PERFORM pg_notify('coffee_events', json_build_object(
    'type', 'redemption.created', 'redemptionId', v_red.id, 'memberId', v_member.id,
    'memberName', v_member.name, 'cardKind', v_card.kind, 'staffName', r.redeemed_by_name,
    'redeemedAt', v_red.redeemed_at, 'redeemedOn', v_red.redeemed_on)::text);
  RETURN r;
END $$;
