function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');

const timezone = process.env.RESTAURANT_TIMEZONE || 'America/Los_Angeles';
try {
  new Intl.DateTimeFormat('en-US', { timeZone: timezone });
} catch {
  throw new Error(`RESTAURANT_TIMEZONE "${timezone}" is not a valid IANA time zone`);
}

export const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret,
  timezone,
  priceCents: Number(process.env.MEMBERSHIP_PRICE_CENTS || 2000),
  currency: process.env.CURRENCY || 'usd',
  clubName: process.env.CLUB_NAME || 'Coffee Club',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  publicWebUrl: process.env.PUBLIC_WEB_URL || 'http://localhost:5173',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  isProduction: process.env.NODE_ENV === 'production',
};
