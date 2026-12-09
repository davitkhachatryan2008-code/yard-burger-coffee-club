/**
 * Full data backup as one JSON document: every row of every table, in an order that can be
 * restored (parents before children). Used by the admin "Download backup" button and by
 * scripts/backup.js (the daily copy). Restore with scripts/restore.js.
 */
export const BACKUP_TABLES = [
  'staff_users', 'members', 'memberships', 'payments', 'cards', 'redemptions', 'audit_log',
];

export async function makeBackup(db) {
  // One consistent snapshot of all tables.
  const client = await db.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [{ now }] } = await client.query('SELECT now()');
    const { rows: migrations } = await client.query('SELECT name FROM schema_migrations ORDER BY name');
    const tables = {};
    for (const t of BACKUP_TABLES) {
      tables[t] = (await client.query(`SELECT * FROM ${t}`)).rows; // table names are fixed above
    }
    await client.query('COMMIT');
    return {
      app: 'yard-burger-coffee-club',
      format: 1,
      createdAt: now,
      migrations: migrations.map((m) => m.name),
      counts: Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.length])),
      tables,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
