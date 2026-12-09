import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, query, tx, audit } from '../db.js';
import { parse, HttpError, email, password } from '../http.js';
import { signToken, hashPassword, checkPassword } from '../auth.js';
import { issueCard } from '../cards.js';

const router = Router();

// Many customers share the restaurant's Wi-Fi (one internet address), so the per-address limit is
// generous. Sign-in codes are 8 random characters (~1 trillion options), so this still stops guessing.
const tooMany = { error: 'too_many_attempts', message: 'Too many attempts. Please wait a few minutes and try again.' };
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, message: tooMany });
router.use(authLimiter);

// Password guessing is limited per account (email), wherever the attempts come from.
const perAccount = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: tooMany,
  keyGenerator: (req) => `acct:${String(req.body?.email || '').trim().toLowerCase()}`,
});

const invalid = () => new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');

// ------------------------------------------------------------------ staff
router.post('/staff/login', perAccount, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1) }), req.body);
  const user = await one('SELECT * FROM staff_users WHERE lower(email) = $1 AND deleted_at IS NULL', [body.email]);
  const ok = await checkPassword(body.password, user?.password_hash);
  if (!user || !ok || !user.active) throw invalid();
  res.json({
    token: signToken({ id: user.id, typ: 'staff', role: user.role, ver: user.token_version }),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
});

/**
 * Staff "Connect phone": exchange the code from the QR for a staff session on the phone.
 * Phone sessions last 30 days; disabling the staff user or resetting the password ends them.
 */
router.post('/staff/link', async (req, res) => {
  const body = parse(z.object({ code: z.string().trim().min(6).max(20) }), req.body);
  const raw = body.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const user = await one(
    `SELECT * FROM staff_users WHERE login_link_hash = $1 AND login_link_expires_at > now() AND active AND deleted_at IS NULL`,
    [hash],
  );
  if (!user) throw new HttpError(401, 'invalid_link', 'This code has expired or is not valid. Make a new one on the computer.');
  await audit({ query }, { actorType: 'staff', actorId: user.id, action: 'staff.phone_linked', entity: 'staff', entityId: user.id });
  res.json({
    token: signToken({ id: user.id, typ: 'staff', role: user.role, ver: user.token_version, expiresIn: '30d' }),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
});

// ------------------------------------------------------------------ members
const memberAuthResponse = (m) => ({
  token: signToken({ id: m.id, typ: 'member', ver: m.token_version }),
  member: { id: m.id, name: m.name, email: m.email },
});

/** Self sign-up in the mobile app. */
router.post('/member/register', async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1).max(100),
    email,
    password,
    phone: z.string().trim().max(30).optional(),
  }), req.body);

  const existing = await one('SELECT id, password_hash FROM members WHERE lower(email) = $1 AND deleted_at IS NULL', [body.email]);
  if (existing && !existing.password_hash) {
    throw new HttpError(409, 'claim_required',
      'You were registered at the restaurant. Use "I have an activation code" to set up the app.');
  }
  if (existing) throw new HttpError(409, 'email_taken', 'An account with this email already exists');

  const hash = await hashPassword(body.password);
  const member = await tx(async (db) => {
    const { rows: [m] } = await db.query(
      `INSERT INTO members (name, email, phone, password_hash) VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.name, body.email, body.phone || null, hash],
    );
    await issueCard(db, m.id, 'app');
    await audit(db, { actorType: 'member', actorId: m.id, action: 'member.registered', entity: 'member', entityId: m.id });
    return m;
  });
  res.status(201).json(memberAuthResponse(member));
});

router.post('/member/login', perAccount, async (req, res) => {
  const body = parse(z.object({ email, password: z.string().min(1) }), req.body);
  const m = await one('SELECT * FROM members WHERE lower(email) = $1 AND deleted_at IS NULL AND deactivated_at IS NULL', [body.email]);
  if (!m || !(await checkPassword(body.password, m.password_hash))) throw invalid();
  res.json(memberAuthResponse(m));
});

/** "Scan to sign in": exchange the Connect-phone code (from the staff's QR or typed in) for a session. */
router.post('/member/link', async (req, res) => {
  const body = parse(z.object({ code: z.string().trim().min(6).max(20) }), req.body);
  const raw = body.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const member = await tx(async (db) => {
    // Valid until it expires (30 min), so the iPhone home-screen app can sign in with it too.
    const { rows: [m] } = await db.query(
      `UPDATE members SET app_linked_at = now()
        WHERE login_link_hash = $1 AND login_link_expires_at > now() AND deleted_at IS NULL AND deactivated_at IS NULL
        RETURNING *`,
      [hash],
    );
    if (!m) return null;
    const hasApp = await db.query(`SELECT 1 FROM cards WHERE member_id = $1 AND kind = 'app' AND status = 'active'`, [m.id]);
    if (!hasApp.rowCount) await issueCard(db, m.id, 'app');
    await audit(db, { actorType: 'member', actorId: m.id, action: 'member.phone_linked', entity: 'member', entityId: m.id });
    return m;
  });
  if (!member) throw new HttpError(401, 'invalid_link', 'This code has expired or is not valid. Ask our staff to show a new one.');
  res.json(memberAuthResponse(member));
});

/** Members registered at the counter set their password with the one-time activation code. */
router.post('/member/claim', perAccount, async (req, res) => {
  const body = parse(z.object({
    email,
    code: z.string().trim().toUpperCase().min(6).max(12),
    password,
  }), req.body);
  const m = await one('SELECT * FROM members WHERE lower(email) = $1 AND deleted_at IS NULL', [body.email]);
  const codeHash = crypto.createHash('sha256').update(body.code.replace(/[^A-Z0-9]/g, '')).digest('hex');
  const valid = m && !m.deactivated_at && m.activation_code_hash && m.activation_code_expires_at > new Date()
    && crypto.timingSafeEqual(Buffer.from(codeHash), Buffer.from(m.activation_code_hash));
  if (!valid) throw new HttpError(401, 'invalid_code', 'That activation code is not valid or has expired');

  const hash = await hashPassword(body.password);
  const member = await tx(async (db) => {
    const { rows: [u] } = await db.query(
      `UPDATE members SET password_hash = $2, activation_code_hash = NULL, activation_code_expires_at = NULL,
              token_version = token_version + 1
        WHERE id = $1 RETURNING *`,
      [m.id, hash],
    );
    const hasApp = await db.query(`SELECT 1 FROM cards WHERE member_id = $1 AND kind = 'app' AND status = 'active'`, [m.id]);
    if (!hasApp.rowCount) await issueCard(db, m.id, 'app');
    await audit(db, { actorType: 'member', actorId: m.id, action: 'member.claimed', entity: 'member', entityId: m.id });
    return u;
  });
  res.json(memberAuthResponse(member));
});

export default router;
