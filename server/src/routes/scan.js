import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, pool } from '../db.js';
import { requireStaff } from '../auth.js';
import { parse } from '../http.js';
import { parseScan } from '../cards.js';
import { config } from '../config.js';
import { sseHandler } from '../events.js';

const router = Router();
router.use(requireStaff());
router.use(rateLimit({ windowMs: 60 * 1000, limit: 120, keyGenerator: (req) => req.staff.id }));

const MESSAGES = {
  redeemed: 'Free coffee confirmed. Enjoy!',
  eligible: 'Valid membership — free coffee available today.',
  already_redeemed: "Today's free coffee has already been redeemed.",
  expired: 'This membership has expired.',
  cancelled: 'This membership was cancelled.',
  not_started: 'This membership has not started yet.',
  no_membership: 'No paid membership on this account.',
  card_revoked: 'This card has been deactivated (lost or replaced).',
  unknown_card: 'QR code not recognised.',
};

function present(r) {
  return {
    result: r.result,
    ok: r.result === 'redeemed' || r.result === 'eligible',
    message: MESSAGES[r.result],
    member: r.member_id ? { id: r.member_id, name: r.member_name } : null,
    card: r.card_id ? { id: r.card_id, kind: r.card_kind, cardNumber: r.card_number } : null,
    membership: r.membership_id ? { id: r.membership_id, startsAt: r.starts_at, expiresAt: r.expires_at } : null,
    redemption: r.redemption_id ? { id: r.redemption_id, at: r.redeemed_at, day: r.redeemed_on, staffName: r.redeemed_by_name } : null,
  };
}

const scanBody = z.object({ qr: z.string().trim().min(1).max(200) });

/** Step 1: verify a QR code — shows status, expiry, and whether today's coffee is still available. */
router.post('/lookup', async (req, res) => {
  const { qr } = parse(scanBody, req.body);
  const { rows: [r] } = await query('SELECT * FROM scan_card($1, $2, NULL, $3, false)', [parseScan(qr), req.staff.id, config.timezone]);
  res.json(present(r));
});

/**
 * Step 2: confirm the redemption. The database function locks the member row,
 * re-checks everything, and inserts at most one redemption per member per day.
 * Send the same idempotencyKey when retrying after a network error.
 */
router.post('/redeem', async (req, res) => {
  const body = parse(scanBody.extend({ idempotencyKey: z.string().min(8).max(100) }), req.body);
  const { rows: [r] } = await pool.query(
    'SELECT * FROM scan_card($1, $2, $3, $4, true)',
    [parseScan(body.qr), req.staff.id, `${req.staff.id}:${body.idempotencyKey}`, config.timezone],
  );
  res.status(r.result === 'redeemed' ? 200 : 409).json(present(r));
});

/** Today's redemptions (in the restaurant's time zone) for the live feed. */
router.get('/today', async (_req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.redeemed_at, m.id AS member_id, m.name AS member_name, c.kind AS card_kind, s.name AS staff_name
       FROM redemptions r
       JOIN members m ON m.id = r.member_id JOIN cards c ON c.id = r.card_id JOIN staff_users s ON s.id = r.staff_id
      WHERE r.redeemed_on = (now() AT TIME ZONE $1)::date AND r.voided_at IS NULL
      ORDER BY r.redeemed_at DESC`,
    [config.timezone],
  );
  res.json({
    timezone: config.timezone,
    redemptions: rows.map((r) => ({
      id: r.id, at: r.redeemed_at, memberId: r.member_id, memberName: r.member_name, cardKind: r.card_kind, staffName: r.staff_name,
    })),
  });
});

export const eventsRouter = Router();
eventsRouter.get('/', requireStaff(), sseHandler);

export default router;
