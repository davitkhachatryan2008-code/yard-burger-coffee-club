import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, one, tx, audit, pool } from '../db.js';
import { makeBackup } from '../backup.js';
import { requireStaff, hashPassword } from '../auth.js';
import { parse, notFound, badRequest, conflict, uuid, email, password, HttpError } from '../http.js';
import { issueCard, publicCard } from '../cards.js';
import { memberStatus, memberSince, publicMembership, sellMembership } from '../memberships.js';
import { publish } from '../events.js';
import { config } from '../config.js';

// Front-of-house tasks (register, take payment, look up, print cards) are open to all staff.
// Destructive / sensitive tasks (cancel, void, edit dates, manage staff) are admin-only.
const anyStaff = requireStaff(['admin', 'staff']);
const adminOnly = requireStaff(['admin']);

const router = Router();

const actor = (req) => ({ actorType: 'staff', actorId: req.staff.id });

// ------------------------------------------------------------------ helpers
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
function newActivationCode() {
  let raw = '';
  for (let i = 0; i < 8; i++) raw += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return {
    display: `${raw.slice(0, 4)}-${raw.slice(4)}`,
    hash: crypto.createHash('sha256').update(raw).digest('hex'),
    expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000),
  };
}

const paymentInput = z.object({
  method: z.enum(['cash', 'card_terminal', 'other']),
  amountCents: z.number().int().positive().max(1_000_000).default(config.priceCents),
  reference: z.string().trim().max(200).optional(),
});

function publicMember(m) {
  return m && {
    id: m.id, name: m.name, email: m.email, phone: m.phone, notes: m.notes,
    hasAppAccount: Boolean(m.password_hash || m.app_linked_at), createdAt: m.created_at, deletedAt: m.deleted_at, deactivatedAt: m.deactivated_at,
  };
}

async function loadMemberDetail(id) {
  const m = await one('SELECT * FROM members WHERE id = $1', [id]);
  if (!m) throw notFound('member_not_found');
  const [memberships, payments, cards, redemptions, status] = await Promise.all([
    query('SELECT * FROM memberships WHERE member_id = $1 ORDER BY created_at DESC', [id]),
    query(`SELECT p.*, s.name AS recorded_by_name FROM payments p LEFT JOIN staff_users s ON s.id = p.recorded_by
            WHERE p.member_id = $1 ORDER BY p.created_at DESC`, [id]),
    query('SELECT * FROM cards WHERE member_id = $1 ORDER BY status, created_at DESC', [id]),
    query(`SELECT r.*, c.kind AS card_kind, c.card_number, s.name AS staff_name
             FROM redemptions r JOIN cards c ON c.id = r.card_id JOIN staff_users s ON s.id = r.staff_id
            WHERE r.member_id = $1 ORDER BY r.redeemed_at DESC LIMIT 200`, [id]),
    memberStatus({ query }, id),
  ]);
  return {
    member: publicMember(m),
    status,
    memberships: memberships.rows.map(publicMembership),
    payments: payments.rows.map((p) => ({
      id: p.id, membershipId: p.membership_id, amountCents: p.amount_cents, currency: p.currency, method: p.method,
      status: p.status, reference: p.reference, recordedBy: p.recorded_by_name, createdAt: p.created_at, refundedAt: p.refunded_at,
    })),
    cards: cards.rows.map(publicCard),
    redemptions: redemptions.rows.map((r) => ({
      id: r.id, at: r.redeemed_at, day: r.redeemed_on, cardKind: r.card_kind, cardNumber: r.card_number,
      staffName: r.staff_name, voidedAt: r.voided_at, voidReason: r.void_reason,
    })),
  };
}

