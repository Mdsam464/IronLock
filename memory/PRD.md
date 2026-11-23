# IronLock — Product Requirements Document

## Paywall page 6/10 — Trader Pro monthly + annual plans, live Play prices (2026-11-02)
- Reorganized Trader Pro into TWO plans, both granting the same `trader_pro` entitlement: **Annual** (`ironlock_traderpro`, base plan `ironlock-traderpro`, ₹9,999/yr fallback) and **Monthly** (`traderpro_monthly`, base plan `traderpro-monthly`, ₹999/mo fallback).
- Backend: `PRICING` now has `trader_pro` (annual, ₹9999) + `trader_pro_monthly` (₹999) with a `grants: "trader_pro"` field; `PRODUCT_ID_TO_TIER` honors `grants` so both products store/grant `trader_pro`. `/premium/pricing` emits both (`per year` / `per month`).
- Frontend iap.ts: added `PRODUCT_IDS.trader_pro_monthly="traderpro_monthly"` + included in `subsIds`/`fetchLivePrices`. Prices are live-synced from Google Play via `extractLivePrice` (subscriptionOfferDetails→formattedPrice); paywall + onboarding use `live?.display || fallback`, so changing the price in Play Console updates the app automatically (one base plan per product → auto-selected).
- Premium onboarding page 6/10 (`ChoosePlanPremium` in `PremiumPlans.tsx`): added a "Trader Pro · Smart Features" section with Annual + Monthly cards; `usePremiumOnboarding` builds the smart plans (live price) and adds a real `buy(tier)` action (purchaseTier → googlePlayVerify → premiumStatus → success page; no trial). Standalone `/paywall` also lists both (TIER_ORDER + TIER_TO_PRODUCT_ID). Verified via temporary harness route (removed): both cards render with prices.
- Testing note: real purchase/verify only works on a native Play build (license-test purchases for whitelisted testers). Play Console: create subscription `traderpro_monthly` (base plan `traderpro-monthly`) and ensure `ironlock_traderpro` base plan `ironlock-traderpro` is active.


- Added a "Beat emotional trading" card to `BenefitsPremium` (page 2/10 of the premium onboarding, `PremiumEducation.tsx`): CheckLines for "Stop revenge trading after a red day", "Block panic & FOMO entries", "Forced cool-off breaks when you're on tilt", "Daily loss & trade-count limits lock you out". Also sharpened the "Trading discipline tools" feature copy to mention the broker circuit breaker. Verified via a temporary preview route (now removed).

## Onboarding step 5/10 — Accessibility permission guide (2026-11-01)
- On the permissions screen (step 5/10, `PermissionsScreen` in the 10-step `IronLockOnboarding` flow at `/onboarding-intro`), tapping the **Accessibility service** row now opens the rich `AccessibilityGuideModal` instead of the plain disclosure sheet (other permissions keep the sheet).
- The modal shows the exact OEM path (Accessibility Services → Installed apps → IronLock → Toggle ON) as numbered steps + a breadcrumb; the two hops users miss — **Installed apps** and **IronLock** — now pulse-highlight in sequence (brand tint). Auto-detects the grant and closes.
- Files: `src/screens/IronLockOnboarding.tsx` (route accessibility → `setAccGuideOpen`, render modal, `onGranted`→refresh) and `src/components/onboarding/AccessibilityGuideModal.tsx` (added `pulse` sequential highlight + `pathChipActive`/`pathChipTextActive` styles). Verified via screenshot at step 5/10.



### Request
- Under Smart Features, available only to the highest tier, build: (1) API-level broker kill switches and (2) asymmetric cool-off locks. User choices: wire **Alpaca (paper+live)** live first, add **Zerodha Kite Connect** + **Interactive Brokers** as connectors; kill-switch = **reduce-only** (block orders that OPEN/INCREASE a position — new longs/new shorts — but ALLOW orders that CLOSE one: sells on open longs, buys on open shorts); cool-off lasts **until today's market close**; tilt thresholds **start off, user sets both** (daily loss % + round-trips/hour); gate behind a **new top "Trader Pro" tier**.

