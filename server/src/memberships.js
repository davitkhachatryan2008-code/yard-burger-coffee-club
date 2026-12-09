import { config } from './config.js';

/** Derive the display state of one membership row. */
export function membershipState(ms, now = new Date()) {
  if (!ms) return 'none';
  if (ms.status === 'cancelled') return 'cancelled';
  if (ms.status === 'pending') return 'pending';
  if (new Date(ms.starts_at) > now) return 'upcoming';
  if (new Date(ms.expires_at) <= now) return 'expired';
  return 'active';
}

export function publicMembership(ms) {
  return ms && {
    id: ms.id,
    status: ms.status,
    state: membershipState(ms),
    startsAt: ms.starts_at,
    expiresAt: ms.expires_at,
    cancelledAt: ms.cancelled_at,
    cancelReason: ms.cancel_reason,
    createdAt: ms.created_at,
  };
}

/** When the member's first membership was activated (shown on the card), or null if never. */
export async function memberSince(db, memberId) {
  const { rows: [r] } = await db.query(
    `SELECT min(starts_at) AS since FROM memberships
      WHERE member_id = $1 AND status <> 'pending' AND starts_at IS NOT NULL`,
    [memberId],
  );
  return r?.since ?? null;
}

/** Everything needed to show "where does this member stand right now". */
export async function memberStatus(db, memberId) {
  const { rows } = await db.query(
    `SELECT * FROM memberships WHERE member_id = $1 AND status <> 'pending'
      ORDER BY coalesce(starts_at, created_at) DESC`,
    [memberId],
  );
  const now = new Date();
  const current = rows.find((m) => membershipState(m, now) === 'active') || null;
  // rows are newest-first, so the last upcoming row is the next term to start
  const upcoming = rows.filter((m) => membershipState(m, now) === 'upcoming').at(-1) || null;
  const latest = rows[0] || null;
  // End of all paid time (current + any queued renewals)
  const paidThrough = rows
    .filter((m) => m.status === 'active' && new Date(m.expires_at) > now)
    .reduce((max, m) => (!max || new Date(m.expires_at) > new Date(max) ? m.expires_at : max), null);

  const { rows: today } = await db.query(
    `SELECT r.id, r.redeemed_at, r.redeemed_on, c.kind AS card_kind, s.name AS staff_name
       FROM redemptions r JOIN cards c ON c.id = r.card_id JOIN staff_users s ON s.id = r.staff_id
      WHERE r.member_id = $1 AND r.voided_at IS NULL
        AND r.redeemed_on = (now() AT TIME ZONE $2)::date`,
    [memberId, config.timezone],
  );

  return {
    state: current ? 'active' : membershipState(upcoming || latest, now),
    current: publicMembership(current),
    upcoming: publicMembership(upcoming),
    latest: publicMembership(latest),
    paidThrough,
    redeemedToday: today[0]
      ? { id: today[0].id, at: today[0].redeemed_at, cardKind: today[0].card_kind, staffName: today[0].staff_name }
      : null,
  };
}

/**
 * Create a membership + its payment and activate it, in the caller's transaction.
 * Returns the activated membership row.
 */
export async function sellMembership(db, { memberId, amountCents, currency, method, reference, staffId, stripeSessionId = null }) {
  const { rows: [ms] } = await db.query(
    `INSERT INTO memberships (member_id) VALUES ($1) RETURNING *`,
    [memberId],
  );
  const { rows: [payment] } = await db.query(
    `INSERT INTO payments (member_id, membership_id, amount_cents, currency, method, reference, recorded_by, stripe_checkout_session_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [memberId, ms.id, amountCents, currency, method, reference || null, staffId, stripeSessionId],
  );
  const { rows: [active] } = await db.query(
    'SELECT * FROM activate_membership($1, $2, $3)',
    [ms.id, staffId, config.timezone],
  );
  return { membership: active, payment };
}
