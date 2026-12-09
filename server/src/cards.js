import crypto from 'node:crypto';
import { config } from './config.js';

/** QR payload prefix, so the scanner can reject unrelated QR codes quickly. */
export const QR_PREFIX = 'CCLUB1:';

/** 144-bit random token: unguessable, so a QR code can't be forged. */
export const newToken = () => crypto.randomBytes(18).toString('base64url');

/** 8-digit printed card number like 4821-7730 (for manual entry if a QR is damaged). */
export function newCardNumber() {
  const n = crypto.randomInt(10_000_000, 100_000_000).toString();
  return `${n.slice(0, 4)}-${n.slice(4)}`;
}

export const qrValue = (token) => QR_PREFIX + token;

/** Accept "CCLUB1:<token>", a bare token, or a typed card number. */
export function parseScan(input) {
  const s = String(input || '').trim();
  if (s.startsWith(QR_PREFIX)) return s.slice(QR_PREFIX.length);
  if (/^\d{4}-?\d{4}$/.test(s)) return s.includes('-') ? s : `${s.slice(0, 4)}-${s.slice(4)}`;
  return s;
}

/** Issue a new active card of `kind`, revoking any existing active one. Retries on rare collisions. */
export async function issueCard(db, memberId, kind, { staffId = null, reason = 'replaced' } = {}) {
  await db.query(
    `UPDATE cards SET status = 'revoked', revoked_at = now(), revoked_by = $3, revoke_reason = $4
      WHERE member_id = $1 AND kind = $2 AND status = 'active'`,
    [memberId, kind, staffId, reason],
  );
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db.query('SAVEPOINT issue_card');
      const { rows } = await db.query(
        `INSERT INTO cards (member_id, kind, token, card_number) VALUES ($1, $2, $3, $4) RETURNING *`,
        [memberId, kind, newToken(), newCardNumber()],
      );
      await db.query('RELEASE SAVEPOINT issue_card');
      return rows[0];
    } catch (err) {
      await db.query('ROLLBACK TO SAVEPOINT issue_card');
      if (err.code !== '23505' || attempt === 4) throw err;
    }
  }
}

export function publicCard(c) {
  return c && {
    id: c.id,
    kind: c.kind,
    cardNumber: c.card_number,
    qr: qrValue(c.token),
    status: c.status,
    printedAt: c.printed_at,
    revokedAt: c.revoked_at,
    revokeReason: c.revoke_reason,
    createdAt: c.created_at,
  };
}

export const tz = () => config.timezone;