// ------------------------------------------------------------------ dashboard stats
router.get('/stats', anyStaff, async (_req, res) => {
  const s = await one(
    `SELECT
       (SELECT count(DISTINCT ms.member_id) FROM memberships ms JOIN members m ON m.id = ms.member_id
         WHERE ms.status = 'active' AND ms.starts_at <= now() AND ms.expires_at > now()
           AND m.deleted_at IS NULL AND m.deactivated_at IS NULL) AS active_members,
       (SELECT count(*) FROM redemptions
         WHERE voided_at IS NULL AND redeemed_on = (now() AT TIME ZONE $1)::date) AS redeemed_today,
       (SELECT count(DISTINCT ms.member_id) FROM memberships ms JOIN members m ON m.id = ms.member_id
         WHERE ms.status = 'active' AND ms.expires_at > now() AND ms.expires_at <= now() + interval '14 days'
           AND m.deleted_at IS NULL AND m.deactivated_at IS NULL) AS expiring_soon,
       (SELECT coalesce(sum(amount_cents), 0) FROM payments
         WHERE status = 'paid' AND created_at >= date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1) AS revenue_month_cents`,
    [config.timezone],
  );
  res.json({
    activeMembers: Number(s.active_members), redeemedToday: Number(s.redeemed_today),
    expiringSoon: Number(s.expiring_soon), revenueMonthCents: Number(s.revenue_month_cents),
    timezone: config.timezone, priceCents: config.priceCents, currency: config.currency,
  });
});

// ------------------------------------------------------------------ members
router.get('/members', anyStaff, async (req, res) => {
  const { q = '', filter = 'all' } = parse(z.object({
    q: z.string().trim().max(100).optional(),
    filter: z.enum(['all', 'active', 'expired', 'none']).optional(),
  }), req.query);
  const like = `%${q.toLowerCase()}%`;
  const { rows } = await query(
    `WITH cur AS (
       SELECT DISTINCT ON (member_id) member_id, id, status, starts_at, expires_at
         FROM memberships WHERE status IN ('active', 'cancelled')
        ORDER BY member_id, (status = 'active' AND starts_at <= now() AND expires_at > now()) DESC, expires_at DESC
     )
     SELECT m.id, m.name, m.email, m.phone, m.created_at, m.deactivated_at, (m.password_hash IS NOT NULL OR m.app_linked_at IS NOT NULL) AS has_app,
            cur.status, cur.starts_at, cur.expires_at
       FROM members m LEFT JOIN cur ON cur.member_id = m.id
      WHERE m.deleted_at IS NULL
        AND ($1 = '%%' OR lower(m.name) LIKE $1 OR lower(coalesce(m.email, '')) LIKE $1
             OR coalesce(m.phone, '') LIKE $1
             OR EXISTS (SELECT 1 FROM cards c WHERE c.member_id = m.id AND c.card_number LIKE $1))
        AND CASE $2
              WHEN 'active'  THEN m.deactivated_at IS NULL AND cur.status = 'active' AND cur.starts_at <= now() AND cur.expires_at > now()
              WHEN 'expired' THEN cur.member_id IS NOT NULL AND NOT (cur.status = 'active' AND cur.expires_at > now())
              WHEN 'none'    THEN cur.member_id IS NULL
              ELSE true END
      ORDER BY m.created_at DESC LIMIT 5000`,
    [like, filter],
  );
  const now = new Date();
  res.json({
    members: rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, phone: r.phone, hasAppAccount: r.has_app, createdAt: r.created_at,
      expiresAt: r.expires_at,
      state: r.deactivated_at ? 'deactivated' : !r.status ? 'none' : r.status === 'cancelled' ? 'cancelled'
        : new Date(r.starts_at) > now ? 'upcoming' : new Date(r.expires_at) > now ? 'active' : 'expired',
    })),
  });
});

/**
 * Register a member at the counter. Optionally records the $20 payment and activates
 * immediately. Always issues an app QR + a physical card QR, and an activation code
 * the member can use to set up the mobile app.
 */
