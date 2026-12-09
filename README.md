# Coffee Club — restaurant membership system

A working MVP of a paid coffee membership:

- **$20 one-time payment → 6-month membership**, active immediately.
- **One free coffee per calendar day** while the membership is active.
- Every member has **two QR codes that point at the same account**: one in the mobile app and one on a printed card. Redeeming with one blocks the other for the rest of the day.
- Staff scan either code, see the status and expiry date, and confirm the free coffee.
- Admin tools: register members, record payments, activate, print cards, replace lost cards, view history, cancel and manage memberships, manage staff.

```
coffee-club/
├── server/   Node.js API (Express + PostgreSQL) — all business rules enforced here and in the DB
├── web/      Responsive staff + admin dashboard (React/Vite) — scanner, members, cards, history
├── mobile/   iOS + Android app (Expo / React Native) — member QR, purchase, history; staff scan mode
└── docker-compose.yml
```

---

## How the rules are enforced

| Rule | Where | How |
|---|---|---|
| One free coffee per member per day, across both QR codes | Postgres | `scan_card()` locks the **member** row (`SELECT … FOR UPDATE`) and then checks today's redemption. A partial unique index `(member_id, redeemed_on) WHERE voided_at IS NULL` is a second safety net. |
| "Calendar day" | Postgres | `redeemed_on = (now() AT TIME ZONE RESTAURANT_TIMEZONE)::date`. The server's clock decides, never the phone's. |
| Expires exactly 6 calendar months after activation | Postgres `add_six_months()` | Same wall-clock time six months later in the restaurant's time zone (DST-safe). Month ends clamp: Aug 31 → Feb 28/29. Valid while `now() < expires_at`. |
| Renewals | `activate_membership()` | A renewal paid while still active starts when the current term ends, so no time is lost. |
| Network retries never double-redeem | API + DB | Each scan gets an idempotency key; retrying the same Confirm returns the original result. |
| Lost card / lost phone | Cards table | Replacing a card revokes the old token right away; the scanner reports "card deactivated". |
| Many staff scanning at once | Postgres + SSE | Row locks serialize scans per member. Every redemption fires `pg_notify`. Every API instance `LISTEN`s and pushes to dashboards over Server-Sent Events, so the live feeds stay in sync across devices and across scaled-out API instances. |

These are tested against real Postgres in `server/db/tests/`, including a test that fires **20 simultaneous redemptions** from separate connections, half with the app QR and half with the physical card. Exactly one succeeds.

**QR contents:** `CCLUB1:<144-bit random token>`. The token is an opaque identifier with no personal data, and it can't be guessed. Each card also has an 8-digit card number (e.g. `4821-7730`) for typing in by hand if a QR code is damaged.

---

## 1. Run it locally

**You need:** Node 20+, PostgreSQL 14+ (or Docker), and for the mobile app the Expo Go app on a phone.

### API

```bash
cd server
cp .env.example .env              # set DATABASE_URL, JWT_SECRET, RESTAURANT_TIMEZONE
createdb coffeeclub               # or use docker: docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=coffee -e POSTGRES_USER=coffee -e POSTGRES_DB=coffeeclub postgres:16
npm install
npm run migrate
npm run create-admin -- --email owner@yourcafe.com --name "Owner" --password "choose-a-strong-one"
npm run dev                       # http://localhost:4000
npm run test:db                   # optional: rule + concurrency tests (use a scratch DB)
```

### Web dashboard (staff + admin)

```bash
cd web
npm install
npm run dev                       # http://localhost:5173 (proxies /api to :4000)
```

Sign in with the admin account. The **Scan** tab uses the device camera. Browsers only allow the camera on `https://` or `localhost`, so to test on a tablet over Wi-Fi you need HTTPS. A tunnel works for this (`npx localtunnel`, ngrok or Cloudflare Tunnel).

### Mobile app

