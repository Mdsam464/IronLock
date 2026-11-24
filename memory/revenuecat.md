# ✅ DONE (2026-11-24) — monthly/annual prices + trials updated
Reconnected OK. Ran /setup (idempotent) + POST /products:
- $rc_monthly -> prodf6182cf844  ->  **$3.99 / P1M, trial P1W (7 days)**  → tier "monthly" (Premium)
- $rc_annual  -> prod0966867eca  ->  **$39.99 / P1Y, trial P1W (7 days)** → tier "annual" (Premium)
Both attached to `pro` entitlement. Frontend reads prices/trial dynamically (no code change).
IMPORTANT finding: proxy /products API does NOT accept a custom store product identifier
(adding store_identifier/product_id fields → 400 bad_request). It auto-generates store ids.
=> USER must open RevenueCat dashboard → Apple app → products, and set the STORE IDENTIFIER of
the monthly product to `pro.monthly.discipline` and the annual product to `pro.annual.discipline`
so they match the App Store Connect subscriptions the user already created. (Could not read the
generated ids via proxy — GET /products returns empty; verify in dashboard.)
Web preview shows backend-fallback prices because rcPrices() runs only on
real iOS (Platform.OS==='ios'); real iOS build shows the live RevenueCat/App Store price.
Backend fallback prices ALIGNED 2026-11-24: PRICING monthly usd 399/inr 34900 ($3.99/₹349),
annual usd 3999/inr 349900 ($39.99/₹3,499), annual trial_days 7. Pricing endpoint trial_copy
+ badge now say "7 days free". Paywall (app/paywall.tsx) shows a "7-day free trial, then
$3.99/mo or $39.99/yr" callout; Restore Purchases button already present. test_paywall_pricing.py updated.

# RevenueCat — integrated (iOS only) (2026-11-03)
Memory for interacting with the user's RevenueCat account via the integration proxy later.
Scope decision: RevenueCat powers **iOS** in-app subscriptions only. **Android keeps its
existing Google Play Billing (expo-iap + /premium/google-play-verify) flow untouched.**

## Identifiers (from /setup — verbatim)
- rc_project_id: projcc28e00b
- apple_app_id: app80c75870fc
- play_app_id: app0e50c79158
- entitlement_lookup_key: pro  (single entitlement; TIER is derived from the product/package)
- offering_lookup_key: default
- bundle_id (iOS): com.ironlockus.app  |  package_name (Android): com.ironlock.app  (iOS bundle changed 2026-11-03; RevenueCat Apple app + App Store Connect must use com.ironlockus.app)
- Packages (package -> product_id, price, trial):
  - $rc_monthly        -> prodf6182cf844   ($3.99 / P1M, trial P1W)   → tier "monthly" (Premium)
  - $rc_annual         -> prod0966867eca   ($39.99 / P1Y, trial P1W)   → tier "annual" (Premium)
  - trader_pro_monthly -> prod71938ed5d8   ($19.99 / P1M, ₹999, no trial)   → tier "trader_pro_monthly"
  - trader_pro_annual  -> prod14d9b80611   ($199.99 / P1Y, ₹9999, no trial)  → tier "trader_pro"
- All products are attached to the single `pro` entitlement. App distinguishes Premium vs
  Trader Pro by mapping the active entitlement's store productIdentifier → package → tier
  (see frontend/src/lib/revenuecat.ts PACKAGE_TIER).
- Dashboard: https://app.revenuecat.com/projects/projcc28e00b

## SDK keys → frontend/.env (REAL values already written)
EXPO_PUBLIC_REVENUECAT_TEST_API_KEY / EXPO_PUBLIC_REVENUECAT_IOS_API_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY

## App wiring
- frontend/src/lib/revenuecat.ts — lazy-loaded SDK wrapper (iOS + web/dev Test Store).
  rcEnabled = iOS || (web && __DEV__). Requires Google sign-in (getSession().user.id →
  Purchases.logIn) before any purchase; throws SignInRequiredError otherwise.
- usePremiumOnboarding.ts — completeApplePurchase()/activate() use RevenueCat on iOS; the
  7-day Premium trial on iOS is Apple's introductory offer on the Premium package.
- Paywall restore uses rcRestore() on iOS.
- Backend POST /api/premium/apple-entitlement records the client-confirmed subscription
  server-side (premium_users) so the Trader Pro broker kill-switch stays server-enforced.
  (Requires auth; iOS purchases are gated behind sign-in.) Tier stored via PRICING[tier].grants.
- Sign-out calls rcLogout().

## Status check
curl -sS -H "$AUTH" "$INTEGRATION_PROXY_URL/internal/revenuecat/projects/2e9278ea-6005-4fc4-8a8c-10839cf5ba48/status"
(If project_state < project_created, re-fetch the RevenueCat playbook via integration_expert.)

## Updates (integration proxy APIs ONLY — NEVER call the RevenueCat REST API)
AUTH='Authorization: Bearer <emergent key>'  (never store the real key on disk)
- Change price/duration/trial OR add a package (upsert):
  POST $INTEGRATION_PROXY_URL/internal/revenuecat/projects/2e9278ea-6005-4fc4-8a8c-10839cf5ba48/products
  body: {"products":[{"package":"$rc_monthly","price":1.99,"currency":"USD","period":"P1M","trial":"P1W","prices":[{"amount_micros":1990000,"currency":"USD"}]}]}
- Remove a package:
  DELETE $INTEGRATION_PROXY_URL/internal/revenuecat/projects/2e9278ea-6005-4fc4-8a8c-10839cf5ba48/products/%24rc_monthly
- Recover identifiers / repopulate .env: re-run the idempotent /setup call.

## Taking iOS purchases LIVE — store-side steps (USER does these; Emergent cannot)
Needed ONLY for REAL App Store purchases (Test Store needs none). In the RevenueCat dashboard,
upload an App Store Connect API key (.p8) + configure the IAP key; create matching
auto-renewable subscriptions in App Store Connect using the SAME product IDs shown in the
dashboard; then TestFlight test and submit. All steps are in the payments panel FAQ.
