import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config.js';
import { pool, one, tx } from './db.js';
import { hashPassword } from './auth.js';
import { errorHandler, HttpError } from './http.js';
import { startEventListener } from './events.js';
import { stripeWebhook } from './stripe.js';
import authRoutes from './routes/auth.js';
import memberRoutes from './routes/member.js';
import scanRoutes, { eventsRouter } from './routes/scan.js';
import adminRoutes from './routes/admin.js';

const app = express();
app.set('trust proxy', 1); // behind a load balancer / reverse proxy
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // wasm-unsafe-eval: lets the QR reader engine (WebAssembly, served from this site) run
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      mediaSrc: ["'self'", 'blob:'],
      workerSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'"],
      // blob: lets the browser's PDF viewer show the printable card PDF the page itself creates
      objectSrc: ["'self'", 'blob:'],
      frameAncestors: ["'none'"],
    },
  },
}));
// Mobile apps send no Origin header; browsers must be on the allow-list.
app.use(cors({ origin: config.corsOrigins, maxAge: 600 }));

// Stripe needs the raw body, so this route is mounted before the JSON parser.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.use(express.json({ limit: '100kb' }));

app.get('/healthz', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
});
app.get('/api/config', (_req, res) => {
  res.json({ clubName: config.clubName, priceCents: config.priceCents, currency: config.currency, timezone: config.timezone });
});

app.use('/api/auth', authRoutes);
app.use('/api/me', memberRoutes);
app.use('/api/scan', scanRoutes);
app.use('/api/events', eventsRouter);
app.use('/api/admin', adminRoutes);

// Single-service deploys: serve the built web dashboard + customer site from the same origin.
const publicDir = process.env.PUBLIC_DIR || path.join(import.meta.dirname, '..', 'public');
if (fs.existsSync(path.join(publicDir, 'index.html'))) {
  // Two home-screen apps from one site: phones read the app manifest from the page's HTML
  // before any script runs, so the customer pages (/member…) and the staff pages each get
  // their own HTML pointing at their own manifest, name and icon.
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  const staffHtml = html
    .replace('href="/manifest.webmanifest"', 'href="/manifest-staff.webmanifest"')
    .replace('href="/apple-touch-icon.png"', 'href="/apple-touch-icon-staff.png"')
    .replace('href="/icon-192.png"', 'href="/icon-staff-192.png"')
    .replace(/(name="apple-mobile-web-app-title" content=")[^"]*"/, '$1YB Staff"')
    .replace(/<title>[^<]*<\/title>/, '<title>YB Staff</title>');
  const isMemberPage = (p) => p === '/member' || p.startsWith('/member/') || p === '/purchase-complete';

  app.use(express.static(publicDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.set('Cache-Control', 'no-cache').type('html').send(isMemberPage(req.path) ? html : staffHtml);
  });
  console.log(`Serving web app from ${publicDir}`);
}

app.use((_req, _res, next) => next(new HttpError(404, 'not_found')));
app.use(errorHandler);

// First run on a fresh host: create the admin from ADMIN_EMAIL / ADMIN_PASSWORD if no staff exist yet.
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  const { count } = await one('SELECT count(*)::int AS count FROM staff_users');
  if (count === 0) {
    if (process.env.ADMIN_PASSWORD.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters');
    await pool.query(
      `INSERT INTO staff_users (email, name, role, password_hash) VALUES (lower($1), $2, 'admin', $3)`,
      [process.env.ADMIN_EMAIL, process.env.ADMIN_NAME || 'Admin', await hashPassword(process.env.ADMIN_PASSWORD)],
    );
    console.log(`Created first admin ${process.env.ADMIN_EMAIL}`);
  }
}

// The owner account (protected head admin) is whoever OWNER_EMAIL, or else ADMIN_EMAIL, names.
// Only someone who controls the server settings can change it.
const ownerEmail = process.env.OWNER_EMAIL || process.env.ADMIN_EMAIL;
if (ownerEmail) {
  await tx(async (db) => {
    const { rows: [owner] } = await db.query(
      'SELECT id FROM staff_users WHERE lower(email) = lower($1) AND deleted_at IS NULL', [ownerEmail]);
    if (!owner) return console.warn(`Owner account ${ownerEmail} not found`);
    await db.query('UPDATE staff_users SET is_owner = false WHERE is_owner AND id <> $1', [owner.id]);
    await db.query(`UPDATE staff_users SET is_owner = true, role = 'admin', active = true WHERE id = $1`, [owner.id]);
  });
}

await startEventListener();
const server = app.listen(config.port, () => {
  console.log(`Coffee Club API listening on :${config.port} (tz ${config.timezone})`);
});

function shutdown() {
  console.log('Shutting down…');
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