```bash
cd mobile
cp .env.example .env              # EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:4000
npm install
npx expo install --fix            # aligns native package versions with your installed Expo SDK
npx expo start                    # scan the QR with Expo Go (Android) or the Camera app (iOS)
```

### Everything with Docker

```bash
cp .env.example .env              # set POSTGRES_PASSWORD and JWT_SECRET
docker compose up -d --build
docker compose exec api node scripts/create-admin.js --email owner@yourcafe.com --name Owner --password "strong-password"
# dashboard: http://localhost:8080   API: http://localhost:4000
```

---

## 2. Day-to-day use

**Walk-in sign-up (counter):** Members → **New member** → name, email (optional), phone → tick *Payment received* → **Register & activate**. Then:
- **Print membership card** prints a credit-card-size (CR80) card with the QR code. It works on a PVC card printer, or on paper/cardstock to laminate.
- Give the member the **activation code** (e.g. `K7QM-3XPA`). In the app they tap *"I registered at the counter"* and enter their email and the code. Their app QR is then linked to the same account as the card.

**App sign-up:** the member creates an account in the app, pays in the app (if Stripe is enabled) or at the counter (staff find them under Members → **Record payment**). Staff can issue a physical card from the member page at any time.

**Free coffee:** Scan tab → scan the QR → the screen shows the name, the expiry date and "free coffee available" → tap **Confirm free coffee**. A second scan that day with either code shows *"Already redeemed at 9:14 AM by Ana"*.

**Lost card:** member page → **Replace** next to the physical card → print the new one. The old card stops working immediately. **Lost phone:** **Replace** the App QR. The member sees the new code when they next sign in.

**Permissions:** *Staff* can scan, register members, take payments, print and replace cards, and view history. *Admins* can also cancel or refund memberships, change expiry dates, void mistaken redemptions and manage staff accounts. Every change is written to `audit_log`.

---

## 3. Deploy to production

Any host that runs Node and managed Postgres works (Render, Railway, Fly.io, AWS, GCP, Azure). Suggested setup:

1. **Database:** managed PostgreSQL 14+ with automated daily backups and point-in-time recovery. Set `DATABASE_SSL=true` if it requires TLS.
2. **API** (`server/`): deploy as a Docker service or a Node service with the start command `node scripts/migrate.js && node src/index.js`.
   - Environment: `DATABASE_URL`, `JWT_SECRET` (48+ random bytes), `RESTAURANT_TIMEZONE`, `CORS_ORIGINS=https://staff.yourcafe.com`, `PUBLIC_WEB_URL=https://staff.yourcafe.com`, `NODE_ENV=production`.
   - Health check: `GET /healthz`.
   - It scales horizontally: run 2+ instances behind the load balancer. Migrations take an advisory lock, and real-time events fan out through Postgres, so no Redis or sticky sessions are needed. Set the load balancer idle timeout to at least 60 s for the event stream.
   - Each instance holds up to `DB_POOL_MAX` (default 10) DB connections, plus 1 for events. Size your database plan to match.
3. **Web dashboard** (`web/`): `npm run build` and serve `dist/` from any static host or CDN, with `VITE_API_URL=https://api.yourcafe.com` set at build time. Or use the included Dockerfile/nginx, which serves the app and proxies `/api` on the same domain. **It must be served over HTTPS** or the camera scanner won't start.
4. **First admin:** run `node scripts/create-admin.js …` once in the API environment (as a one-off job or shell).
5. **DNS:** for example `api.yourcafe.com` → API and `staff.yourcafe.com` → dashboard.

### Optional: online purchase in the app (Stripe)

1. Create a Stripe account → Developers → API keys → set `STRIPE_SECRET_KEY`.
2. Add a webhook endpoint `https://api.yourcafe.com/api/stripe/webhook` for the event `checkout.session.completed` → set `STRIPE_WEBHOOK_SECRET`.
3. Restart the API. The app then shows **Buy membership**. Payment opens Stripe Checkout in the browser. The webhook records the payment and activates the membership, and the app updates within ~5 seconds.