### Implemented
- New tier `trader_pro` (highest) in `PRICING` (`ironlock_trader_pro`, yearly) + surfaced in `/premium/pricing` plans + allowed in `/debug/grant-premium`. `require_trader_pro(device_id, auth)` gates all Smart endpoints (403 `trader_pro_required` otherwise). Lifetime does NOT unlock Smart Features.
- `backend/services/circuit.py`: db-agnostic broker adapters + pure logic. `AlpacaClient` (httpx) → `/account`, `/positions`, `/orders?status=open`, `DELETE /orders/{id}`, `/clock`, `/account/activities/FILL`. Paper base `paper-api.alpaca.markets/v2`, live `api.alpaca.markets/v2`, headers `APCA-API-KEY-ID`/`APCA-API-SECRET-KEY`. Pure fns: `daily_pnl_pct` (equity vs last_equity), `count_round_trips_last_hour` (per-symbol min of distinct buy/sell order_ids in trailing 60m), `order_opens_position` (reduce-only classifier), `evaluate_breach`.
- Endpoints in `server.py`: `/smart/broker/connect|status|disconnect`, `/smart/circuit/config` (GET/PUT), `/smart/circuit/sync`, `/smart/circuit/panic`. `_run_circuit_sync` fetches live state, computes metrics, evaluates breach (or forced panic trip), and while tripped CANCELS every open order that would open/increase a position. Asymmetric unlock: a tripped breaker only clears after today's market close (`clock.next_close`); disabling the config does NOT clear an active trip. Resets at each new market day. Collections `broker_connections` (secret never returned), `circuit_config`, `circuit_state`.
- Frontend `app/broker-circuit.tsx` (+ api methods/types in `src/lib/api.ts`): three states — locked/upgrade (non-pro → paywall CTA), connect (broker picker with Alpaca live + Zerodha/IBKR coming-soon, key/secret inputs, paper toggle), dashboard (live equity, today's P&L colored, round-trips/hr, positions/orders, market open; ARMED/TRIPPED banner with cool-off countdown + "SEAL BROKER APPS UNTIL CLOSE" routing into existing nuclear `/lock-setup`; tilt-limit inputs + arm switch; PANIC kill switch; disconnect). Auto-syncs every 30s. Entry: Smart Trading Lock hub row `open-broker-circuit`. Honest footnote: IronLock cancels opening orders within seconds but is not the order router.

### Verification / remaining
- Backend validated via curl + unit tests: 403 gate (non-pro), config GET/PUT, connect rejects bad Alpaca keys ("Alpaca rejected these API keys"), Zerodha → `broker_not_live`, sync → `no_broker`; pure logic (reduce-only long/short/flat, pnl %, round-trips, breach) all assert-correct. Existing suites: 38/40 pass, the 2 "failures" were a transient device-register 500 under parallel load (pass in isolation) — no regression from the tier/pricing/endpoint additions.
- Locked/upgrade UI screenshot verified sharp at 390×844.
- PENDING (next): live Alpaca connect→sync→breach→reduce-only end-to-end using paper keys (`ALPACA_PAPER_KEY_ID`/`ALPACA_PAPER_SECRET_KEY`), connect/dashboard UI visual pass (needs a trader_pro device), and `testing_agent` full pass. Zerodha/IBKR interactive-login auth flows are future work. Real native app-blocking of the cool-off lock remains Android-build-only (reuses existing nuclear lock).

### testing_agent iteration 36 + fixes (2026-10-26)
- Independent pass: 28/28 backend (`tests/test_trader_pro_circuit.py`) after fixes; frontend locked view, connect form, and hub navigation verified; Trader Pro card now on the paywall ($149.99/yr).
- Fixed HIGH: (1) thresholds now clear from the app — PUT uses `model_fields_set` so an explicit `null` clears a limit; (2) `/smart/*` now reject the legacy no-token grace (401) — broker creds + panic require a real device token; (3) `trader_pro` added to `iap.ts` PRODUCT_IDS + paywall `TIER_ORDER`/map so it is selectable/purchasable.
- Fixed CRITICAL gap: added a server-side background loop (`_circuit_background_loop`, 60s, env `IRONLOCK_CIRCUIT_INTERVAL_SECONDS`) that re-evaluates every armed/connected or already-tripped device and enforces reduce-only even when the app is closed or the user trades in the broker's own app.
- Fixed MEDIUM: broker secret now encrypted at rest (Fernet keyed off the JWT secret; legacy plaintext still decrypts); after-hours trip now preserved across the day boundary until its set close (no premature midnight clear); disconnect accepts a minimal `{device_id}` body.
- STILL PENDING: live Alpaca end-to-end with a real paper account — user-provided keys failed Alpaca auth (401, placeholder-looking). Everything up to the real Alpaca HTTP boundary is validated; a valid connection will sync + enforce via the same code path. Low/backlog: two-closing-orders position-flip edge, paper-switch touch target, server.py/broker-circuit.tsx file-size refactor.

### Zerodha Kite Connect added (2026-10-30)
- Free Kite **Personal plan** covers order+portfolio mgmt (positions/orders/cancel) — enough for the breaker; only live WebSocket/historical data is paid.
- Model: IronLock owns ONE Kite Connect app (`KITE_API_KEY`/`KITE_API_SECRET` in backend env, api_secret server-side only). Each user logs in via Kite to mint their own daily `access_token` (expires ~6am IST → status flips to `needs_relogin`).
- `services/circuit.py`: uniform client interface (`get_account/get_positions/get_open_orders/cancel(order)/get_clock/get_fill_activities`) with `AlpacaClient` + new `KiteClient`. Kite account P&L from `/user/margins` (equity+commodity `m2m_realised+m2m_unrealised` over `opening_balance`); positions from `/portfolio/positions` net; open orders + round-trip fills from `/orders`; cancel `DELETE /orders/{variety}/{id}`; `nse_clock()` = 09:15–15:30 IST Mon–Fri for cool-off deadline. `LIVE_BROKERS=(alpaca,zerodha)`.
- Endpoints: `GET /smart/broker/zerodha/login-url` (builds Kite login URL with `redirect_params=device_id,return_url`), `GET /smart/broker/zerodha/callback` (unauth; Kite redirects here, exchanges request_token via SHA256 checksum, stores encrypted access_token per device, bounces HTML→return_url). `POST /smart/broker/connect` with broker=zerodha → 400 `use_zerodha_login`. access_token stored encrypted (cred.access_token, enc flag); sync decrypts it; 403 TokenException → `needs_relogin`.
- Frontend `broker-circuit.tsx`: Zerodha now a live picker option; connect view shows a "LOGIN WITH ZERODHA" button (uses `expo-web-browser` `openAuthSessionAsync` + `expo-linking` `createURL('zerodha-done')`) instead of key inputs.
- Verified (curl/screenshot): connect-zerodha→use_zerodha_login, login-url→kite_not_configured (until keys set), callback error→HTML bounce, Alpaca refactor intact (bad keys→broker_connect_failed), Zerodha connect UI renders. PENDING: `KITE_API_KEY`/`KITE_API_SECRET` from user + Kite app Redirect URL set to `<backend>/api/smart/broker/zerodha/callback`; then real login→sync→reduce-only on a Zerodha account (native build; interactive login + daily token).

---


## Premium visual clarity correction (2026-10-25)
- User: “The new paywall you added has low resolution screens and are looking hazy please increase the quality of those screens/images.”
- Root cause: the original ten-panel 1536×1024 contact sheet contains individual panels only 281–302 pixels wide. Rendering each entire panel as an image enlarged both text and controls beyond their actual resolution. PNG quality flags or larger copies cannot recover the missing original detail.
- Replaced the runtime screenshot renderer across **all ten** panels with native React Native text, cards, buttons, tables and scalable vector icons. Same screen order, blue/light-dark visual treatment, source-inspired composition and existing copy/billing/navigation logic. Notification phone is now sharp native surfaces/text; success confetti is scalable SVG. This supersedes the raster rendering described in the previous section; original full-panel images/provenance remain preserved as reference only.
- The original first-screen lock/app illustration is retained, isolated from screenshot text and conservatively resampled/sharpened to 1140×772. This is **not** a claim of recovered original detail or a newly generated illustration. Script: `scripts/prepare_premium_illustration.py`; bundled `premium-hero-hd.png` archived/byte-verified using existing managed storage.
- Updated components: `PremiumArtwork.tsx` (now native shell/CTA), `PremiumLiveFields.tsx` (native pages), plus `premium-ui.tsx`, `PremiumEducation.tsx`, `PremiumPlans.tsx`, `PremiumIllustrations.tsx`. Controller only gains a shared TypeScript type; no backend, trial duration, price, purchase, reminder or auth behavior changes.
- Verified report `/app/test_reports/iteration_35.json`: all ten panels, 390×844 and 320×740, Review→Premium→Commitment, prices/selections/persistence, FAQs/legal links, no horizontal overflow, image-failure Retry, native-unavailable trial guard, and real API-backed success fixture with cleanup. 16/16 backend regression tests passed.
- Follow-up `/app/test_reports/iteration_35_followup.json`: corrected all six JSX apostrophe lint errors; `yarn lint` exits0 (15 existing warnings, no errors), no new TypeScript diagnostics. Added and self-verified explicit selected/checked semantics for Premium tabs/radio cards and original onboarding goal controls, without changing selections/defaults. CDP browser emulation confirmed `devicePixelRatio=3`; screenshot tool still outputs downsampled390×844, so this is not a physical-device screenshot claim. Native content/image-free plan and benefit pages verified. Hero PNG SHA-256 matches managed archive.
- P0: none remaining in tested clarity/flow scope. P1: optional physical Android visual check; native store purchases and OS notification delivery retain their previously documented device-only verification requirement. No backend or integrations changed for this quality correction.

---

## Step 07 — Exact-art Premium onboarding (2026-10-25)

### Request
- Insert all ten supplied Premium/paywall artwork panels between **Review your setup (06)** and **Commitment (08)**, as a nested **07 · Premium** sequence. Preserve goals/rules, permissions, explicit first-lock activation and Vault completion. User requested no clarification questions.

### Implemented
- `src/screens/premium/`: artwork renderer, live data overlays, controller and ten-panel flow. Source is the user's 1536×1024 `IronLock Premium Onboarding Screens (1).png`, not a generated approximation. `scripts/prepare_premium_art.py` crops only phone chrome/gutters and clears only fields requiring truthful prices, dates, available features or billing terms. Same artwork PNG bytes are archived in managed storage and bundled for offline use; provenance in `src/assets/premium/provenance.json`.
- Original glossy hero, lock/app icons, cards, comparison layout, notification phone illustration, FAQ layout, celebration and blue CTA surfaces retained. Real >=44px native controls handle continuation/back, plan tabs/cards, FAQ answers, optional reminders, legal links and free skip. Artwork load errors offer Retry, verified with a deliberately failed asset request.
- `IronLockOnboarding.tsx`: existing stored steps remain compatible; internal step11 is nested Premium, visible step07. Rules internal4/5 share visible04, permissions internal6 maps05, Review internal7 maps06; Commitment/Activation/Success remain08/09/10. Settings edit-only still bypasses the paywall. Draft page/plan persist in `onboarding-store.ts`.
- Review saves setup before Premium. Free skip goes to Commitment and records the choice; `grantExistingTrial` no longer silently starts the legacy trial after this explicit decision. Success panel10 requires freshly confirmed server access, not merely completing the slideshow. Start Using IronLock returns to Commitment; never activates a lock itself.
- Google Play/reference prices replace sample $2.99/$5.99/$35.88, and savings are calculated. Actual server-confirmed trial end dates replace June 2025. Prices are clearly marked reference when native Play data is unavailable. Optional purchase/restore uses the existing paywall with `context=onboarding` and selected plan; return routing preserves unfinished onboarding rather than jumping to Vault.
- Existing trial is **no-card, non-auto-renewing**, so UI explicitly says billing date none/no automatic charge. It does not invent a scheduled bill. The new `GET /api/trial/offer` and optional `POST /api/trial/start` offer `onboarding_7d` give seven days only to new users choosing this offer. `fixed_trial_days` prevents legacy 30-day auto-extension, including fingerprint mirrors. Old trials, subscriptions, catalog prices, verification and native blocking remain unchanged.
- `trial-reminders.ts` schedules actual optional Android local notifications at two days/one day before the server expiry, future dates only; identifiers are deduplicated, old reminders canceled on opt-out/no active trial. Root syncs on route/foreground; Settings opt-out cancels scheduled reminders. Vault adds exact expiry and two-day/one-day in-app warnings. Permission denial/unavailable preview never claims successful scheduling.

### Verification and remaining work
- Testing report `/app/test_reports/iteration_34.json` was reused by the test agent for this new cycle (not the historical Daily Plan iteration). **8/8 trial API tests + 8/8 setup regression tests passed**. New test file: `backend/tests/test_trial_onboarding_offer.py`.
- Mobile web verified at **390×844 and 320×740**: placement, pages1–9, plan selection/prices/savings, draft reload, FAQs, legal links, purchase detour, free skip, unsupported-native guard and edit-only regression.
- Main follow-up verified **panel10 against a real isolated seven-day API trial** at both sizes, exact expiry, next→Commitment and unchecked→checked consent state. Fixture removed via authenticated delete endpoint. Also verified asset failure→Retry→original artwork restored.
- Test-agent default-goal finding was a false requirement assumption: existing defaults include study AND productivity, and user never requested changing those. Preserved them intentionally. Added explicit `aria-checked`/accessibilityValue to the existing commitment checkbox to remove the test-observability limitation.
- Troubleshooter confirmed the intermittent asset502 was a Metro restart window, not a corrupted image/app bug. Native bundled artwork is independent of preview serving.
- P0: no remaining issue found in tested scope. P1: installed Android verification of notification permission/alarm delivery and existing Play purchase/restore flow (cannot execute in browser/Expo Go); verify original artwork visually on the phone. Existing live Play offers/receipt behavior was not rewritten or physically validated. P2: existing large-file refactoring remains outside this request.

---

## Personal Trading Limits / Daily Trading Plan (2026-10-24)
- Request: set limits before the day (max trades/day, max time in trading apps, defined trading hours, personal stop-trading time) with a clear daily status like "2 of 3 sessions used"; enforce from app usage + user input. User choices: count sessions by manual Start/End AND measure real broker-app time automatically on Android; when a limit is reached, offer to lock trading apps for the rest of the day.
- New screen `app/daily-trading-plan.tsx` + `src/lib/daily-plan.ts` (per-day session state `ironlock.plan.*.<date>`). Config added to smart-trading store: `plannedSessions` (1–10, default 3), `timeBudgetMin` (0/30/60/90/120/180, default 60), `stopTime` ("HH:MM" or null).
- **Daily status dashboard**: sessions used/planned, trades used/limit, time-in-apps used/budget, trading-hours open/closed, stop-time left/passed — each with a progress bar.
- **Session control**: Start increments sessions + runs the in-app timer; End stops it.
- **Time in apps**: on Android with usage access it uses real broker-app foreground time today (`native.getTradingAppUsageMs` + existing `isUsageStatsGranted`/`openUsageAccessSettings`; a "grant usage access" row appears); elsewhere it falls back to the manual session timer (labelled "session timer").
- **Enforcement**: reaching any limit (trades, sessions, time budget, stop-time) shows a red banner + "LOCK TRADING APPS FOR THE DAY" (routes to `/lock-setup`, preset smart_trading, broker packages/domains, title "DAILY LIMIT LOCK", seconds-to-midnight) and fires a lock-offer prompt. Free users get the lock-setup free-cap notice + GET PREMIUM (long duration).
- Entry points: Vault trader card `daily-trading-plan-button`, hub link `open-daily-plan`; screen links out to Smart Trading Lock and Market Lock.
- Verified iteration 34: 5/5 frontend flows passed; post-test fixes (passive offers, minute-wrap hour carry, hours-row color, touch targets) verified. Real broker-app usage is Android-build only.

---

## Native broker-app Impulse trigger (2026-10-24) — NATIVE BUILD ONLY
- Request: make the Impulse Break pop up automatically when a sealed broker app is opened on the phone (not just in the Safe Browser).
- Kotlin (`IronLockAccessibilityService.kt`): `onAccessibilityEvent` restructured — the hard-block path runs only during an active lock (unchanged); a new **impulse gate** runs when NO lock is active. When a foregrounded package is in SharedPreferences `impulse_apps`, it deep-links `ironlock://impulse-break?source=native&open=1&site=<pkg>` with a 90s grace window + 3s debounce to prevent loops. New native-module methods `setImpulseApps(packages)` and `allowImpulseApp(pkg, graceSeconds)` (sets grace + relaunches the broker).
- JS: `native-bridge` gained both methods (+ no-op preview stubs); `SmartTradingConfig.impulseGuardApps` (default true); the hub syncs `native.setImpulseApps(guard ? apps : [])` on load/every change and has a "Pause when I open a broker app" toggle (testID `impulse-guard-switch`); the impulse-break screen's "Open anyway" for `source=native` calls `native.allowImpulseApp` then dismisses.
- Cannot be verified in preview/Expo Go — needs a signed Android build with Accessibility enabled. JS lints clean; hub toggle smoke-tested.

---

## Impulse Break Timer (2026-10-24)

### Request / approved behavior
- When a user attempts to access a blocked trading app/site, show an intentional interruption: 60s/5min/15min countdown, breathing animation, grounding prompts, a reflection question ("Am I following my plan or chasing a loss?"), and a reminder of the user's own trading rules. Configurable; explicitly NOT marketed as a guaranteed way to prevent losses.
- User choices: default length 60s; after the countdown offer "Open anyway" EXCEPT during Strict Mode or an active lock.

### Implementation
- `src/components/ImpulseBreak.tsx` — reusable UI: breathing circle (scale animation, `useNativeDriver` only on native), live MM:SS countdown, rotating grounding prompts, a random reflection question, the user's own rules, and the honest disclaimer. Action buttons appear only after the timer ends.
- `app/impulse-break.tsx` — route wrapping it. Reads config from the smart-trading store (`impulseSeconds` 60/300/900, `impulseBreathing`, `impulsePrompts`), builds rule reminders (daily limit, market window, brokers, strict), and computes "Open anyway" availability: shown only when NO active lock (`api.lockStatus`) and Strict Mode OFF; fails CLOSED if the status check errors. Accepts `?seconds=&source=&site=`.
- `smart-trading.ts` — added `impulseSeconds/impulseBreathing/impulsePrompts` to config (+ load/default), plus `GROUNDING_PROMPTS`, `REFLECTION_QUESTIONS`, `impulseLabel`, `buildRuleReminders`.
- Triggers: (a) Safe Browser routes a blocked TRADING site (category `trading` or a broker domain) through the break first — `key={url}` restarts per site; in-browser there is no Open-anyway ("blocks trading by design"); (b) Smart Trading Lock hub has an IMPULSE BREAK config section + "Take an impulse break now"; (c) active-lock screen has a "Take an impulse break" action (Open-anyway suppressed during the lock).
- Native per-app-launch deep-link (`source=native&open=1`) is wired on the JS side; the Kotlin hook that launches it + actually re-opens the app is a later device-build task (not testable in preview).

### Verification (iteration 32)
- Frontend 6/6 flows passed: screen content + hidden-until-done buttons, done state with Return + Open-anyway, hub chips/switches persist, Strict Mode removes Open-anyway (note shown), Safe Browser shows the overlay first for a broker domain, active-lock break suppresses Open-anyway.
- Post-test fixes: per-URL overlay reset, fail-closed on lock-status error, more visible rings, 44px chip touch target, web animation warning removed.

---

## Smart Trading Lock (2026-10-24)

### Request / approved behavior
- Block trading apps & websites (Zerodha, Groww, Upstox, Robinhood, Coinbase, Binance, Webull, Angel One, 5paisa, Dhan, TradingView, Trading 212), lock them during user-defined trading windows, block access after a set number of trades, and a strict mode that prevents casual overrides.
- User choices: trade-limit reached → **lock trading apps for the rest of the day**; **no cooling-off** period; strict mode = **no casual overrides at all**; trading window → **one-tap seal until close**.

### Implementation
- New hub `app/smart-trading-lock.tsx` + lib `src/lib/smart-trading.ts` (config `ironlock.smart_trading.v1`: `apps`, `blockSites`, `dailyTradeLimit`, `strictMode`). First run seeds from the onboarding setup (`ensureSmartConfig`); the trade count shares the existing `ironlock.trade-goal.<Y-M-D>` key with My Goals & Rules.
- **Trade-limit lock**: Log a trade / Undo adjust today's count. On crossing the limit, a persistent red "Limit reached" box + `LOCK TRADING APPS FOR THE DAY` button routes into `/lock-setup` with `seconds = seconds-until-local-midnight`, `preset=smart_trading`, the selected broker packages/domains and header title `TRADE LIMIT LOCK`.
- **Trading window**: live market status (reuses `market-hours.ts`); `SEAL UNTIL CLOSE` routes into `/lock-setup` with the recommended window seconds + title `MARKET HOURS LOCK`. A link opens `/market-lock` for region/custom-hours edits.
- **Strict mode**: turning ON is instant; turning OFF needs a 2.5s press-and-hold (`strict-hold-disable`). While ON you cannot remove brokers, raise the daily limit, disable website blocking, or Undo a trade (all guarded). Locks remain Nuclear (never pausable/shortenable).
- `lock-setup.tsx` now accepts `packages`, `domains`, `title` params (preset `smart_trading` preselects the "trading" category), merges them into `lock/start` `custom_block_packages` / `custom_block_domains` and native engagement. When a routed duration exceeds the free soft-lock cap it shows a clear "LONGER THAN THE FREE LIMIT" notice + GET PREMIUM CTA (fixes the previously-dead disabled seal button).
- Vault trader card (`smart-trading-lock-button`) opens the hub; My Goals & Rules has a link too. No backend changes — `/lock/start` already supported custom packages/domains.

### Verification (iteration 31)
- Backend 12/12 (`test_smart_trading_lock.py`): lock with broker packages+domains persists and returns in `/lock/status`; 409 on double-start; cross-device token rejected; existing trading-blocklist tests still green.
- Frontend 8/8 flows passed (hub, stepper, log/undo + limit box, lock-for-day & seal routing with trading preselected, broker/site toggles, strict ON + hold-to-disable, Vault card).
- HIGH found + FIXED: free users hit a disabled seal with no reason → now shown the free-cap notice + GET PREMIUM (verified via screenshot). Also corrected Angel One (`com.msf.angelmobile`) and Webull (`org.dayup.stocks`) package ids, seeded hub from onboarding, guarded Undo under strict mode.
- Native OS-level app/website blocking only runs in the installed Android build; preview verifies rules + routing + server-timed lock only.

---

## Active-lock timer artwork and live-state refinement (2026-10-22)

### Request / approved behavior
- User requested replacing the post-activation timer with the exact attached `Ironlock Focus Timer Interface GPT.png` (852×1846).
- Approved a real countdown, completion percentage and blocked scope instead of image constants; a clock-change warning only on a detected event; View Rules → read-only session details, Focus Mode → existing Focus Ledger, Settings → existing in-app Settings. Existing protection/premium rules remain in place.

### Implementation
- `app/lock-active.tsx` is now a small route/controller using `ActiveLockArtwork.tsx` and `ActiveLockRules.tsx` in `src/components/active-lock/`.
- `src/assets/active-lock-reference.png` preserves the original ring, shield, hourglass, mountain scene, glass surfaces, icons and buttons. `scripts/prepare_active_lock_art.py` removes screenshot OS chrome and harmonically clears only fields requiring live data; crop `(0,65,852,1740)` → 852×1675.
- Managed-storage archive `ironlock/uploads/design-assets/56b6fc39-f79e-4cc9-8aca-bd00cfb64bab.png`, SHA-256 `78974c80c8e9399268ff7eb28249b28a30a70e8770e14495a6e36a4d4f22d813`. Verified identical archive bytes and local bundle; no client storage secrets.
- Native Text overlays show live time, percent, rotating existing API quote, real category/custom-rule summary, and accurate status. Real accessible >=44px action overlays connect Safe Browser, read-only Rules, Focus Ledger and Settings. Header lock/footer info explain the sealed lock; there is no pause/early-exit action.
- `useActiveLock.ts` / `lock-clock.ts`: server response re-anchors `performance.now()`-based elapsed ticks on EVERY sync, fixing the old post-poll double-subtraction bug. Polls every 30s, rechecks on focus/foreground, 15s request timeout, retries at local zero while awaiting server confirmation. `api.lockStatus` accepts an optional AbortSignal; backend API/schema unchanged.
- `lock-session-cache.ts`: per-device last SERVER-VERIFIED active snapshot in memory + AsyncStorage. Same process preserves its monotonic anchor across route remount; cold/offline process resets conservatively from last verified remaining, never subtracts potentially tampered wall time. UI explicitly labels offline/last-verified values; server inactive clears cache. Storage failure does not end an active lock.
- Wall-clock jump detection compares wall-time delta with elapsed-time delta (>10s) only during foreground operation, resets baseline on foreground return, and persists the detected-event flag for the same session. The warning refers to the displayed timer; no new native-engine tamper guarantee is claimed.
- `useLockCompletion.ts` preserves native clearing, existing rating/analytics and non-premium ad behavior after server-confirmed inactivity, with session-level duplicate-effect prevention. Unknown premium state skips ads rather than risking an ad for a subscriber. Inactive direct-open does not fabricate a completion/ad event.

### Verification / backlog
- Iteration28: backend 24/24 across timer/soft-hard/streak suites; found HIGH offline remount snapshot-loss issue. Fixed with the verified-session cache.
- Iteration29: targeted backend 5/5 plus pure clock-runtime assertions; mobile-web at 390×844 and 320×740 passed live countdown, 30s resync cadence, dynamic rules/progress, shortcuts, read-only sheet, offline remount/cold reload/retry, clock-event persistence and zero-with-offline waiting for server. No remaining requested-flow blocker.
- New/edited files lint clean; TypeScript remains at the same 36 pre-existing diagnostics elsewhere, none in new timer/cache modules.
- P0: none found in this requested UI/live-state scope. P1: user visual approval; physical Android background/resume and stacked-screen completion checks. Native Kotlin enforcement was not changed or physically validated in this task; its existing deadline handling requires separate device-level testing (UI clock immunity must not be generalized to all native enforcement). P2: optional web deprecation-warning cleanup and per-session milestones.

## Exact lower welcome artwork (2026-10-16)
- User requested replacing the lower welcome/auth section with the exact attached `IronLock GPT Mobile Onboarding Flow Welcome 2.png` (301×283).
- Added `src/assets/welcome-lower-reference-art.png` (291×267): exact source typography, tagline, four glossy benefit icons/captions, blue CTA and sign-in artwork. Removed only screenshot side chrome/home indicator and feathered exterior background edges. No typography/icon recreation.
- `WelcomeLowerArt.tsx` renders the bundled artwork with genuine accessible React Native Pressables mapped to the Get started and Sign in artwork. Both have non-overlapping >=44px targets, keyboard focus/press feedback, existing testIDs and unchanged handlers. Native semantic Text equivalents preserve screen-reader reading of artwork content.
- `WelcomeComplete.tsx` replaces old manually drawn lower content and large internal spacer with the compact reference composition. Approved upper-scene image bytes and all other onboarding screens are unchanged. Composition adapts/centers within available phone height; OS safe-area handling remains in the existing screen wrapper.
- Reproducible crop `(5,0,296,267)` in `scripts/prepare_welcome_lower_art.py`; managed storage archive `ironlock/uploads/design-assets/19f2b780-9d78-40d2-a71a-f922d9619541.png`, SHA-256 `bbc66df7a58bafb6be37dfa1f412d26168c4402b7d619356c901ba7871dce201`. Same bytes bundled for offline startup.
- Verified: JS/Python lint, rendered source dimensions, screenshots at 390×844 and 320×740, target sizes/no overlap/no horizontal overflow, Get started → goals and Sign in → existing auth route. No backend, credential, permission or lock changes.
- P0: none for this refinement. P1: user visual acceptance. The system home indicator is intentionally not baked into the screen artwork.

## Welcome glossy scene correction (2026-10-15)
- Latest request: match the screenshot's blue sparkling coil, two cubes on the left/one right, 3D glossy Instagram/Robinhood left and Facebook/Zerodha right, and glossy background.
- User explicitly approved extracting the original screenshot scene, removing status-bar/Skip screenshot text, and blending it into the welcome screen while retaining real buttons/navigation.
- Replaced the separately approximated floating icons and framed central logo in `WelcomeArt` with `src/assets/welcome-reference-art.png` (299×240). Source is the original full screenshot matching the user's upper crop; artwork pixels are not AI-redrawn. Only screenshot chrome was cropped, the Skip-label rectangle interpolated, and edge alpha feathered.
- Added a restrained dark-blue background sheen matched to sampled reference-edge colors. Title, text, buttons, navigation, and other onboarding stages are unchanged.
- Reproducible image preparation: `scripts/prepare_welcome_art.py`. Managed object storage archive: `ironlock/uploads/design-assets/9098126d-9026-40ae-9ce7-a48cb2987bc8.png`; SHA-256 `3e6cecd80818f4eb4901415cf240fba79b91de90936a26fdb4a59e36c1829419`. Bundled identical bytes for offline startup; no storage credentials in client.
- Verification completed in `/app/test_reports/iteration_27.json`: exact asset pixel integrity passed; screenshots at 390×844 and 320×740, no horizontal overflow; Get started, Back, Sign in and Skip navigation passed. No functional or visual defects reported. Removed new backdrop prop-deprecation warning and selected the JS animation driver on web only; native animations unchanged. P0: none for this visual correction. P1: user visual acceptance.

## Welcome icon correction (2026-10-15)
- User explicitly requested replacing the custom-drawn welcome lock with the attached `Ironlock Icon GPT.png`.
- Verified the new attachment is byte-identical (SHA-256) to bundled `frontend/src/assets/ironlock-logo.png`. `WelcomeArt` now renders that original image, not a recreation. Only the white outer screenshot margin is clipped; central artwork, colors and proportions are preserved.
- No changes to floating surrounding icons, welcome typography, layout, Get started/Sign in handlers, or other onboarding screens. Completion's existing emblem is unchanged (not requested).
- Verified actual image decoding (1254×1254), screenshots at 390×844 and 320×740, Get started → goal selection and Sign in → existing authentication route. Source file lint clean.

## Current: ten-screen onboarding replacement (2026-10-15)

### Request and decisions
- Replace the old welcome/auth and onboarding with the user's ten supplied screens/TSX: welcome, primary goal, optional goals, trading rules, focus rules, permissions, review, commitment, first lock, completion.
- User selected **self-tracked daily trade goal** (not completed-trade detection) and approved **fixed first-lock durations only: 30/60/120/240 minutes**, removing “Until reset”.
- Preserve existing auth, Expo Router, premium/credit gates, trial eligibility, native protection, whitelists and account state.

### Implemented and architecture
- `/onboarding-intro` renders `src/screens/IronLockOnboarding.tsx`; display modules in `src/screens/onboarding/` use the supplied palette, vector welcome illustration, large headings, progress, rounded cards and fixed CTA. `/welcome-intro` redirects to this flow; root resumes incomplete drafts, honors existing completion and active locks.
- Draft and completion persist in serialized AsyncStorage writes (`onboarding-store.ts`). Setup persists locally and to authenticated `GET/PUT /api/onboarding/setup`, stored on the Mongo device document with Pydantic validation and active-lock mutation guard (`backend/services/onboarding_setup.py`).
- `setup-model.ts`, `setup-service.ts`, `setup-permissions.ts` isolate data, rule application/native activation, and real OS checks. Focus tabs have independent profiles and never overwrite the primary goal. Review edits retain choices. Irrelevant trading/focus stages are skipped.
- Trading apps (common choices plus installed Android apps), self-tracked daily goal, manual cooldown duration and validated custom market hours. Schedule saves to the existing Market Hours preset (device local time, weekdays/weekends); it does **not** auto-start locks.
- Focus apps, curated supported website categories, session length, and recommended post-session break length. A saved single-focus session supplies a persisted post-expiry break reminder/countdown; breaks never pause a Nuclear Lock.
- Permissions open explanatory disclosure then existing real OS flows. Usage, accessibility, overlay and device administrator are required for activation; notifications optional, battery exemption recommended. AppState refresh rechecks grants. Preview/iOS unavailable states never become granted through a UI toggle. Native Kotlin accessibility check now fails closed if actual grant cannot be confirmed (requires a newly built Android binary to take effect).
- Activation requires agreement + explicit scope/duration confirmation, required permissions, current entitlements and server confirmation, then configures native packages/whitelist/timer. Dropped lock-start responses reconcile with server status before retrying. No simulated activation on web/Expo Go; “Maybe later” completion explicitly states no active lock and missing permissions.
- New session `custom_block_domains` survives backend lock status and augments Safe Browser's existing strict filter. Browser gates initial/resumed page display until live rules load; unreachable checks show retry, known restrictions are retained. Browser/store lockdown is included with nonempty scopes; Settings restrictions disclosed.
- Existing Sign in goes to `/signin-method`; provider/auth implementations unchanged. Go to Vault persists completion once and navigates tabs using existing Expo Router (no duplicate navigation container).
- Settings → Goals & rules (`/setup-rules`) edits without resetting completed state. Vault → My Goals & Rules (`/my-plan`) uses saved session/cooldown choices and supports daily manual log/undo. Counts are device-local and reset by local date; no broker detection claim.

### Verification and remaining work
- Tests `/app/test_reports/iteration_26.json`: backend 8/8 passing; mobile-web flow verified at 390×844 and 320×740 (branching, rule/schedule edits, state retention, reload resume, completion/root non-repeat, settings edit, manual trade tracking, permission/lock unavailable guards).
- Fixed critical shared-sheet viewport positioning and disabled-parent Review edit bug found during testing; fixed screenshot transition readiness using an actual animation completion marker. Modified files lint clean.
- P0 before native release: rebuild Android to include Kotlin permission-check change and verify real OEM permission return flows, lock enforcement, whitelist, reboot/background behavior, native trial/billing/sign-in. These cannot be physically tested in browser preview. Existing iOS blocking remains unsupported; never simulated.
- P1: user visual acceptance; wider curated domain coverage if requested. First-lock durations are intentionally short/fixed and no pause/remote override was added.
- P2: per-goal progress summaries; refactor historical monolithic Vault/Settings/backend files and legacy TypeScript diagnostics (36 pre-existing project-wide errors outside new modules). Full broker automation and automatic scheduling remain out of scope.

The historical sections below describe previous iterations; this section supersedes the old onboarding descriptions.

## Current Settings visual refinement (2026-10-12)
- Request: match the attached Settings 1D screenshot's icons, colors, typography and controls without changing working actions.
- Implemented: Push Debug, Mixpanel Debug and Support now use untiled custom SVG bug, ascending bars, filled star, orange bulb with white filament, and outline envelope icons. Slim navy chevrons, regular-weight labels, muted subtitles, compact rounded cards and inset separators match the reference treatment.
- Architecture: existing Expo Router Settings logic remains in `frontend/app/(tabs)/settings.tsx`; reusable display-only components are in `frontend/src/components/SettingsDetailRows.tsx`. No backend/auth/integration changes.
- Palette: retains supplied Settings tokens (#287AF5, #15223D, #7E8DA7, #E6ECF5, #FF9F1C, #FFFFFF). Screenshot gradients have explicit stops; original source font and single exact colors cannot be recovered reliably from raster antialiasing.
- This screenshot has navigation chevrons, not switches. Existing notification/privacy liquid-glass toggles are unchanged.
- Verified: both edited files lint clean; screenshots at 390px and 320px widths; all six action rows fit and have >=44px touch height; FCM diagnostics expands; feedback row navigates to `/feedback`.
- P0: none found for this refinement. P1: user visual acceptance and native-device verification of OS-dependent actions. P2: historical opt-out/consent hardening and lock recovery ideas require separate product authorization.

## Vision
The most uncompromising digital discipline app on Android. A tamper-proof "Nuclear" hard-lock
that, once committed, cannot be bypassed until the timer expires.

## Core Features

### 1. Server-Synced Nuclear Timer (Anti-Cheat)
- Lock start/end stored in MongoDB, keyed by device_id
- Status computed server-side from `datetime.now(UTC)` — never trusts client clock
- `/api/lock/status` returns authoritative `remaining_seconds` + `server_time`
- Changing device time has zero effect on countdown

### 2. Foreground App Blocking (Accessibility Service)
- Native Kotlin `IronLockAccessibilityService` listens for window state changes
- Blocked packages → triggers `IronLockOverlayActivity`
- Dynamic Settings blocking: detects "Uninstall / App info / Storage / Accessibility / Device admin" keywords in the Settings app and blocks those sub-screens only, allowing Wi-Fi/Bluetooth/Display to remain accessible

### 3. ~~Local VPN DNS Sinkhole~~ — RETIRED (2026-06)
- The VPN layer was removed in favor of stronger package-level blocking.
- All major browsers (Chrome / Brave / Firefox / Edge / Samsung Internet / Opera, etc.)
  and app stores (Play Store / Galaxy Store / F-Droid) are now in the
  `PRESET_BLOCKLIST` for adult / gambling / social-media categories — the
  AccessibilityService blocks them at the package level, which is un-bypassable
  without root.
- The in-app Safe Browser provides curated HTTPS-only browsing during a lock
  with URL-level filtering of adult / gambling / social-media domains.
- `IronVpnService.kt` deleted, `BIND_VPN_SERVICE` permission removed, VPN
  onboarding step removed. `startVpn` / `stopVpn` JS bridge methods kept as
  no-op stubs for wire-compatibility.

### 4. Anti-Uninstall (Device Administrator)
- Native `IronDeviceAdminReceiver` declares `force-lock` + `watch-login` policies
- `onDisableRequested` returns a warning while `lock_active=true`
- JS "Deactivate Admin" button disabled until server confirms lock end

### 5. AI-Generated Lock Screen Quotes
- Backend cache of 30 quotes generated by Claude Haiku 4.5 (via Emergent LLM key)
- `/api/quote/random` returns one; pool auto-refilled when low
- Fallback to static list if LLM unavailable

### 6. Whitelist (Safety Net)
- Max 3 essential apps that bypass any active lock
- Stored server-side per device_id
- Defaults: Phone, WhatsApp, Maps
- Cannot be edited mid-lock (anti-cheat)

### 7. Premium Tiers (Google Play Billing via expo-iap)
| Tier | Product ID | INR | USD | Billing |
|---|---|---|---|---|
| Monthly Momentum | `ironlock_monthly` | ₹99 | $6.99 | per month |
| Annual Mastery | `ironlock_annual` | ₹599 | $49.99 | per year |
| Lifetime Freedom | `ironlock_lifetime` | ₹9,999 | $99.99 | one-time |

- Purchases handled by Google Play Store (Play Billing v5+ via `expo-iap`)
- Backend endpoint `POST /api/premium/google-play-verify` validates the `purchase_token` via Play Developer API (`androidpublisher` v3)
- Anti-fraud: one purchase_token → one device_id (replay-blocked)
- Optional email account link for cross-device restore

### 8. Onboarding (4-Step)
1. Accessibility Service
2. Device Administrator
3. Battery Optimization Exemption

Each step explains the *why*; native preview shows "Continue (Preview)" since native modules
only activate in the production Android build.

### 9. Integrated Safe Browser
- WebView-based browser inside the app, always available as a bottom-nav tab
- Always blocks adult, gambling, and social-media domains (suffix + exact match)
- Forces HTTPS-only (rejects `http://`, `javascript:`, `intent://`, etc.)
- Forces SafeSearch params on Google / Bing / DuckDuckGo / Yandex
- Smart URL bar: bare domain → https URL; query → DuckDuckGo search
- Single-tab UX with back / forward / home / search / reload controls
- Blocked page shows category, matched domain, and a Safe Home button
- Pop-ups are converted to same-tab navigations so the URL interceptor catches them
- Pure client-side filter (no backend round trip); curated domain set in `src/lib/url-filter.ts`

### 10. Skippable Signup + Email OTP (added 2026-06)
- After the last onboarding step the user lands on `/signup` (skippable).
  Skip = continue as guest with the anonymous device_id; guest lock limits still apply.
- Two providers, no third-party silos: **Google Sign-In** (native only, Android)
  and **Email + 6-digit OTP** (works everywhere via Emergent Resend).
- OTP: 10-min TTL, 60s cooldown between requests, max 5/hour, 5-attempt cap.
- Email users are stored in `users` with `google_sub = "email:<lowercase_email>"`
  and `auth_provider = "email"`. Same JWT + `_migrate_device_to_user` merge as Google.
- Also reachable from Settings → "Or sign in with email" so returning guests can
  claim their data at any time.
- White background + IronLock-blue (`#2E7CF6`) buttons; strictly no Facebook / Apple.


## Tech Stack
- **Frontend:** Expo SDK 54, expo-router, React Native 0.81, react-native-reanimated
- **Backend:** FastAPI, Motor (async MongoDB)
- **AI:** Emergent LLM key → Claude Haiku 4.5 for quotes
- **Payments:** Stripe Checkout (USD + INR)
- **Native Android:** Kotlin (Accessibility, VPN, DeviceAdmin, Foreground services)
- **Build Pipeline:** Expo config plugin `with-ironlock-native` injects manifest + sources at prebuild

## Critical Architectural Decisions

1. **Server-authoritative time** — Never trust client clock. Every lock check queries the server.
2. **Native scaffolding ships as a config plugin** — works in EAS build, gracefully degrades in Expo Go preview.
3. **Device-ID anonymous + optional email link** — friction-free start, premium restore via email.
4. **AI quote pool, not per-view** — single LLM warm-up on startup, then random selection from cache. Auto-refill when below threshold.

## Out of Scope (for v1)
- iOS native blocking (Apple Screen Time API differs significantly)
- Multi-user / family controls
- Custom-pkg blocklist UI (uses preset categories only)
- Browser extension / Chrome desktop sync
- Push notifications

## Observability & Compliance (2026-08)

### Firebase Crashlytics
- `@react-native-firebase/crashlytics@25.1.0` bundled — pinned to match `app`/`analytics`/`messaging` versions.
- Auto-collection enabled at cold-start (`crashlyticsEnable()` in `app/_layout.tsx`).
- Every crash is tagged with: `platform`, anonymous `device_id` (as userId), and app version.
- All breadcrumbs from `addBreadcrumb()` are mirrored to Crashlytics via `crashlyticsLog()` so Play Console shows session context.
- Both fatal + non-fatal errors are forwarded via `crashlyticsRecordError()` → Play Console dashboards now show real JS stack traces instead of the opaque `com.facebook.react.common.JavascriptException`.
- Coexists with existing `/api/telemetry/crash` reporter — same payload lands in both Mongo (for cross-referencing) and Play Console (for dashboards).
- `firebase.json` at `/app/frontend/firebase.json` controls JS exception handler chaining + auto-collection.

### Data Safety Disclosure (Google Play compliance)
- First-launch onboarding welcome screen (`app/(onboarding)/welcome.tsx`) now shows a compact just-in-time disclosure: `We collect anonymous usage & crash data (random device ID only) to improve reliability. No contacts, location, or content is ever collected.`
- Links to `/data-deletion` (Terms & Privacy) for full details.
- Matches Play Data Safety declaration: no PII, no location, anonymous device ID only.

### App Version
- Current: `1.0.22` (`versionCode: 22`) — bumped 2026-08 to ship the Crashlytics + data-disclosure updates + previous `expo-updates` disable fix.

### Admin Broadcast Push Notifications (2026-08, P2)
- New endpoints in `server.py`:
  - `GET /api/admin/broadcast-audience` — count of devices with valid `fcm_token`.
  - `POST /api/admin/broadcast-push` `{title, body, deeplink?, dry_run?}` — validates (title ≤64, body ≤240, deeplink ≤256), rate-limits (60s per admin), calls `services.push.send_multicast`, prunes invalid tokens from `db.devices`, persists audit record to `db.admin_broadcasts`.
  - `GET /api/admin/broadcast-history?limit=N` — recent broadcasts, sorted desc.
- All endpoints require admin via `Depends(require_admin)`.
- New Mongo collection: `db.admin_broadcasts` — one row per successful broadcast with `sent_by`, `title`, `body`, `deeplink`, `eligible_devices`, `success_count`, `failure_count`, `invalid_tokens_pruned`, `created_at`.
- Frontend: new component `src/components/admin/BroadcastSection.tsx` mounted inside `app/admin.tsx`:
  - Live audience count chip.
  - Title/body/deeplink inputs with per-field char counters and limits.
  - Android-style notification preview (icon + app name + title + body).
  - Two-step confirmation before sending.
  - Recent broadcasts history (last 10) with success/failure counts.
- Verified via `testing_agent` — **23/23 backend tests passing** (`iteration_15.json`).
- No bugs found; endpoints behaviorally correct against spec on first try.

### Freemium Paywall (2026-08, P0 rollback fix)
- **Problem**: paywall was hard-gated — the only dismiss action was "Close app", which contradicted the AdMob rewarded-ads model that requires free users.
- **Fix**:
  - `paywall.tsx` — "Continue with free version (Soft Lock + ads)" link visible below Restore Purchases. Old "subscription required" banner replaced with "Free plan available · Premium unlocks the full experience".
  - Persists `dismissedPaywall: true` in onboarding-store on user choice.
  - `(tabs)/_layout.tsx` — removed the `usePremiumGate` auto-redirect. Free users can now enter the tabs.
  - `app/index.tsx` — cold-start routing respects `dismissedPaywall` flag; returning free users go directly to `/(tabs)`.
- Play Store policy remains compliant: subscription plans are clearly offered on the same screen, dismiss is clearly labelled, and the free tier is genuinely functional.

### Soft / Hard Lock Enforcement (2026-08, P1)
- Freemium gating on `/api/lock/start` + `/api/lock/extend`. Free-tier users capped at `IRONLOCK_SOFT_LOCK_MAX_SECONDS` (default 3600s = 1 hr) per session.
- Above the cap: need either an active premium subscription OR enough `devices.hard_lock_credit_seconds` earned via rewarded ads.
- New env flag `IRONLOCK_ENFORCE_SOFT_LOCK` — defaults `false` during rollout so live free users aren't retroactively rate-limited. Flip to `true` at Play Store launch.
- New helper `enforce_lock_duration(device_id, requested_seconds, is_extension)` in `server.py`:
  - Returns `{tier: 'unenforced'}` when flag off — 100% backwards compatible.
  - Returns `{tier: 'premium'}` when premium — no cap.
  - Free tier: enforces ceiling (= `SOFT_LOCK_MAX_SECONDS + credits` for start, `credits` alone for extend). Atomic decrement via `{$gte: to_consume}` guard prevents races.
  - Raises 402 with structured `detail={reason:'soft_lock_ceiling_exceeded', gap_seconds, ceiling_seconds, is_extension}` so client can render "Watch ad / Get Premium" contextually.
- New endpoint `GET /api/lock/entitlements` — returns tier + max permissible duration + credit balance.
- Verified: 15/15 tests passing (`iteration_14.json`).


- Freemium gating on `/api/lock/start` + `/api/lock/extend`. Free-tier users capped at `IRONLOCK_SOFT_LOCK_MAX_SECONDS` (default 3600s = 1 hr) per session.
- Above the cap: need either an active premium subscription OR enough `devices.hard_lock_credit_seconds` earned via rewarded ads.
- New env flag `IRONLOCK_ENFORCE_SOFT_LOCK` — defaults `false` during rollout so live free users aren't retroactively rate-limited. Flip to `true` at Play Store launch.
- New helper `enforce_lock_duration(device_id, requested_seconds, is_extension)` in `server.py`:
  - Returns `{tier: 'unenforced'}` when flag off — 100% backwards compatible.
  - Returns `{tier: 'premium'}` when premium — no cap.
  - Free tier: enforces ceiling (= `SOFT_LOCK_MAX_SECONDS + credits` for start, `credits` alone for extend). Atomic decrement via `{$gte: to_consume}` guard prevents races.
  - Raises 402 with structured `detail={reason:'soft_lock_ceiling_exceeded', gap_seconds, ceiling_seconds, is_extension}` so client can render "Watch ad / Get Premium" contextually.
- New endpoint `GET /api/lock/entitlements` — returns tier + max permissible duration + credit balance so the client can render the lock-setup UI without doing the math.
- Frontend `app/lock-setup.tsx`: fetches entitlements on mount, greys out locked durations (dashed border + padlock badge), shows a brand-blue "Free · Soft Lock (up to N min)" tier banner + PREMIUM CTA, tapping a locked duration opens a Watch-Ad / Get-Premium action sheet, /lock/start 402s are caught and surfaced with the same action sheet.
- API client (`src/lib/api.ts`): errors now attach `err.status` + `err.detail` (structured) so screens can respond to reason codes.
- Session records now include `tier_used` and `credits_consumed_seconds` for analytics.
- Verified: 15/15 tests passing across both baseline (flag=off) and enforced (flag=on) modes. One high-severity bug (`/lock/extend` ceiling for free tier) was caught by testing_agent and fixed within the same iteration.

### AdMob Rewarded Ads (2026-08)
- Package: `react-native-google-mobile-ads@15.8.3` + `expo-build-properties@1.0.10`.
- App ID: `ca-app-pub-6740674974745080~8659317665` (Android).
- Rewarded Ad Unit ID: `ca-app-pub-6740674974745080/8712544169`.
- iOS placeholder uses Google's test App ID (`ca-app-pub-3940256099942544~1458002511`) — Android-only monetization for v1.
- Business rule: free-tier users can only run Soft Lock sessions (max 1 hr); watching a rewarded ad credits **+60 min** (`ADMOB_REWARD_SECONDS=3600`) of Hard Lock time.
- UMP consent flow gated at boot via `initializeAds()` in `app/_layout.tsx` — mandatory GDPR entry point for EU users. Never initializes ads until `canRequestAds=true`.
- Backend endpoints (all in `server.py`):
  - `POST /api/ads/reward-claim` — mints per-device single-use nonce, 10-min TTL, persisted to `db.reward_claims`.
  - `GET /api/ads/reward-status?device_id=X&nonce=Y` — client polls for SSV completion + balance.
  - `GET /api/admob/ssv` — Google's Server-Side Verification callback. ECDSA-P256 signature verified against Google's public keys (fetched from `www.gstatic.com/admob/reward/verifier-keys.json`, cached 24h). Always returns 200 per Google spec. Client-side EARNED_REWARD is UI-only; SSV is authoritative for crediting.
  - Idempotency: unique `transaction_id` + atomic `pending → credited` state transition.
  - Nonce lifecycle: pending → credited | expired. Never credits on expired or duplicate.
- New Mongo collection: `db.reward_claims` (`nonce`, `device_id`, `reward_seconds`, `status`, `transaction_id`, `expires_at`, `credited_at`).
- New device field: `devices.hard_lock_credit_seconds` (bank of earned Hard Lock time).
- Frontend components:
  - `src/ads/consent.ts` (+ `.web.ts` stub) — UMP wrapper.
  - `src/ads/bootstrap.ts` (+ `.web.ts` stub) — idempotent SDK init.
  - `src/ads/useRewardedAd.ts` (+ `.web.ts` stub) — hook: preload + show with SSV custom_data.
  - `src/components/WatchAdCard.tsx` — Dashboard card for free users: "Watch ad → Unlock 60 min Hard Lock", shows current credit balance, "Remove ads · Go Premium" pill, upsell modal every 3rd ad view.
- Settings additions: "Ad privacy choices" row appears when UMP reports `privacyOptionsRequirementStatus=REQUIRED` (EU/EEA users).
- Paywall value prop updated: "No ads, ever — enjoy IronLock uninterrupted".
- Cannot be tested in Expo Go or web preview — requires a signed Android build.

### Privacy Policy
- Full plain-English privacy policy drafted at `/app/PRIVACY_POLICY.md` (2026-08).
- Matches actual data collection surface: anonymous device UUID, optional Google email for premium restore, Google Play purchase tokens, FCM push token, Mixpanel/Firebase/Crashlytics telemetry, AI quote generation (Anthropic Claude — no user data sent).
- Explicit "we do NOT collect" table covers location, contacts, SMS, photos, camera/mic, in-app content — matches Play Data Safety declaration.
- Sub-processor table lists Google (Firebase), Mixpanel (EU residency), Google Play, Anthropic (via Emergent), MongoDB Atlas, Emergent hosting.
- GDPR-compliant: legal bases documented per data category; user rights (access, erasure, rectification, portability, object, withdraw consent); 30-day response commitment.
- Retention schedule documented per data type.
- Publisher: TouchstoneLabs, contact: contactus@touchstonelabs.ai.


### Market Hours Lock + Custom Schedules (2026-08)
- One-tap "seal my trading apps until market close" — presets for US / India / UK / EU.
- **Custom Market Hours (2026-08-23):** users can now define any open/close time (24h format)
  with an optional 7-day (weekend-inclusive) toggle. Handles overnight schedules (e.g. 22:00 → 04:00).
  Persisted in AsyncStorage (`ironlock.market_custom_hours.v1`).
- Reachable from Vault → "MARKET HOURS LOCK" row.

### Trading Streak Widget (Vault) (2026-08-23)
- Compact chip on the Vault surface showing "N clean sessions this week" +
  a fire-emoji day streak when consecutive days have ≥1 completed lock.
- Backed by new `GET /api/lock/streak` — counts `lock_sessions` docs with
  `status="completed"` in the last 7 days. Accepts `tz_offset_minutes` so day
  buckets stay accurate across timezones.
- Hidden on Day 1 (no sessions yet) — never renders a de-motivating "0".

### Intent-Based Onboarding Fork (2026-08-23)
- New first screen (`/(onboarding)/intent`) — 3 cards: **For trading**, **For productivity**, **For both**.
- Choice persists in `onboarding-store.ts` as `intent: 'trading' | 'productivity' | 'both'`.
- **Trading path**: intent → `trader-1` (97% Brazil study) → `trader-2` (Barber/Odean -6.5%) → `trader-3` (ESMA 74-89%) → paywall (skips productivity funnel).
- **Productivity path**: intent → existing welcome → classic funnel → paywall.
- **Both path**: intent → 3 trader screens → welcome → classic funnel → paywall.
- Every screen is skippable via the top-right SKIP button (→ straight to paywall).
- All statistics link out to verified academic / regulatory sources (SSRN, Berkeley Haas paper, ESMA).

### Trader Vault Reorder & Named Custom Presets (2026-08-23)
- **Vault reorder**: when `onboarding.intent === "trading"`, the "SEAL FOR MARKET HOURS" CTA is promoted to the first primary action on the Vault (above CUSTOM LOCK) with a brand-blue filled treatment. Other intents keep the classic order.
- **Named presets**: users can save up to 8 named custom schedules (e.g. "Tokyo open", "Crypto weekend") and switch between them from a horizontal chip row inside the CUSTOM editor. Rename via inline input, delete via trash icon (with Alert.confirm; window.confirm fallback on web).
- Persistence: `ironlock.market_custom_presets.v1` in AsyncStorage. Backwards-compat with the v1 single-slot doc — seeded as "My Schedule" on first read.

### Change Mode from Settings (2026-08-23)
- New "WHICH MODE?" section in Settings (`/(tabs)/settings`), placed right below PREMIUM.
- Three chips: Trading / Productivity / Both. Selecting persists to `onboarding.intent` immediately.
- Vault re-orders its CTAs on next focus (uses `useFocusEffect` to reload the intent).
- Enables users who mis-selected during onboarding, or whose focus shifts over time, to flip modes without resetting the whole app.

### Google Play Day Passes (2026-08-23)
- Three one-time CONSUMABLE products on Google Play: `ironlock_1d` (₹12 / $0.25), `ironlock_3d` (₹18 / $0.50), `ironlock_7d` (₹30 / $0.75).
- Backend: `google_play_verify` handles day passes with additive stacking (max(now, existing_end) + duration_days), token-level idempotency, and never downgrades higher tiers (lifetime / active monthly-annual).
- Paywall: "TRY A DAY PASS" section at the top with per-row BUY chips; classic subscription plans sit below an "OR SAVE WITH A PLAN" divider.
- iap.ts: added `ONE_TIME_TIERS` and `CONSUMABLE_TIERS`; `finishPurchase` inspects the productId to decide consume vs acknowledge.
- 7/7 backend pytest cases green: pricing INR/USD, first buy, idempotent replay, additive stacking, monthly no-downgrade, lifetime no-downgrade.

### Day-Pass Countdown, Drag-Reorder, Preset Timezones (2026-08-23)
- **Day-Pass Countdown**: Vault renders "N days · Xh · Ym left" chip while a day1/day3/day7 pass is active. Auto-refreshes every 30s. Warn variant (red border, hourglass icon) fires under 24h remaining. Includes "EXTEND" button → paywall.
- **Long-Press Reorder**: Preset chip row in `/market-lock` now uses `react-native-draggable-flatlist`. Long-press → chip lifts + scales; drag to reorder; release commits new order via `reorderCustomPresets()`. Root now wraps `GestureHandlerRootView`.
- **Preset Timezones**: Each named preset carries an optional IANA `timezone` (e.g. `Asia/Tokyo`). Times are then interpreted in that zone — Tokyo open shows 09:00 JST even if the device is in NYC. New TZ picker modal offers 15 common trader zones. Bundled with `Intl.DateTimeFormat` for TZ-aware math (no moment/luxon needed).

### Extend Pass in One Tap (2026-08-23)
- Countdown chip's "EXTEND" button now opens a bottom-sheet with the 3 day-pass SKUs (+1d $0.25, +3d $0.50, +7d $0.75) — buys directly without a paywall detour.
- Shared purchase helper (`src/lib/day-pass.ts`) reused by both the paywall Day-Pass section and the Vault extend modal.
- After a successful buy, Vault refreshes `premium/status` so the countdown chip updates instantly with the additive days.

### Trading Blocklist — India Brokers Expanded (2026-08-23)
- Fixed Upstox package ID (was `in.upstox.pro`, correct is `in.upstox.app`) — this is why Upstox was slipping through the lock. Legacy IDs kept as fallbacks.
- Added HDFC Sky (`com.cloudtradetech.sky`), Dhan (`com.dhan.live`), Fyers (`com.fyers.trader`), INDmoney (`in.indwealth`), Kotak Neo (`com.kotak.neo`), and Nuvama/Edelweiss (`com.msf.emt.mobile`).
- Domain-level fallbacks added for the Safe Browser + DNS sinkhole: hdfcsky.com, dhan.co, fyers.in, indmoney.com, kotaksecurities.com, nuvamawealth.com, edelweiss.in.
- India brokers now in the preset: Zerodha Kite, Groww, Upstox, Angel One, ICICI Direct, HDFC Securities, HDFC Sky, Dhan, Fyers, INDmoney, 5paisa, Kotak Neo, Nuvama/Edelweiss, Sharekhan, Motilal Oswal, IIFL Markets, Paytm Money.

### Free-Trial First Lock (2026-08-28)
- The moment a user picks their intent on the onboarding intent-picker, the client calls `POST /api/trial/start` which creates a `premium_users` row with `tier="trial"`, `status="active"`, `current_period_end=None`. All premium-gated features (nuclear, unlimited duration, no ads, market-hours presets) are unlocked immediately.
- Consumption is server-authoritative: the `/lock/status` polling endpoint automatically flips `status → "consumed"` when a lock has run for at least `TRIAL_LOCK_CONSUME_SECONDS` (60 by default). Same happens on lock completion.
- Vault shows a "FREE TRIAL · ALL PREMIUM UNLOCKED" chip while active.
- After consumption: Vault reads `premium.trial_consumed && !premium.active` and force-redirects to `/paywall` on next Vault load.
- Paywall's "Continue free" (skip) sets `ironlock.trial_paywall_acknowledged=1` in AsyncStorage — subsequent Vault loads skip the force-redirect but the user is now on the standard free tier (soft-locks only, ads, 1h cap).
- Idempotent — a second `POST /api/trial/start` for a device that already has any entitlement is a no-op.

### Accessibility Guide — Exact Path (2026-08-28)
- The Accessibility guide modal now leads with a visual breadcrumb card ("THE EXACT PATH") showing `Accessibility Services → Installed apps → IronLock → Toggle ON` as a single glanceable row.
- Numbered steps sharpened: Step 2 explicitly covers all OEM variants ("Also called Downloaded apps / Downloaded services / Installed services").
- Primer body on `/permissions.tsx` mirrors the same path so users see it BEFORE tapping GRANT.
- Guide modal is now reachable from the web preview too (moved the NATIVE_AVAILABLE guard below the accessibility short-circuit) so users can preview the flow before committing to a production build.

### Trial Extended to 7 Days (2026-08-28)
- Replaced the "one lock over 60s" consumption model with a fixed **7-day full-premium trial**.
- Server sets `current_period_end = now + 7 days` on trial-start. The existing time-based premium expiry check auto-downgrades the user once the timer runs out — no cron / scheduled job required.
- Removed the `_maybe_consume_trial` per-lock hook — the timer is now purely wall-clock.
- Vault chip is now a **live countdown** ("N days · Xh · Ym left") with a warn variant (< 24h) and an inline UPGRADE button.
- `TRIAL_DURATION_DAYS` is env-tunable (default 7).

## Update — Unified paywall (2026-11-02)
- Replaced the old standalone `/paywall` UI app-wide with the page-6/10 premium plan picker (`ChoosePlanPremium`), so the paywall looks/behaves the same everywhere it opens.
- Subscriptions only: Premium Annual, Premium Monthly, Trader Pro Annual, Trader Pro Monthly. Lifetime Freedom and Day Pass removed.
- Premium Annual/Monthly = trial-first: starts the 7-day free trial; `usePremiumOnboarding.activate()` now falls back to purchasing the selected plan when a trial can't be granted (lapsed/paid subscriber or reinstall fingerprint block). Trader Pro = direct paid Google Play subscription (no trial).
- Backend `GET /api/premium/status` now returns `trial_available` (true only when no premium_users row exists). UI copy (CTA label, card trial line, disclosures) switches on it. Onboarding page 9 CTA also uses `trial_available` instead of `trial_consumed`.
- Preserved from old paywall: freemium-exit dialog (+ web window.confirm fallback), Android back handling, self-heal redirect (now only for top-tier `trader_pro` or after a completed action), Restore Purchases, analytics, interstitial, destination routing.
- Live Google Play prices still drive display via `formattedPrice`; INR values are preview/web fallbacks. Real purchase/trial only testable on an Android Play build.
- Tested: testing_agent iteration_38 — both prior HIGH bugs fixed; all paywall scenarios (new user, active-paid, lapsed, trader_pro, web confirms, regression) pass.

## Update — Apple / iOS in-app purchases via RevenueCat (2026-11-03)
- iOS now sells subscriptions through RevenueCat (StoreKit); Android keeps its existing Google Play Billing flow unchanged.
- Plans on iOS: Premium Monthly/Annual (7-day free trial via Apple introductory offer) + Trader Pro Monthly/Annual (no trial). All map to the single RevenueCat `pro` entitlement; the app derives the tier from the active product.
- Identity: Google sign-in is required before an iOS purchase (RevenueCat logIn with the backend user id). Paywall routes to /signin-method when not signed in.
- Trader Pro trust: after an iOS purchase/restore the client posts the entitlement to new backend POST /api/premium/apple-entitlement, which records it in premium_users so the broker circuit-breaker/kill-switch stays server-enforced. Verified via curl (trader_pro → server tier trader_pro; annual trial → is_trial).
- Files: frontend/src/lib/revenuecat.ts (new), usePremiumOnboarding.ts (iOS purchase/trial + RC prices), app/paywall.tsx (iOS restore + sign-in redirect + App Store copy), src/lib/api.ts (appleEntitlement), src/lib/auth.ts (rcLogout on sign-out), backend/server.py (/premium/apple-entitlement). Keys in frontend/.env; details in /app/memory/revenuecat.md.
- NOT testable in Expo Go / web preview (RevenueCat is a native module). Requires an iOS build; real App Store purchases also need the user to finish store-side setup (ASC API key in RevenueCat + matching ASC subscription products).

## Update — Sign in with Apple (iOS) (2026-11-03)
- Added Sign in with Apple (required by Apple when Google login is offered) alongside Google/Email/Phone on the sign-in chooser. Native AppleAuthenticationButton shows on iOS only (isAvailableAsync); hidden on web/Android.
- Backend POST /api/auth/apple verifies Apple's identity JWT against Apple JWKS (RS256, audience=APPLE_AUDIENCES, issuer appleid.apple.com), keys the user as "apple:<sub>" (same pattern as email "email:<addr>") so all google_sub-keyed queries, device migration and premium gating work unchanged; issues the standard session JWT. /auth/me now reports auth_provider "apple". Name/email saved on first authorization only.
- Config: backend/.env APPLE_AUDIENCES="com.ironlock.app,host.exp.Exponent"; app.json ios.usesAppleSignIn=true; dep expo-apple-authentication ~8.0.8. PyJWT[crypto] already present.
- Files: backend/server.py (auth_apple + globals + /auth/me), frontend src/lib/auth.ts (signInWithApple, isAppleAuthAvailable), src/lib/auth-actions.ts (doApple), app/signin-method.tsx (button). Verified: forged token → 401; lint clean; screen renders.
- Testable only on a real iOS build (Apple sign-in is native). The "Sign in with Apple" capability is added automatically by Expo prebuild via usesAppleSignIn.

## Update — iOS: no freemium + new subscription prices (2026-11-03)
- iOS has NO free tier now: index.tsx always routes a non-subscribed iOS user to /paywall (Android keeps freemium). On iOS the paywall hides "Continue with free version" and the × close, and blocks hardware back until the user starts the 7-day free trial / subscribes (or is already active). The only path in is Start 7-day Free Trial → Apple intro offer.
- New iOS prices set in RevenueCat (USD base + INR):
  - Premium Monthly $9.99 / ₹199 (7-day trial), Annual $99.99 / ₹1999 (7-day trial)
  - Trader Pro Monthly $19.99 / ₹999 (no trial), Annual $199.99 / ₹9999 (no trial)
- rcPrices now returns numeric amount too, so the iOS paywall's price strings AND savings badge use the real App Store prices.
- Android prices (backend PRICING) intentionally UNCHANGED — this request was scoped to the iOS build, so iOS and Android prices now differ. Flagged to user.
- Only verifiable on a real iOS build (RevenueCat native; real App Store prices are set store-side by the user in App Store Connect to match).

## Update — iOS: AdMob removed + Firebase/Apple wiring for new bundle id (2026-11-23)
- Bundle id is com.ironlockus.app (Android package unchanged: com.ironlock.app).
- iOS AdMob fully removed: ads init gated to Android in src/ads/bootstrap.ts; removed iOS AdMob app id + NSUserTrackingUsageDescription from app.json (Android androidAppId kept). Resolves App Store test-AdMob-id + ATT review items.
- Firebase: GoogleService-Info.plist wired via ios.googleServicesFile; analytics plugin set to ios.withoutAdIdSupport=true (IDFA-free Analytics; consistent with no ads/ATT). ios.config.usesNonExemptEncryption=false.
- Google Sign-In iOS: iosUrlScheme updated to new OAuth client com.googleusercontent.apps.1007819390325-ta429d9udb9giet32hkm6s3ba3tmhkis (plist BUNDLE_ID matched com.ironlockus.app). Code uses webClientId only.
- Apple Sign-In token revocation on account deletion (App Store 5.1.1(v)):
  - Frontend auth.ts now sends credential.authorizationCode to /api/auth/apple.
  - Backend: AppleAuthIn.authorization_code; _apple_client_secret() (ES256 .p8), _apple_exchange_code() stores apple_refresh_token at sign-in, _apple_revoke_token() called on /account/delete for apple users; delete endpoint now also deletes the users row and returns apple_revoked. All best-effort/no-op until keys set.
  - Needs secrets (user skipped for now): APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (APPLE_SIGNIN_CLIENT_ID defaults to com.ironlockus.app). Revocation activates automatically once added.
- All native config changes require a fresh build (Publish); not testable in Expo Go.

## Fix — iOS EAS build pod install failure (2026-11-23)
- Symptom: EAS iOS build failed in INSTALL_PODS: "The following Swift pods cannot yet be integrated as static libraries" (FirebaseAuth/AppCheckCore/FirebaseCrashlytics/FirebaseSessions depend on GoogleUtilities/RecaptchaInterop/nanopb which don't define modules) → pod install exit 1.
- Root cause: adding @react-native-firebase/auth (+appcheck/crashlytics/sessions Swift pods) under default CocoaPods static-library linkage; those transitive deps don't define module maps. RNFirebase v25 (CocoaPods flow, Firebase 12.15.0).
- Fix: expo-build-properties → ios.useFrameworks:"static" in app.json. Static frameworks define module maps (resolves Firebase error) and is the official google-mobile-ads Expo guidance for the firebase+use_frameworks case. No Podfile global needed in managed Expo. Android build props untouched.
- iOS AdMob SDK still linked (shared package) but never initialized on iOS (bootstrap gated to Android), so the "no iosAppId" warning is non-fatal.
- Verify on next redeploy's EAS iOS build (pod install must pass).

## Fix 2 — iOS EAS build Xcode archive failure (2026-11-23)
- After useFrameworks:static fixed pod install, Xcode archive failed (RUN_FASTLANE) with:
  "include of non-modular header inside framework module 'RNFBApp...': React/RCTConvert.h (and RCTBridgeModule.h, RCTEventEmitter.h) [-Werror,-Wnon-modular-include-in-framework-module]".
- Root cause: under static frameworks, @react-native-firebase/app ObjC headers #import <React/...> which are non-modular; Clang errors.
- Fix: plugins/with-ironlock-native/index.js now adds withIronLockIosModularHeaders — a withPodfile mod injecting a loop into the existing post_install that sets CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES='YES' on all Pod targets. Idempotent (skips if flag already present).
- Verify on next redeploy's EAS iOS build (archive must pass).

## iOS Firebase static-framework compile fix (chosen: keep Firebase on iOS, fix root cause)
- That next EAS build FAILED again in @react-native-firebase/messaging (RNFBMessagingModule.m):
  "declaration of 'RCTPromiseRejectBlock' must be imported from module 'RNFBApp.RNFBAppModule' before it is required",
  plus missing RCT_EXPORT_MODULE / RCT_EXPORT_METHOD / RCT_EXTERN. The CLANG_ALLOW_NON_MODULAR flag only MASKED the producer-side modularity problem and caused this cascading failure.
- Root cause: with use_frameworks! :linkage => :static, RNFB pods need to be built as static frameworks with proper module maps so React-Core symbols resolve as module imports. Confirmed via react-native-firebase docs + PR invertase#9024.
- FINAL FIX: plugins/with-ironlock-native/index.js now uses withIronLockIosStaticFramework (replaces withIronLockIosModularHeaders). It:
  1. Prepends `$RNFirebaseAsStaticFramework = true` as the first line of the Podfile (defined before use_frameworks!/target).
  2. Strips the old CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES post_install loop if present.
  Idempotent + cleanup verified by unit tests of the transform.
- Android untouched. This is a native iOS change — only verifiable via a fresh EAS iOS build (not Expo Go / web preview). Next step: redeploy and confirm Xcode archive passes.

## iOS build fix (RNFB non-modular headers, Xcode 26 / SDK 54)
- Root cause: Expo SDK 54 + useFrameworks "static" builds RNFB pods as framework modules; React-Core headers are non-modular → -Werror.
- Fix: expo-build-properties `ios.forceStaticLinking: [RNFBApp, RNFBAnalytics, RNFBAuth, RNFBCrashlytics, RNFBMessaging]` (official Expo fix, expo/expo#39607).
- Removed the `$RNFirebaseAsStaticFramework` Podfile mod and all CLANG non-modular workarounds from with-ironlock-native plugin. Android untouched.
