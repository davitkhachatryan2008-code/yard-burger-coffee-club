// Prints a full JSON backup of the database to stdout.
// Daily copy from the owner's computer:  railway ssh -- node scripts/backup.js > backup.json
import pg from 'pg';
import { makeBackup } from '../src/backup.js';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 1,
});
try {
  process.stdout.write(JSON.stringify(await makeBackup(pool)));
} finally {
  await pool.end();
}
