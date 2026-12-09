// Restores a JSON backup (from scripts/backup.js or the admin "Download backup" button) into an
// EMPTY database that already has the migrations applied (run scripts/migrate.js first).
//   DATABASE_URL=... node scripts/restore.js path/to/backup.json
// Refuses to run if the database already contains members or payments.
import fs from 'node:fs/promises';
import pg from 'pg';
import { BACKUP_TABLES } from '../src/backup.js';

const file = process.argv[2];
if (!file) { console.error('Usage: node scripts/restore.js <backup.json>'); process.exit(1); }
const backup = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, ''));
if (backup.app !== 'yard-burger-coffee-club' || backup.format !== 1) throw new Error('Not a Coffee Club backup file');

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});
await client.connect();
try {
  const { rows: [c] } = await client.query('SELECT (SELECT count(*) FROM members) + (SELECT count(*) FROM payments) AS n');
  if (Number(c.n) > 0) throw new Error('This database is not empty — restore only into a fresh database.');
  await client.query('BEGIN');
  await client.query('DELETE FROM staff_users'); // the auto-created first admin, if any
  for (const t of BACKUP_TABLES) {
    for (const row of backup.tables[t] || []) {
      const cols = Object.keys(row);
      const vals = cols.map((k) => (row[k] !== null && typeof row[k] === 'object' && !(row[k] instanceof Date) ? JSON.stringify(row[k]) : row[k]));
      await client.query(
        `INSERT INTO ${t} (${cols.map((k) => `"${k}"`).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
        vals,
      );
    }
    console.log(`${t}: ${(backup.tables[t] || []).length} rows`);
  }
  await client.query(`SELECT setval(pg_get_serial_sequence('audit_log', 'id'), coalesce((SELECT max(id) FROM audit_log), 1))`);
  await client.query('COMMIT');
  console.log(`Restored backup from ${backup.createdAt}.`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await client.end();
}
