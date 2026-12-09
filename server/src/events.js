import pg from 'pg';
import { config } from './config.js';

// Real-time sync across any number of API instances:
// Postgres NOTIFY (fired inside scan_card and by admin actions) -> every
// instance LISTENs -> pushes to its connected dashboards over Server-Sent Events.

const clients = new Set();
let listener;

export async function startEventListener() {
  const connect = async () => {
    listener = new pg.Client({
      connectionString: config.databaseUrl,
      ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    });
    listener.on('notification', (msg) => broadcast(msg.payload));
    listener.on('error', (err) => {
      console.error('event listener error, reconnecting:', err.message);
      listener.end().catch(() => {});
      retry();
    });
    // The database can also close the connection without an error (restart, idle timeout).
    listener.on('end', () => { console.error('event listener closed, reconnecting'); retry(); });
    await listener.connect();
    await listener.query('LISTEN coffee_events');
    broadcast(JSON.stringify({ type: 'resync' })); // clients refetch after a reconnect
  };
  let retrying = false;
  const retry = () => {
    if (retrying) return;
    retrying = true;
    setTimeout(() => {
      retrying = false;
      connect().catch((e) => { console.error('listener connect failed:', e.message); retry(); });
    }, 2000);
  };
  await connect();
}

function broadcast(payload) {
  for (const res of clients) res.write(`data: ${payload}\n\n`);
}

/** Publish an event from application code (goes through Postgres so all instances get it). */
export async function publish(db, event) {
  await db.query('SELECT pg_notify($1, $2)', ['coffee_events', JSON.stringify(event)]);
}

/** GET /api/events — SSE stream for staff dashboards. */
export function sseHandler(req, res) {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: 'hello' })}\n\n`);
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
}
