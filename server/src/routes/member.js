import { Router } from 'express';
import { z } from 'zod';
import { query, one, tx, audit } from '../db.js';
import { requireMember, checkPassword, hashPassword } from '../auth.js';
import { parse, HttpError, password } from '../http.js';
import { publicCard, issueCard } from '../cards.js';
import { memberStatus, memberSince } from '../memberships.js';
import { config } from '../config.js';
import { stripe } from '../stripe.js';

const router = Router();
router.use(requireMember);

/** Everything the app's home screen needs, in one call (the app polls this). */
router.get('/', async (req, res) => {
  const m = req.member;
  let card = await one(`SELECT * FROM cards WHERE member_id = $1 AND kind = 'app' AND status = 'active'`, [m.id]);
  if (!card) card = await tx((db) => issueCard(db, m.id, 'app'));
  const status = await memberStatus({ query }, m.id);
  res.json({
    member: { id: m.id, name: m.name, email: m.email, phone: m.phone },
    card: publicCard(card),
    ...status,
    memberSince: await memberSince({ query }, m.id),
    price: { amountCents: config.priceCents, currency: config.currency },
    onlinePurchase: Boolean(stripe),
    clubName: config.clubName,
    timezone: config.timezone,
  });
});

router.get('/redemptions', async (req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.redeemed_at, r.redeemed_on, c.kind AS card_kind
       FROM redemptions r JOIN cards c ON c.id = r.card_id
      WHERE r.member_id = $1 AND r.voided_at IS NULL
      ORDER BY r.redeemed_at DESC LIMIT 100`,
    [req.member.id],
  );
  res.json({ redemptions: rows.map((r) => ({ id: r.id, at: r.redeemed_at, day: r.redeemed_on, cardKind: r.card_kind })) });
});

router.patch('/', async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(30).nullable().optional(),
  }), req.body);
  const m = await one(
    `UPDATE members SET name = coalesce($2, name), phone = CASE WHEN $3::boolean THEN $4 ELSE phone END
      WHERE id = $1 RETURNING id, name, email, phone`,
    [req.member.id, body.name ?? null, 'phone' in body, body.phone ?? null],
  );
  res.json({ member: m });
});

router.post('/password', async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string(), newPassword: password }), req.body);
  const m = await one('SELECT password_hash FROM members WHERE id = $1', [req.member.id]);
  if (!(await checkPassword(body.currentPassword, m.password_hash))) throw new HttpError(401, 'invalid_credentials', 'Your current password is not correct.');
  await query('UPDATE members SET password_hash = $2 WHERE id = $1', [req.member.id, await hashPassword(body.newPassword)]);
  res.json({ ok: true });
});

/** Start an online purchase (Stripe Checkout). Activation happens in the webhook. */
router.post('/checkout', async (req, res) => {
  if (!stripe) throw new HttpError(503, 'online_purchase_disabled', 'Please purchase at the counter');
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: req.member.email || undefined,
    client_reference_id: req.member.id,
    metadata: { member_id: req.member.id },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: config.currency,
        unit_amount: config.priceCents,
        product_data: { name: `${config.clubName} — 6-month membership`, description: 'One free coffee per day for six months' },
      },
    }],
    success_url: `${config.publicWebUrl}/purchase-complete?status=success`,
    cancel_url: `${config.publicWebUrl}/purchase-complete?status=cancelled`,
  });
  res.json({ url: session.url });
});

/**
 * Customers can no longer delete their own account from the app (it was too easy to tap by
 * mistake and lost the membership). Closing an account is done by asking the staff.
 */
router.delete('/', (req, res) => {
  res.status(403).json({ error: 'ask_staff', message: 'To close your account, please ask our staff at the counter.' });
});

export default router;
