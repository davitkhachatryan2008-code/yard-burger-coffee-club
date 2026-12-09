// Creates (or resets) an admin account.
// Usage: npm run create-admin -- --email owner@cafe.com --name "Owner" --password "a-strong-password"
import { parseArgs } from 'node:util';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, password: { type: 'string' } },
});
if (!values.email || !values.password || values.password.length < 8) {
  console.error('Usage: npm run create-admin -- --email you@example.com --name "Your Name" --password "min-8-chars"');
  process.exit(1);
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});
await client.connect();
const hash = await bcrypt.hash(values.password, 12);
const { rows } = await client.query(
  `INSERT INTO staff_users (email, name, role, password_hash) VALUES (lower($1), $2, 'admin', $3)
   ON CONFLICT ((lower(email))) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin', active = true,
     token_version = staff_users.token_version + 1
   RETURNING id, email`,
  [values.email, values.name || 'Admin', hash],
);
console.log(`Admin ready: ${rows[0].email}`);
await client.end();
