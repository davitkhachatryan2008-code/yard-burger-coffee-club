# Publishing to the Apple App Store and Google Play

The app is built with Expo, and EAS Build produces the signed store binaries in the cloud, so you don't need a Mac to build for iOS. Store policies change often, so check the items below against each store's current documentation when you submit.

## 0. Accounts and one-time setup

- [ ] **Apple Developer Program** membership (paid yearly). An organization account needs a D-U-N-S number.
- [ ] **Google Play Console** developer account (one-time fee). New *personal* accounts currently have to run a closed test with a minimum number of testers for a set period before production access, so plan for that or register as an organization.
- [ ] `npm install -g eas-cli`, then `eas login`, then in `mobile/`: `eas init`.

## 1. Configure the app

`mobile/app.json`
- [ ] `name` is what appears under the icon.
- [ ] `ios.bundleIdentifier` and `android.package`: reverse-DNS you own, e.g. `com.yourcafe.coffeeclub`. **These can't be changed after the first release.**
- [ ] Replace `assets/icon.png` (1024×1024, no transparency), `assets/adaptive-icon.png` (Android foreground, transparent) and `assets/splash.png` with your branding.
- [ ] `extra.privacyPolicyUrl`: a public URL. Start from `docs/PRIVACY_POLICY_TEMPLATE.md`.
- [ ] `version` (shown to users). Build numbers auto-increment because `eas.json` uses `autoIncrement` with remote versioning.

`mobile/eas.json`
- [ ] `build.production.env.EXPO_PUBLIC_API_URL` must be your **HTTPS** API URL (iOS blocks plain HTTP).
- [ ] `submit.production.ios.appleId` / `ascAppId`, and the Google service-account JSON path.

## 2. Build

```bash
cd mobile
npx expo install --fix     # align native modules with the Expo SDK
npx expo-doctor            # should report no issues
eas build --platform ios --profile production
eas build --platform android --profile production   # produces an .aab
```

EAS creates and stores the signing credentials (iOS distribution certificate and provisioning profile, Android upload keystore). Download a backup of the Android keystore with `eas credentials`.

## 3. App Store Connect (iOS)

- [ ] Create the app with the same bundle ID.
- [ ] `eas submit --platform ios --profile production`, then test via **TestFlight**.
- [ ] **App Privacy** ("nutrition label"). This app collects: Name, Email, Phone (optional) for *App Functionality*, linked to identity, not used for tracking. Purchases are handled by Stripe in the browser. No analytics or ads SDKs are included.
- [ ] **Sign-in for App Review**: give the reviewer a **member** account that already has an **active membership** (create it in the dashboard and record a payment), plus a **staff** account so they can see the scanner. Explain in the notes: *"Members show their QR code at the restaurant for one free coffee per day. Staff accounts scan codes. Memberships are a service redeemed in person at our restaurant, so payment uses Stripe."*
- [ ] Account deletion: Account tab → **Delete account** (already implemented).
- [ ] Screenshots for the required iPhone sizes (6.9"/6.5"); add iPad screenshots too, since `supportsTablet` is on (or set it to false).
- [ ] Export compliance: `ITSAppUsesNonExemptEncryption: false` is already set (the app only uses standard HTTPS).

## 4. Google Play Console (Android)

- [ ] Create the app and complete **App content**: privacy policy URL, ads (No), **Data safety** (Name, Email, Phone: collected, required for app functionality, encrypted in transit, users can request deletion), target audience (18+ or general), content rating questionnaire.
- [ ] **App access**: give the same reviewer member and staff credentials.
- [ ] **Account deletion**: Play also requires a *web* link where users can request deletion. Use a simple page or email address in your privacy policy (e.g. "email privacy@yourcafe.com").
- [ ] Camera permission: the declaration explains it's for scanning QR codes (staff mode).
- [ ] `eas submit --platform android --profile production` uploads to the **internal** track (see `eas.json`). Promote internal → closed → production in the Console.
- [ ] Store listing: short and full description, 512×512 icon, 1024×500 feature graphic, phone screenshots.

## 5. Before going live

- [ ] Production API on HTTPS with backups enabled; `/healthz` monitored.
- [ ] `RESTAURANT_TIMEZONE` set correctly (it defines "today" and the six-month expiry).
- [ ] Test end to end on real devices: register → pay → scan the app QR → scan the physical card (should say *already redeemed*) → wait until after midnight local time → redeem again.
- [ ] Replace a card and confirm the old one is rejected.
- [ ] Staff devices (tablets/phones) signed in to the dashboard with the camera permission granted.

## 6. Updates

- JavaScript-only fixes can ship through new store builds, or set up `expo-updates` (EAS Update) for over-the-air updates.
- Bump `version` in `app.json` for each store release.
