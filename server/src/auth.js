import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { one } from './db.js';
import { HttpError } from './http.js';

const ISSUER = 'coffee-club';

export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const checkPassword = (pw, hash) => (hash ? bcrypt.compare(pw, hash) : Promise.resolve(false));

/** typ: 'staff' | 'member'. `ver` lets us revoke every session by bumping token_version. */
export function signToken({ id, typ, role, ver, expiresIn }) {
  return jwt.sign({ typ, role, ver }, config.jwtSecret, {
    subject: id,
    issuer: ISSUER,
    expiresIn: expiresIn || (typ === 'staff' ? '12h' : '90d'),
    algorithm: 'HS256',
  });
}

function readToken(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) throw new HttpError(401, 'unauthenticated');
  try {
    return jwt.verify(h.slice(7), config.jwtSecret, { issuer: ISSUER, algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
}

/** Require a logged-in, active staff user. roles: e.g. ['admin'] (default: any staff role). */
export function requireStaff(roles = ['admin', 'staff']) {
  return async (req, _res, next) => {
    const t = readToken(req);
    if (t.typ !== 'staff') throw new HttpError(403, 'forbidden');
    const user = await one(
      'SELECT id, email, name, role, active, token_version FROM staff_users WHERE id = $1',
      [t.sub],
    );
    if (!user || !user.active || user.token_version !== t.ver) throw new HttpError(401, 'session_revoked');
    if (!roles.includes(user.role)) throw new HttpError(403, 'forbidden');
    req.staff = user;
    next();
  };
}

export async function requireMember(req, _res, next) {
  const t = readToken(req);
  if (t.typ !== 'member') throw new HttpError(403, 'forbidden');
  const m = await one(
    'SELECT id, name, email, phone, token_version, deleted_at, deactivated_at FROM members WHERE id = $1',
    [t.sub],
  );
  if (!m || m.deleted_at || m.deactivated_at || m.token_version !== t.ver) throw new HttpError(401, 'session_revoked');
  req.member = m;
  next();
}