Without Stripe keys the app tells members to pay at the counter, and everything else works.

> **App Store note:** Apple's rules generally let apps sell goods and services used *outside the app* (like a membership redeemed for coffee in a restaurant) with an outside payment provider such as Stripe instead of In-App Purchase. Confirm against the current App Store Review Guidelines (section 3.1) before you submit. Google Play has a similar exemption for physical goods and services.

---

## 4. Publish the mobile app

See **[docs/STORE_RELEASE.md](docs/STORE_RELEASE.md)** for the full checklist. In short:

```bash
npm install -g eas-cli && eas login
cd mobile && eas init                       # writes your EAS projectId into app.json
# edit app.json: bundleIdentifier / package (e.g. com.yourcafe.coffeeclub), name, privacyPolicyUrl
# edit eas.json: EXPO_PUBLIC_API_URL for production, Apple ID, ascAppId
eas build --platform all --profile production
eas submit --platform ios --profile production
eas submit --platform android --profile production
```

---

## 5. Security summary

- Passwords hashed with bcrypt (cost 12). Login and activation endpoints are rate-limited.
- JWT sessions (HS256): 12 h for staff, 90 days for members. Each token carries a `token_version`. Disabling a staff member, changing their role or password, or deleting a member account revokes their existing sessions immediately.
- The mobile app stores its session in the iOS Keychain / Android Keystore (`expo-secure-store`).
- All validation runs on the server (zod schemas). The SQL is parameterized throughout. Business rules live in database functions and constraints, so no client can get around them.
- Helmet security headers, a CORS allow-list for browsers, and a 100 KB JSON body limit.
- QR codes contain only a random token, and any card can be revoked.
- Account deletion is available inside the app (required by both stores). It erases personal data, keeps anonymous accounting records and revokes the QR codes.
- In production, put the API behind HTTPS only and keep `JWT_SECRET` in your host's secret manager.

## 6. API reference (short)

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/auth/staff/login` | public | Staff sign-in |
| `POST /api/auth/member/register` · `/login` · `/claim` | public | Member sign-up / sign-in / link counter registration with activation code |
| `GET /api/me` · `PATCH /api/me` · `DELETE /api/me` | member | Home data (QR, status, today) · profile · delete account |
| `GET /api/me/redemptions` · `POST /api/me/checkout` · `POST /api/me/password` | member | History · Stripe purchase · change password |
| `POST /api/scan/lookup` · `POST /api/scan/redeem` | staff | Verify QR · confirm free coffee (idempotent) |
| `GET /api/scan/today` · `GET /api/events` | staff | Today's feed · real-time stream (SSE) |
| `GET/POST /api/admin/members`, `GET/PATCH /api/admin/members/:id` | staff | Search, register, view, edit |
| `POST /api/admin/members/:id/payments` | staff | Record payment + activate / renew |
| `POST /api/admin/members/:id/cards` · `POST /api/admin/cards/:id/revoke` | staff | Replace / deactivate a QR |
| `POST /api/admin/memberships/:id/cancel` · `PATCH /api/admin/memberships/:id` | admin | Cancel (optional refund flag) · change expiry |
| `GET /api/admin/redemptions` · `POST /api/admin/redemptions/:id/void` | staff · admin | History · void a mistaken redemption |
| `GET/POST/PATCH /api/admin/staff` · `GET /api/admin/audit` | admin | Staff accounts · audit trail |

## 7. Known limits and next steps

- Password reset by email isn't included. Staff can generate a fresh activation code from the member page instead, and the member uses *"I registered at the counter"* to set a new password. Add an email provider (Postmark, SES) for self-service resets.
- Stripe refunds are only *marked* in the system. Issue the actual refund from the Stripe dashboard.
- One location. For several branches, add a `locations` table and a location on each staff account and redemption. The once-per-day rule would stay global.