router.post('/members', anyStaff, async (req, res) => {
  // Only the phone number is required; without a name, the phone number is used as the display name.
  const body = parse(z.object({
    name: z.string().trim().max(100).optional(),
    email: email.optional().or(z.literal('').transform(() => undefined)),
    phone: z.string().trim().min(1).max(30).regex(/^\D*(\d\D*){6,}$/, 'invalid_phone'), // at least 6 digits
    notes: z.string().trim().max(1000).optional(),
    payment: paymentInput.optional(),
  }), req.body);
  body.name ||= body.phone;

  const code = newActivationCode();
  const result = await tx(async (db) => {
    const { rows: [m] } = await db.query(
      `INSERT INTO members (name, email, phone, notes, created_by, activation_code_hash, activation_code_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [body.name, body.email || null, body.phone || null, body.notes || null, req.staff.id,
        body.email ? code.hash : null, body.email ? code.expiresAt : null],
    );
    await issueCard(db, m.id, 'app');
    const physical = await issueCard(db, m.id, 'physical');
    let membership = null;
    if (body.payment) {
      ({ membership } = await sellMembership(db, { memberId: m.id, ...body.payment, currency: config.currency, staffId: req.staff.id }));
    }
    await audit(db, { ...actor(req), action: 'member.created', entity: 'member', entityId: m.id, details: { paid: Boolean(body.payment) } });
    await publish(db, { type: 'membership.changed', memberId: m.id });
    return { member: m, physical, membership };
  });

  res.status(201).json({
    member: publicMember(result.member),
    physicalCard: publicCard(result.physical),
    membership: publicMembership(result.membership),
    activationCode: body.email ? { code: code.display, expiresAt: code.expiresAt } : null,
  });
});

router.get('/members/:id', anyStaff, async (req, res) => {
  res.json(await loadMemberDetail(parse(uuid, req.params.id)));
});

router.patch('/members/:id', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({
    name: z.string().trim().min(1).max(100).optional(),
    email: email.nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  }), req.body);
  const fields = Object.keys(body);
  if (!fields.length) throw badRequest('nothing_to_update');
  const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(', '); // keys come from the zod schema only
  await tx(async (db) => {
    const r = await db.query(`UPDATE members SET ${sets} WHERE id = $1 AND deleted_at IS NULL`, [id, ...fields.map((f) => body[f])]);
    if (!r.rowCount) throw notFound('member_not_found');
    await audit(db, { ...actor(req), action: 'member.updated', entity: 'member', entityId: id, details: { fields } });
  });
  res.json(await loadMemberDetail(id));
});

/**
 * "Connect phone": a short sign-in code, shown to the member as a QR (and as text), that opens the
 * member app already signed in — no email or password needed. It stays valid for 30 minutes and may
 * be used more than once in that time, because on iPhone the home-screen app keeps its own storage
 * and needs to sign in again (the member types the code there).
 */
router.post('/members/:id/phone-link', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const code = newActivationCode();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const r = await query(
    'UPDATE members SET login_link_hash = $2, login_link_expires_at = $3 WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NULL',
    [id, code.hash, expiresAt],
  );
  if (!r.rowCount) throw notFound('member_not_found');
  await audit({ query }, { ...actor(req), action: 'member.phone_link_created', entity: 'member', entityId: id });
  res.json({ code: code.display, expiresAt });
});

/** New one-time code so a counter-registered member can set up the app. */
router.post('/members/:id/activation-code', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const m = await one('SELECT email, password_hash FROM members WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NULL', [id]);
  if (!m) throw notFound('member_not_found');
  if (!m.email) throw badRequest('email_required', 'Add an email address to the member first');
  const code = newActivationCode();
  await query('UPDATE members SET activation_code_hash = $2, activation_code_expires_at = $3 WHERE id = $1', [id, code.hash, code.expiresAt]);
  res.json({ activationCode: { code: code.display, expiresAt: code.expiresAt }, hadAppAccount: Boolean(m.password_hash) });
});

// ------------------------------------------------------------------ deactivate / delete (admin only)
/** Deactivate: every QR stops working and the member is signed out everywhere. Can be undone. */
router.post('/members/:id/deactivate', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  await tx(async (db) => {
    const r = await db.query(
      `UPDATE members SET deactivated_at = now(), token_version = token_version + 1,
              login_link_hash = NULL, login_link_expires_at = NULL, activation_code_hash = NULL
        WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NULL`,
      [id],
    );
    if (!r.rowCount) throw notFound('member_not_found_or_already_deactivated');
    await db.query(
      `UPDATE cards SET status = 'revoked', revoked_at = now(), revoked_by = $2, revoke_reason = 'member deactivated'
        WHERE member_id = $1 AND status = 'active'`,
      [id, req.staff.id],
    );
    await audit(db, { ...actor(req), action: 'member.deactivated', entity: 'member', entityId: id });
    await publish(db, { type: 'membership.changed', memberId: id });
  });
  res.json(await loadMemberDetail(id));
});

/** Undo a deactivation: new app QR and new physical card are issued (the old ones stay off). */
router.post('/members/:id/reactivate', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  await tx(async (db) => {
    const r = await db.query(
      'UPDATE members SET deactivated_at = NULL WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NOT NULL',
      [id],
    );
    if (!r.rowCount) throw notFound('member_not_deactivated');
    await issueCard(db, id, 'app', { staffId: req.staff.id, reason: 'reactivated' });
    await issueCard(db, id, 'physical', { staffId: req.staff.id, reason: 'reactivated' });
    await audit(db, { ...actor(req), action: 'member.reactivated', entity: 'member', entityId: id });
    await publish(db, { type: 'membership.changed', memberId: id });
  });
  res.json(await loadMemberDetail(id));
});

/**
 * Delete a deactivated member: name, email, phone and notes are erased and the member disappears
 * from every list. Payments and free-coffee history stay (as "Deleted member") for the accounts.
 */
router.delete('/members/:id', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  await tx(async (db) => {
    const r = await db.query(
      `UPDATE members SET name = 'Deleted member', email = NULL, phone = NULL, notes = NULL, password_hash = NULL,
              activation_code_hash = NULL, login_link_hash = NULL, deleted_at = now(), token_version = token_version + 1
        WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NOT NULL`,
      [id],
    );
    if (!r.rowCount) throw conflict('deactivate_first', 'Deactivate the member before deleting');
    await audit(db, { ...actor(req), action: 'member.deleted', entity: 'member', entityId: id });
    await publish(db, { type: 'membership.changed', memberId: id });
  });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ payments & memberships
/** Record the $20 payment and activate a 6-month membership (or a renewal that starts when the current one ends). */
router.post('/members/:id/payments', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(paymentInput, req.body);
  await tx(async (db) => {
    const m = await db.query('SELECT 1 FROM members WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NULL', [id]);
    if (!m.rowCount) throw notFound('member_not_found');
    const { membership, payment } = await sellMembership(db, { memberId: id, ...body, currency: config.currency, staffId: req.staff.id });
    await audit(db, { ...actor(req), action: 'membership.sold', entity: 'membership', entityId: membership.id, details: { paymentId: payment.id, ...body } });
    await publish(db, { type: 'membership.changed', memberId: id });
  });
  res.status(201).json(await loadMemberDetail(id));
});

/** Activate a pending membership (e.g. one created before payment was confirmed). */
router.post('/memberships/:id/activate', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const ms = await tx(async (db) => {
    const paid = await db.query(`SELECT 1 FROM payments WHERE membership_id = $1 AND status = 'paid'`, [id]);
    if (!paid.rowCount) throw conflict('payment_required', 'Record a payment before activating');
    const { rows: [m] } = await db.query('SELECT * FROM activate_membership($1, $2, $3)', [id, req.staff.id, config.timezone]);
    await audit(db, { ...actor(req), action: 'membership.activated', entity: 'membership', entityId: id });
    await publish(db, { type: 'membership.changed', memberId: m.member_id });
    return m;
  }).catch((e) => {
    if (e.message === 'membership_not_found') throw notFound(e.message);
    if (e.message === 'membership_cancelled') throw conflict(e.message);
    throw e;
  });
  res.json(await loadMemberDetail(ms.member_id));
});

router.post('/memberships/:id/cancel', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ reason: z.string().trim().min(1).max(500), refund: z.boolean().default(false) }), req.body);
  const memberId = await tx(async (db) => {
    const { rows: [ms] } = await db.query(
      `UPDATE memberships SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3
        WHERE id = $1 AND status <> 'cancelled' RETURNING member_id`,
      [id, req.staff.id, body.reason],
    );
    if (!ms) throw notFound('membership_not_found_or_already_cancelled');
    if (body.refund) {
      await db.query(`UPDATE payments SET status = 'refunded', refunded_at = now() WHERE membership_id = $1 AND status = 'paid'`, [id]);
    }
    await audit(db, { ...actor(req), action: 'membership.cancelled', entity: 'membership', entityId: id, details: body });
    await publish(db, { type: 'membership.changed', memberId: ms.member_id });
    return ms.member_id;
  });
  res.json(await loadMemberDetail(memberId));
});

/** Manual date correction (admin only, audited). */
router.patch('/memberships/:id', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ expiresAt: z.iso.datetime({ offset: true }), reason: z.string().trim().min(1).max(500) }), req.body);
  const memberId = await tx(async (db) => {
    const { rows: [before] } = await db.query('SELECT * FROM memberships WHERE id = $1 FOR UPDATE', [id]);
    if (!before || before.status !== 'active') throw notFound('active_membership_not_found');
    if (new Date(body.expiresAt) <= new Date(before.starts_at)) throw badRequest('expiry_before_start');
    await db.query('UPDATE memberships SET expires_at = $2 WHERE id = $1', [id, body.expiresAt]);
    await audit(db, { ...actor(req), action: 'membership.expiry_changed', entity: 'membership', entityId: id,
      details: { from: before.expires_at, to: body.expiresAt, reason: body.reason } });
    await publish(db, { type: 'membership.changed', memberId: before.member_id });
    return before.member_id;
  });
  res.json(await loadMemberDetail(memberId));
});

// ------------------------------------------------------------------ cards
/** Issue a replacement (lost card / lost phone). The old QR stops working immediately. */
router.post('/members/:id/cards', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ kind: z.enum(['app', 'physical']), reason: z.string().trim().max(200).default('lost') }), req.body);
  const card = await tx(async (db) => {
    const m = await db.query('SELECT 1 FROM members WHERE id = $1 AND deleted_at IS NULL AND deactivated_at IS NULL FOR UPDATE', [id]);
    if (!m.rowCount) throw notFound('member_not_found');
    const c = await issueCard(db, id, body.kind, { staffId: req.staff.id, reason: body.reason });
    await audit(db, { ...actor(req), action: 'card.issued', entity: 'card', entityId: c.id, details: body });
    await publish(db, { type: 'card.changed', memberId: id });
    return c;
  });
  res.status(201).json({ card: publicCard(card) });
});

router.post('/cards/:id/revoke', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ reason: z.string().trim().min(1).max(200) }), req.body);
  const c = await tx(async (db) => {
    const { rows: [card] } = await db.query(
      `UPDATE cards SET status = 'revoked', revoked_at = now(), revoked_by = $2, revoke_reason = $3
        WHERE id = $1 AND status = 'active' RETURNING *`,
      [id, req.staff.id, body.reason],
    );
    if (!card) throw notFound('active_card_not_found');
    await audit(db, { ...actor(req), action: 'card.revoked', entity: 'card', entityId: id, details: body });
    await publish(db, { type: 'card.changed', memberId: card.member_id });
    return card;
  });
  res.json({ card: publicCard(c) });
});

router.get('/cards/:id', anyStaff, async (req, res) => {
  const c = await one(
    `SELECT c.*, m.name AS member_name FROM cards c JOIN members m ON m.id = c.member_id WHERE c.id = $1`,
    [parse(uuid, req.params.id)],
  );
  if (!c) throw notFound('card_not_found');
  res.json({
    card: publicCard(c), memberName: c.member_name, clubName: config.clubName,
    memberSince: await memberSince({ query }, c.member_id), timezone: config.timezone,
  });
});

router.post('/cards/:id/printed', anyStaff, async (req, res) => {
  await query('UPDATE cards SET printed_at = now() WHERE id = $1', [parse(uuid, req.params.id)]);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ redemption history
router.get('/redemptions', anyStaff, async (req, res) => {
  const q = parse(z.object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    memberId: uuid.optional(),
    includeVoided: z.enum(['true', 'false']).optional(),
  }), req.query);
  const { rows } = await query(
    `SELECT r.*, m.name AS member_name, c.kind AS card_kind, c.card_number, s.name AS staff_name
       FROM redemptions r
       JOIN members m ON m.id = r.member_id JOIN cards c ON c.id = r.card_id JOIN staff_users s ON s.id = r.staff_id
      WHERE ($1::date IS NULL OR r.redeemed_on >= $1) AND ($2::date IS NULL OR r.redeemed_on <= $2)
        AND ($3::uuid IS NULL OR r.member_id = $3) AND ($4 OR r.voided_at IS NULL)
      ORDER BY r.redeemed_at DESC LIMIT 20001`,
    [q.from || null, q.to || null, q.memberId || null, q.includeVoided === 'true'],
  );
  // 20,000 rows is several months of a busy club; if a range is even bigger, say so instead of cutting silently.
  const truncated = rows.length > 20000;
  if (truncated) rows.length = 20000;
  res.json({
    truncated,
    redemptions: rows.map((r) => ({
      id: r.id, at: r.redeemed_at, day: r.redeemed_on, memberId: r.member_id, memberName: r.member_name,
      cardKind: r.card_kind, cardNumber: r.card_number, staffName: r.staff_name, voidedAt: r.voided_at, voidReason: r.void_reason,
    })),
  });
});

/** Undo a mistaken redemption (admin only). The member can then redeem again that day. */
router.post('/redemptions/:id/void', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ reason: z.string().trim().min(1).max(500) }), req.body);
  await tx(async (db) => {
    const { rows: [r] } = await db.query(
      `UPDATE redemptions SET voided_at = now(), voided_by = $2, void_reason = $3
        WHERE id = $1 AND voided_at IS NULL RETURNING member_id`,
      [id, req.staff.id, body.reason],
    );
    if (!r) throw notFound('redemption_not_found');
    await audit(db, { ...actor(req), action: 'redemption.voided', entity: 'redemption', entityId: id, details: body });
    await publish(db, { type: 'redemption.voided', redemptionId: id, memberId: r.member_id });
  });
  res.json({ ok: true });
});

router.get('/audit', adminOnly, async (req, res) => {
  const { entityId } = parse(z.object({ entityId: uuid.optional() }), req.query);
  const { rows } = await query(
    `SELECT a.*, s.name AS staff_name FROM audit_log a LEFT JOIN staff_users s ON a.actor_type = 'staff' AND s.id = a.actor_id
      WHERE ($1::uuid IS NULL OR a.entity_id = $1) ORDER BY a.created_at DESC LIMIT 300`,
    [entityId || null],
  );
  res.json({ entries: rows });
});

/** Admin: download a full copy of all data (members, payments, coffees, staff, log) as JSON. */
router.get('/backup', adminOnly, async (req, res) => {
  const backup = await makeBackup(pool);
  await audit({ query }, { ...actor(req), action: 'backup.downloaded', entity: 'backup' });
  const day = new Date().toISOString().slice(0, 10);
  res.set('Content-Disposition', `attachment; filename="coffee-club-backup-${day}.json"`);
  res.json(backup);
});

// ------------------------------------------------------------------ staff accounts
router.get('/staff', adminOnly, async (_req, res) => {
  const { rows } = await query('SELECT id, email, name, role, active, is_owner, created_at FROM staff_users WHERE deleted_at IS NULL ORDER BY is_owner DESC, name');
  res.json({ staff: rows });
});

router.post('/staff', adminOnly, async (req, res) => {
  const body = parse(z.object({ email, name: z.string().trim().min(1).max(100), role: z.enum(['admin', 'staff']), password }), req.body);
  const u = await tx(async (db) => {
    const { rows: [u] } = await db.query(
      `INSERT INTO staff_users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role, active, is_owner, created_at`,
      [body.email, body.name, body.role, await hashPassword(body.password)],
    );
    await audit(db, { ...actor(req), action: 'staff.created', entity: 'staff', entityId: u.id, details: { role: body.role } });
    return u;
  });
  res.status(201).json({ staff: u });
});

/** The owner account can only be changed by the owner. Nobody else may disable, demote, delete it, reset its password or sign in as it. */
async function protectOwner(req, id) {
  if (id === req.staff.id) return;
  const row = await one('SELECT is_owner FROM staff_users WHERE id = $1', [id]);
  if (row?.is_owner) throw new HttpError(403, 'owner_protected', 'The owner account can only be changed by the owner.');
}

/**
 * Staff "Connect phone" code. Admins can make one for anyone; staff only for themselves.
 * Short (10 min) because it opens a 30-day staff session: a photo of the screen should not stay useful.
 */
router.post('/staff/:id/phone-link', anyStaff, async (req, res) => {
  const id = parse(uuid, req.params.id);
  if (req.staff.role !== 'admin' && id !== req.staff.id) throw new HttpError(403, 'forbidden');
  await protectOwner(req, id);
  const code = newActivationCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const r = await query(
    'UPDATE staff_users SET login_link_hash = $2, login_link_expires_at = $3 WHERE id = $1 AND active',
    [id, code.hash, expiresAt],
  );
  if (!r.rowCount) throw notFound('staff_not_found');
  await audit({ query }, { ...actor(req), action: 'staff.phone_link_created', entity: 'staff', entityId: id });
  res.json({ code: code.display, expiresAt });
});

/** Delete a disabled staff account. Their name stays on past history (who scanned / who took payment). */
router.delete('/staff/:id', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  if (id === req.staff.id) throw badRequest('cannot_delete_self', 'You cannot delete your own account');
  await protectOwner(req, id);
  const r = await query(
    `UPDATE staff_users SET deleted_at = now(), login_link_hash = NULL, token_version = token_version + 1
      WHERE id = $1 AND deleted_at IS NULL AND NOT active`,
    [id],
  );
  if (!r.rowCount) throw conflict('disable_first', 'Disable the staff account before deleting');
  await audit({ query }, { ...actor(req), action: 'staff.deleted', entity: 'staff', entityId: id });
  res.json({ ok: true });
});

router.patch('/staff/:id', adminOnly, async (req, res) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({
    name: z.string().trim().min(1).max(100).optional(),
    role: z.enum(['admin', 'staff']).optional(),
    active: z.boolean().optional(),
    password: password.optional(),
  }), req.body);
  if (id === req.staff.id && (body.active === false || body.role === 'staff')) {
    throw badRequest('cannot_demote_self', 'You cannot deactivate or demote your own account');
  }
  await protectOwner(req, id);
  const u = await tx(async (db) => {
    const { rows: [u] } = await db.query(
      `UPDATE staff_users SET
         name = coalesce($2, name), role = coalesce($3, role), active = coalesce($4, active),
         password_hash = coalesce($5, password_hash),
         token_version = token_version + CASE WHEN $4 = false OR $5 IS NOT NULL OR $3 IS NOT NULL THEN 1 ELSE 0 END
       WHERE id = $1 AND deleted_at IS NULL RETURNING id, email, name, role, active, is_owner, created_at`,
      [id, body.name ?? null, body.role ?? null, body.active ?? null, body.password ? await hashPassword(body.password) : null],
    );
    if (!u) throw notFound('staff_not_found');
    await audit(db, { ...actor(req), action: 'staff.updated', entity: 'staff', entityId: id, details: { ...body, password: body.password ? '***' : undefined } });
    return u;
  });
  res.json({ staff: u });
});

export default router;
