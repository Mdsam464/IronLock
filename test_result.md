#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section

## Current correction — Premium clarity, native-density rendering
- User requests higher-quality/non-hazy paywall screens. Root cause: ~300px full-screen screenshot panels including all static type were being enlarged at phone density.
- All ten runtime panel layouts are now native text/surfaces/vector icons (native notification-phone illustration and SVG confetti), preserving source-inspired composition and established flow. Only the original hero illustration remains raster: isolated, resampled/sharpened to1140×772, no invented detail. Original ten PNG references retained but not used by runtime.
- Main smoke: Review->Premium1..7, hero, benefits, plan selection at390 and comparison320 PASS. Zero bitmap images on plan page6. JS/Python lint clean; no new TS errors (36 pre-existing elsewhere).
- Verified iteration35: all ten native panels, real server-backed success fixture (cleaned), 320/390 layouts with no overflow, native controls, skip/back/persistence, FAQs, retry on hero failure, and 16/16 backend regressions PASS. No backend/auth/purchase/trial/rule behavior changed.
- Main follow-up: six JSX lint errors fixed; yarn lint exits0/no errors (15 existing warnings), no new TS diagnostics. Explicit ARIA states for goal checkboxes/radios and plan tabs/cards verified by live browser toggle assertions. Emulated devicePixelRatio=3 verified; screenshot output remains downsampled390×844, not physical high-density capture. Hero archive checksum matches bundled1140×772 image. `/app/test_reports/iteration_35_followup.json` closes reported defects.


## Current — Step 07 exact-art Premium onboarding (2026-10-25)
### Verified follow-up
- Report `/app/test_reports/iteration_34.json` (agent reused filename): trial API 8/8 and setup regression 8/8 PASS. 390/320 layouts, Review->Premium1..9->Commitment, plans, persistence, FAQs, legal links, native-unavailable guard, edit-only regression passed.
- Main additional checks PASS: real isolated API trial->success10 at390/320, live end date, Start Using->Commitment, explicit aria-checked false->true. Fixture deleted successfully. No fake production success state.
- Asset502 traced by troubleshooter to transient Metro restart. Added and verified image failure->Retry->loaded original artwork; no dead/invisible continuation while image unavailable.
- Default-goals finding rejected as incorrect requirement assumption: user never requested changing existing study+productivity selections. Existing defaults preserved.
- Native notification delivery and Play purchase/restore still require installed Android verification. No app flows silently simulated.
- Final rerun: 16/16 backend tests passed; all ten bundled PNG SHA-256 hashes match managed-storage provenance. Modified files lint clean, no new TypeScript diagnostics (36 pre-existing elsewhere).

```yaml
user_problem_statement: "Insert supplied ten paywall screens with exact artwork after Review your setup and before Commitment. Include free trial, Premium benefits, billing date, renewal price and trial-ending reminders. Preserve remaining onboarding. No clarification questions."
frontend:
  - task: "Ten artwork-based Premium panels at onboarding stage 07"
    implemented: true
    working: true
    priority: "high"
    needs_retesting: false
    file: "frontend/src/screens/premium/, frontend/src/screens/IronLockOnboarding.tsx"
    status_history:
      - agent: "main"
        working: "NA"
        comment: "Original user PNG cropped into ten panels, original art retained. Only inaccurate static prices/dates/legal/feature claims replaced with live native overlays. Plan selection, all back/continue/skip controls, six FAQ answers, legal links, optional subscription/restore existing-paywall detour. Draft internal step 11 maps to visible stage07; review remains internal7/display6, commitment8. Explicit free skip persists premiumChoice=free, no automatic trial grant later. New Android onboarding_7d trial offer, existing 30-day trials unchanged. Preview trial is guarded: explains Android requirement, no fake success. Native local reminders 2d/1d, future-only/dedup/cancel at opt-out, plus Vault reminders/exact dates. Main smoke passed Review->panels1..6."
backend:
  - task: "Seven-day onboarding offer without changing prior trial terms"
    implemented: true
    working: true
    priority: "high"
    needs_retesting: false
    file: "backend/server.py"
    status_history:
      - agent: "main"
        working: "NA"
        comment: "GET /api/trial/offer returns 7-day estimate/no auto-renew. Optional TrialStart.offer=onboarding_7d grants fixed seven days and stamps fixed_trial_days; legacy auto-extension excludes marked rows; fingerprint mirror retains marker; no-card model unchanged. Verify idempotency, refusal without fingerprint, existing active/expired/paid preservation and cross-device ownership."
test_plan:
  current_focus: ["Step07 paywall", "Seven-day trial safeguards", "Navigation/state and native-unavailable guards", "Artwork integrity and 390/320 layouts"]
  test_all: false
agent_communication:
  - agent: "main"
    message: "Use isolated test devices only. No new account/password. See memory/test_credentials.md. Main image screenshot initially captured before image load: wait premium-art-ready and image completion before judging screenshots. Test native-dependent reminders/billing by pure logic/native-call contract fixtures, not actual OS behavior in preview. Read preparation script for pixel-integrity exclusion rectangles. No changes to existing subscription prices, Play receipt handling, native enforcement or auth."
```

## Iterations 28–29 — Active timer artwork + live countdown (2026-10-22)
- Request: exact timer artwork after lock activation, real countdown/percentage/category data and working browser/rules/focus/settings shortcuts. User approved mapping; no fake universal tampering warning.
- Backend: iteration28 ran 24/24 across related suites; iteration29 targeted `/app/backend/tests/test_lock_active_backend.py` 5/5. Isolated test devices only.
- Runtime clock tests: `/app/tests/lock_clock_runtime_spec.ts` passed re-anchor/no double subtraction, zero/progress clamping and real clock-jump threshold assertions.
- Frontend: live image/data at 390×844 and 320×740, rules modal and navigation passed. Main self-test created an isolated browser session through existing /lock-setup and verified actual decreasing countdown and read-only rules.
- HIGH found in iteration28: offline navigation/remount lost the in-memory active snapshot. FIXED: per-device cache in `lock-session-cache.ts` with safe monotonic same-process anchor/conservative cold-process restore. Last verified cache never ends a lock; only server inactive does.
- Iteration29 confirms offline remount, cold reload, retry, clock-event persistence, ~30s resync cadence and zero-with-offline waiting for server all pass. No remaining blockers in requested scope.
- Native Android enforcement and fully native stacked-screen completion effects require physical-device verification; no Kotlin changes in this task. Existing Expo web style deprecation warnings nonblocking.
- Reports: `/app/test_reports/iteration_28.json`, `/app/test_reports/iteration_29.json`.

## Lower welcome exact-art replacement — 2026-10-16
- New `WelcomeLowerArt.tsx` uses original lower screenshot as bundled PNG with accessible native action overlays. Only phone chrome cropped/edges feathered; no redrawn title/icons/button typography.
- PASS: JS/Python lint; both viewport screenshots; image decoded as 291×267.
- PASS: at 390×844 and 320×740, both real action targets >=44px, non-overlapping, within screen; Get started navigates to goals, back works, Sign in navigates to `/signin-method`.
- No backend/integration/auth logic changed; no native lock activated for this visual verification.

## Welcome glossy reference scene — 2026-10-15
- User approved exact-artwork extraction to replace approximate floating app icons/coil/cubes/background. Sources: latest cropped `8e3294309ad76768` PNG and matching original full `67070025c06b363a` PNG from managed customer asset storage.
- Modified: `OnboardingArt.tsx`, `WelcomeComplete.tsx`, bundled `welcome-reference-art.png`; preparation script `scripts/prepare_welcome_art.py`. No backend/auth logic changed.
- Main smoke PASS: 390×844 and 320×740 actual image load (299×240), artwork fits, Get started → goals, Sign in → existing auth route. JS and Python lints passed.
- Needs focused verification: original scene retained (coil, 3 cubes, 4 correct glossy branded icons), no embedded UI/status text, only one functional Skip, foreground buttons unaffected by backdrop. No real lock activation required.
- Iteration 27 completed: exact expected image extraction pixel match; frontend 100% for targeted checks at both sizes; one real Skip; all navigation passed. No application defects. Two nonblocking warnings addressed locally (backdrop pointerEvents style and web-specific JS animation driver).

## Welcome supplied-image correction — 2026-10-15
- `src/screens/onboarding/OnboardingArt.tsx`: replaced welcome-only custom SVG lock with the user's exact bundled PNG (hash verified against latest attachment). Cropped blank exterior margin only.
- PASS: lint; original image fully decoded at 1254×1254; phone screenshots at 390×844 and 320×740; Get started reaches goals; Sign in reaches `/signin-method`.
- No backend/authentication logic or other onboarding screens changed.

## Iterations 25–26 — New ten-screen onboarding (2026-10-15)

```yaml
user_problem_statement: "Replace welcome and nine onboarding screens using provided designs/code; connect persistent rules/goals, native permissions, real lock activation and Vault. Trade limit is self-tracked; fixed first-lock durations only."
backend:
  - task: "Validated device-owner onboarding setup persistence and lock custom domains"
    implemented: true
    working: true
    file: "backend/services/onboarding_setup.py"
    priority: "high"
    needs_retesting: false
    status_history:
      - agent: "testing"
        working: true
        comment: "8/8 API tests passed in both iterations: exact persistence, cross-device 403, validation 422, active lock 409, custom domains in status."
frontend:
  - task: "Ten-screen onboarding, editors, draft/completion persistence, settings and saved plan integration"
    implemented: true
    working: true
    file: "frontend/src/screens/IronLockOnboarding.tsx"
    priority: "high"
    needs_retesting: false
    status_history:
      - agent: "testing"
        working: false
        comment: "Iteration25: permission Sheet offscreen; downstream test blocked."
      - agent: "main"
        working: true
        comment: "Fixed Sheet with explicit viewport + absoluteFill/fade, added animation readiness marker, replaced disabled parent rows that prevented Review Edit. Main self-test traversed all 10 screens to Vault; no fake native grants or lock activation."
      - agent: "testing"
        working: true
        comment: "Iteration26: 390x844/320x740, edit round trips, HH:MM validation/weekends, trading/focus branches, draft reload, completion/root, settings save, manual log/undo persistence, unsupported web guards all passed."
  - task: "Android OS permission/enforcement verification"
    implemented: true
    working: "NA"
    priority: "high"
    needs_retesting: true
    status_history:
      - agent: "main"
        working: "NA"
        comment: "Requires rebuilt Android binary and physical/OEM testing. No native success simulated in web. Kotlin accessibility fallback now fail-closed."
metadata:
  test_sequence: 26
  reports: ["/app/test_reports/iteration_25.json", "/app/test_reports/iteration_26.json"]
```

## Settings screenshot 1D refinement — 2026-10-12
- Files: `frontend/app/(tabs)/settings.tsx`, `frontend/src/components/SettingsDetailRows.tsx`.
- Scope: visual-only Push Debug, Mixpanel Debug, Support icons/cards/typography/chevrons/footer; existing notification and privacy switches unchanged (not shown in attached crop).
- PASS: JavaScript/TypeScript lint on both modified files.
- PASS: external Expo preview screenshots at 390x844 and 320x740; no horizontal overflow on updated rows; six action touch targets >=44px.
- PASS: Check FCM registration expands diagnostics; Suggestions & feedback navigates to `/feedback`.
- Native FCM registration, mail clients and store review require a device; no changes to these integrations. Live Mixpanel delivery not re-tested in this visual-only pass.
- No issues found in the targeted visual/interaction smoke tests. Exact visual acceptance remains with the user.

## Bug Report — Admin Dashboard row not showing on Settings (2026-08-10)

**User complaint:** "There is no option of Support or admin dashboard on settings page of the app even after logging in with md.salman.fb73@gmail.com"

**Root cause diagnosis:**
1. Admin dashboard row was buried at the top of the SUPPORT section, which is at the BOTTOM of Settings — easy to miss / not scrolled to.
2. `whoami` check depended on `useEffect([session])` — sometimes missed the moment the user signed in because session state was already populated before the effect first ran.
3. `whoami` was NOT re-fetched on screen focus or after successful sign-in.

**Fix applied (files touched: `/app/frontend/app/(tabs)/settings.tsx`):**
1. New dedicated **OWNER section** at the TOP of Settings (right after PREMIUM), only visible when `isAdmin=true`. Contains the "Admin Dashboard" row.
2. Removed the duplicate Admin dashboard row from the SUPPORT section (single source of truth).
3. New helper `refreshAdminStatus()` re-fetched on:
   - `useEffect([session])` — session change
   - Every `load()` call inside `useFocusEffect` — screen focus
   - Immediately after `signInWithGoogle()` success
4. Backend `_is_admin()` + `ADMIN_EMAILS=md.salman.fb73@gmail.com,contactus@touchstonelabs.ai` already validated via curl to work correctly.

**What to test:**
- Anonymous user hits `/api/admin/whoami` → `{is_admin: false, email: null}` (200 OK)
- Admin JWT (email on allowlist) hits `/api/admin/whoami` → `{is_admin: true, email: "..."}` (200 OK)
- Non-admin authenticated JWT → `{is_admin: false}`
- `/api/admin/version-gate` GET/POST with admin JWT → 200 OK
- `/api/admin/version-gate` GET without JWT → 401
- `/api/admin/business-metrics` with admin JWT → 200 with expected shape
- Frontend Settings screen renders the OWNER section only when the whoami mock returns is_admin=true (can be tested by intercepting network or setting ADMIN_EMAILS to a known-signed-in user's email)

Testing focus should be **backend endpoints + settings render logic**. Real-device Google Sign-In cannot be exercised on preview, so please use JWT minting for admin flows.

#====================================================================================================
---

## Iteration 16 — Email OTP Authentication (backend)

**Task:** Test new email OTP sign-in endpoints (`POST /api/auth/email/request-otp` and `/verify-otp`) plus device-merge and non-regression on `/auth/google` + `/auth/me`.

**Test file:** `/app/backend/tests/test_email_otp_auth.py`
**JUnit report:** `/app/test_reports/pytest/iter16_email_otp.xml`
**Result:** **12/12 passing** against live preview URL.

### Verified flows

| # | Flow | Result |
|---|------|--------|
| 1 | `request-otp` happy path — 200 with `{ok, email, expires_in=600, cooldown_sec=60}`; inserts `email_otps` doc with `otp_hash`, `expires_at`, `attempts=0`, `last_sent_at` | PASS |
| 2 | `request-otp` invalid email ("not-an-email") → 400 "Please enter a valid email address" | PASS |
| 3 | `request-otp` two rapid requests → second returns 429 "Please wait Xs..." | PASS |
| 4 | `verify-otp` no active code → 400 "No active code for this email..." | PASS |
| 5 | `verify-otp` malformed OTP ("12") → 400 "Enter the 6-digit code" | PASS |
| 6 | `verify-otp` wrong OTP decrements — "4/3/2/1/0 attempts left", 6th → 429 "Too many failed attempts. Request a new code." and doc deleted | PASS |
| 7 | Happy path (`email=happy@ironlock.dev`, seeded OTP via pymongo) → 200 with `access_token`, `token_type=bearer`, `user.google_sub="email:happy@ironlock.dev"`, `auth_provider="email"`, `migration` dict; OTP doc deleted | PASS |
| 8 | JWT sanity — `GET /api/auth/me` with Bearer → 200 with `email`, `google_sub`, `auth_provider="email"` | PASS |
| 9 | Device merge — pre-registered `test-happy-device` gets `google_sub="email:happy@ironlock.dev"` and `linked_at` after verify | PASS |
| 10 | Idempotency — second happy-path with fresh OTP for same email returns SAME `user_id`, no duplicate users doc | PASS |
| 11 | `/auth/google` still rejects invalid ID tokens with 401 (schema/shape unchanged) | PASS |
| 12 | `/auth/me` without Bearer → 401 | PASS |

### Notes
- **Real Emergent Resend transport was exercised** using `delivered@resend.dev` (Resend's sink address). Resend rejects fabricated domains like `@ironlock.dev` with 422 "Undeliverable recipient" and the backend correctly bubbles that up as 502. This is expected/documented behaviour — not a bug.
- For deterministic OTP verification we injected the OTP directly into Mongo with `otp_hash = sha256("{otp}|{email}|{IRONLOCK_JWT_SECRET}")` — matches the server's `_hash_otp()` exactly.
- Users of the new email flow are stored with the namespaced sub `google_sub = "email:<lowercase_email>"` on the `users` collection AND on migrated docs (devices/premium_users/lock_sessions/focus_stats). This is intentional per the code comments and preserves the google_sub-keyed queries elsewhere in the codebase.

### Minor code-review observations (non-blocking)
- `server.py:630` — the local `doc = {**doc, ...}` mutation on hourly-window rollover is dead code; the actual reset is already applied via the `$set` payload below. Suggest cleaning up for clarity.
- `verify-otp` deletes the OTP doc **before** issuing the JWT. If the users upsert throws mid-flight the OTP is lost, but the client can just request another. Acceptable given single-use semantics.
- All test data is cleaned up in fixture teardown; no state leaks between runs.

### Action items
None — feature works as designed and the Email OTP flow is production-ready from a backend standpoint.

---

## Iteration 17 — Feedback endpoint (POST /api/feedback)

**Test file**: `/app/backend/tests/test_feedback.py`
**JUnit XML**: `/app/test_reports/pytest/iter17_feedback.xml`
**Result**: **9/9 PASS**

| # | Case | Result |
|---|------|--------|
| 1 | Happy path — `{device_id:"test-fb-happy", category:"suggestion", message:"Please add dark mode", contact_email:"user@example.com", app_version:"1.0.0", platform:"android"}` → 200 `{ok:true, id:<uuid>}`; Mongo doc has all fields + `status="new"` + `created_at` (datetime) | PASS |
| 2 | Invalid category `"spam"` → 400 with detail listing all four valid categories (`bug`, `other`, `praise`, `suggestion`) | PASS |
| 3 | Empty `device_id` → 400 `"device_id is required"` | PASS |
| 4 | Message `"hi"` (2 chars) → 400 min-length message | PASS |
| 5 | Message 4001 chars → 400 max-length message | PASS |
| 6 | `contact_email:"not-an-email"` → 400 `"Invalid contact email"` | PASS |
| 7 | Same `device_id` twice within 30s → second call 429 with "slow down / try again" detail | PASS |
| 8 | Two DIFFERENT `device_id`s within same 30s window → both 200 (cooldown is per-device) | PASS |
| 9 | With Bearer JWT (minted from `IRONLOCK_JWT_SECRET`, user pre-seeded in Mongo) → feedback doc has `user_id`, `user_google_sub`, `user_email` populated | PASS |
| 10 | Teardown — every inserted `feedback` doc + seeded users row deleted (verified via post-run count = 0) | PASS |

### Notes
- Tests track every `device_id` they submit under and delete matching `feedback` docs both after each test AND on module teardown. Also deletes the single test users row (`authuser@ironlock.dev`).
- JWT for the auth-attachment test is minted locally using the real `IRONLOCK_JWT_SECRET` with `iss="ironlock"`, `aud="ironlock-app"`, `typ="user"` — matches `_decode_bearer()`'s enforcement.
- No production data touched. Post-run Mongo scan: `feedback` docs matching `test-fb-*` = 0.

### Minor observation (non-blocking)
- `server.py` is now well over 4000 lines. Consider splitting into per-feature routers before more endpoints land. Not iter17-blocking.

### Action items
None — feature works exactly as specified.

---

## Iteration 19 — Trading Streak Widget & Custom Market Hours (2026-08-23)

**Task:** Two Vault features requested by the user:
1. New backend endpoint `GET /api/lock/streak?device_id=…&tz_offset_minutes=…` returning `{clean_sessions_week, clean_sessions_today, current_streak_days, server_time}`. A "clean session" = a `lock_sessions` doc with `status="completed"` (the countdown fully expired).
2. "Custom Market Hours" in the market-lock UI — user picks arbitrary open/close times (24h format) and toggles 7-day weekend inclusion, backed by a new `custom` region in `market-hours.ts` with persistence via AsyncStorage.
3. Trading Streak Widget on the Vault (`app/(tabs)/index.tsx`) — a compact chip showing "N clean sessions this week" and a fire-emoji day streak, gated to only render once the user has ≥1 clean session this week (avoids Day-1 empty state).

**Backend changes:** `server.py` +90 lines — new endpoint after `/lock/extend`. Uses aggregate on `lock_sessions` with `completed_at ≥ now-7d` and buckets by device-local day using the client-supplied `tz_offset_minutes`.

**Frontend changes:**
- `src/lib/market-hours.ts` — added `"custom"` variant, `CustomHours` type, `loadCustomHours/saveCustomHours` helpers, `getRegionInfo()` async resolver, overnight-schedule + weekend handling in `computeMarketWindow`.
- `app/market-lock.tsx` — CUSTOM chip, inline `TimeField` (24h numeric inputs), weekend switch.
- `src/lib/api.ts` — `api.lockStreak(device_id, tz_offset_minutes)` method.
- `app/(tabs)/index.tsx` — Trading Streak card between the bento stats and the quote.

**Manual smoke test (2026-08-23):**
- Backend: seeded `test-device-streak` with 5 completed sessions across 4 unique days. `GET /api/lock/streak?device_id=test-device-streak&tz_offset_minutes=0` → `{clean_sessions_week:5, clean_sessions_today:2, current_streak_days:3, ...}`. Cleaned up.
- Frontend web preview: `/market-lock` renders CUSTOM chip, tapping shows editor. Weekend toggle + duration recompute live.

**What still needs testing:**
- Backend: verify `/api/lock/streak` respects `require_device_owner` auth, computes correct buckets across positive AND negative `tz_offset_minutes`, and handles the "streak of 1 with no session today" grace case.
- Frontend: verify CUSTOM chip appears alongside US/INDIA/UK/EU, the TimeField clamps to 00–23 / 00–59 on blur, weekend switch persists across app relaunches, streak card is hidden on `clean_sessions_week=0`.


---

## Iteration 20 — Trader Vault Reorder + Named Custom Presets (2026-08-23)

**Task 1 — Trader Vault Reorder:** When `onboarding.intent === "trading"`, promote the Market-Hours seal CTA to be the FIRST primary action on the Vault (above CUSTOM LOCK and above JIT). Uses a brand-blue filled treatment vs the neutral chip for other intents.

**Task 2 — Named Custom Presets:** Traders can save multiple named custom schedules (e.g. "Tokyo open", "Crypto weekend") and switch between them via a horizontal chip row inside the CUSTOM editor. Rename via inline TextInput, delete via trash icon (soft-guarded by an Alert.confirm and a min-of-1 rule). Backed by `ironlock.market_custom_presets.v1` in AsyncStorage. Backwards-compat with the v1 single-slot `ironlock.market_custom_hours.v1` (seeded as "My Schedule" on first read).

**Changes:**
- `src/lib/market-hours.ts`: added `CustomPreset` type, `loadCustomPresets`, `createCustomPreset`, `renameCustomPreset`, `deleteCustomPreset`, `setActiveCustomPreset`, `presetToRegionInfo`, `MAX_CUSTOM_PRESETS=8`. `loadCustomHours` / `saveCustomHours` now bridge to the multi-preset bundle for legacy compatibility.
- `app/market-lock.tsx`: preset chip row + inline "+ NEW", name TextInput, trash icon; state rewired to `presets[] + activeId`.
- `app/(tabs)/index.tsx`: reads `intent` from onboarding store; conditionally reorders CTAs. Trader-mode uses a bold filled market-hours button.

**Manual smoke test (2026-08-23, Playwright web):**
- Preset creation: renamed "My Schedule" → "Tokyo open" (09:00–15:00), added "Crypto weekend" (00:00–23:59, weekends ON) → status card correctly shows "MARKET OPEN · 18h 16m".
- Persistence: reloaded the page, both presets survived with correct times + weekend flag.
- Vault reorder: with `intent="trading"`, the blue "SEAL FOR MARKET HOURS" card sits above CUSTOM LOCK. With `intent="productivity"`, classic order restored.

**What still needs testing:**
- Test edge cases of the preset lifecycle: adding until `MAX_CUSTOM_PRESETS=8` limit (should Alert), deleting from 2→1 (delete button disappears), renaming to empty string (should keep old name).
- Verify `intent` state is honored in useFocusEffect refetch (i.e. changing intent in Settings would live-update the Vault ordering — currently only re-reads on screen focus).


---

## Iteration 21 — Google Play Day-Pass Products (2026-08-23)

**Task:** Wire up 3 one-time consumable products the user created in Play Console:
- `ironlock_1d` — ₹12 / $0.25 — 1-day full premium access
- `ironlock_3d` — ₹18 / $0.50 — 3-day full premium access
- `ironlock_7d` — ₹30 / $0.75 — 7-day full premium access

**Backend (`server.py`):**
- `PRICING` extended with 3 new tiers (`day1`, `day3`, `day7`) each carrying `duration_days` and an `is_pass: True` marker. `DAY_PASS_TIERS` set derives from this.
- `google_play_verify` now special-cases day-pass tiers:
  * Idempotency: if a `premium_orders` doc already exists with the same `(device_id, purchase_token)` and `status="active"`, we return the existing entitlement instead of stacking bonus days.
  * `current_period_end = max(now, existing_end) + duration_days` — stacks additively so users who buy a second pass mid-way through the first one get the days appended.
  * Never downgrades a `lifetime` account. If existing tier is `monthly`/`annual` and still active, we keep that higher tier while still adding the day-pass days.
- `/premium/pricing` now returns a `day_passes: [...]` array alongside `plans`.

**Frontend (`iap.ts`, `paywall.tsx`, `api.ts`):**
- `PRODUCT_IDS` now includes `day1/day3/day7`. New helper `tierFromProductId()` + `ONE_TIME_TIERS` / `CONSUMABLE_TIERS` sets.
- `purchaseTier` uses `isOneTime(tier)` (was `tier !== "lifetime"`) to decide subscription vs inapp.
- `finishPurchase(raw, { productId })` now inspects the product ID to decide whether to consume (day passes) or acknowledge as non-consumable (lifetime, subs).
- `fetchLivePrices` queries all inapp SKUs including passes.
- Paywall UI: new "TRY A DAY PASS" section at the top with 3 tap-to-buy rows, an "OR SAVE WITH A PLAN" divider, and per-row loading states.
- `restorePurchases` reverse-lookup now maps day-pass product IDs back to their tier keys for correct analytics.

**Manual smoke test (2026-08-23):**
- `GET /api/premium/pricing?currency=inr` returned the `day_passes` array with correct labels + minor amounts (1200/1800/3000 paise).
- Playwright web preview: paywall renders 3 day-pass rows above the plans; `paywall-day-pass-day1/3/7` testIDs all present.
- Backend restarted cleanly.

**What still needs testing:**
- Backend: verify the day-pass verify path with mocked `verify_google_play` (skip if the tests can't mock the Google API — the unit-level idempotency check is what we care about).
- Frontend: verify tapping a day-pass row triggers the purchase flow (will fail in web preview since Play Billing is native-only; that's expected).
- Cannot fully verify on native without a signed EAS build; user must redeploy.


---

## Iteration 31 — Smart Trading Lock (2026-10-24)

```yaml
user_problem_statement: "Smart Trading Lock: block trading apps/websites (Zerodha, Groww, Upstox, Robinhood, etc.); lock selected apps during user-defined trading windows; block access after a set number of trades (lock for rest of day); strict mode preventing casual overrides. User chose: trade-limit -> lock apps for rest of the day; NO cooling-off; strict mode = no casual overrides at all; trading window = one-tap seal until close."
frontend:
  - task: "Smart Trading Lock hub + trade-limit lock + strict mode + window seal"
    implemented: true
    working: "NA"
    file: "frontend/app/smart-trading-lock.tsx, frontend/src/lib/smart-trading.ts, frontend/app/lock-setup.tsx, frontend/app/(tabs)/index.tsx, frontend/app/my-plan.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - agent: "main"
        working: "NA"
        comment: "New hub screen /smart-trading-lock. Config persisted in AsyncStorage (ironlock.smart_trading.v1): brokers, blockSites, dailyTradeLimit, strictMode. Trade count shares existing ironlock.trade-goal.<date> key with my-plan. Reaching the daily limit prompts + enables a 'Lock trading apps for the day' (seconds-until-local-midnight). Trading window shows live market status (reuses market-hours) with 'Seal until close'. Both seal + rest-of-day route into /lock-setup with preset=smart_trading (trading category preselected) + custom broker packages/domains + custom header title. Strict mode: toggle on is instant; turning off needs a 2.5s press-and-hold; while ON you cannot remove brokers, raise the limit, or disable site-blocking (Alerts; no-op on web). Vault trader card now opens the hub; my-plan has a link. lock-setup now accepts packages/domains/title params and merges into lockStart custom_block_packages/custom_block_domains + native engagement. Smoke-tested on web preview: hub renders, limit-reached box + lock button appear, strict toggle shows ON pill + hold button, seal routes to lock-setup titled MARKET HOURS LOCK with trading preset. Needs full flow retest."
backend:
  - task: "lock/start accepts custom broker packages + domains (no code change)"
    implemented: true
    working: "NA"
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - agent: "main"
        working: "NA"
        comment: "No backend change required — LockStart already accepts custom_block_packages and custom_block_domains (max_length=300). Smart Trading Lock passes the selected broker package ids + domains through the existing /lock/start flow. Please confirm a lock started with non-empty custom_block_packages/domains persists and is returned in /lock/status."
metadata:
  test_sequence: 31
test_plan:
  current_focus:
    - "Smart Trading Lock hub + trade-limit lock + strict mode + window seal"
  test_all: false
  test_priority: "high_first"
agent_communication:
  - agent: "main"
    message: "Implemented Smart Trading Lock. Please test FRONTEND flows on web preview at /smart-trading-lock: (1) trade-limit stepper (minus works; plus blocked when strict ON), (2) Log a trade / Undo updates count and reaching limit shows the red 'Limit reached' box with 'LOCK TRADING APPS FOR THE DAY', (3) tapping that + 'Seal until close' both navigate to /lock-setup with the trading category preselected and the correct header title (TRADE LIMIT LOCK / MARKET HOURS LOCK) and the duration prefilled, (4) broker checkboxes toggle, (5) 'Also block broker websites' switch, (6) Strict Mode: turning ON shows the ON pill + hold-to-disable button; the 2.5s press-and-hold turns it back OFF. Also light backend check: a /lock/start with non-empty custom_block_packages + custom_block_domains succeeds and those arrays come back in /lock/status (use an isolated device id, register first for a token). Native app blocking itself only runs in the Android build — do not attempt to verify real blocking in preview."
```

### Iteration 31 — fixes after testing (2026-10-24, main)
- HIGH (free users couldn't start the lock): lock-setup.tsx now shows a "LONGER THAN THE FREE LIMIT" notice + GET PREMIUM button (testID free-cap-notice / free-cap-premium) whenever the routed duration exceeds the free soft-lock cap. Verified via screenshot — notice + working paywall CTA render.
- MEDIUM: corrected broker package ids in smart-trading.ts — Angel One com.msf.angelbroking -> com.msf.angelmobile; Webull com.webull.global -> org.dayup.stocks.
- MEDIUM: hub now seeds brokers + daily limit from onboarding setup on first run (ensureSmartConfig).
- LOW: Strict Mode now also blocks Undo (undo-trade disabled + guarded) so the count can't be dropped back under the limit.
- Not changed (accepted minor): my-plan still reads the onboarding limit (now matches hub seed initially); no separate non-trader Vault entry (hub reachable via My Goals & Rules for trading-goal users).

---

## Iteration 32 — Impulse Break Timer (2026-10-24)

```yaml
user_problem_statement: "Impulse Break Timer: when a user attempts to access a blocked trading app, show an intentional interruption screen with a 60s/5min/15min countdown, breathing animation, grounding prompts, a reflection question ('Am I following my plan or chasing a loss?'), and a reminder of the user's own trading rules. Configurable; NOT marketed as a guaranteed way to prevent losses. User choices: default 60s; after the countdown offer 'Open anyway' EXCEPT during Strict Mode or an active lock."
frontend:
  - task: "Impulse Break screen + config + Safe Browser trigger + on-demand launchers"
    implemented: true
    working: "NA"
    file: "frontend/src/components/ImpulseBreak.tsx, frontend/app/impulse-break.tsx, frontend/src/lib/smart-trading.ts, frontend/app/smart-trading-lock.tsx, frontend/src/components/SafeBrowserScreen.tsx, frontend/app/lock-active.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - agent: "main"
        working: "NA"
        comment: "New reusable ImpulseBreak component (breathing circle animation, live MM:SS countdown, rotating grounding prompts, a random reflection question, the user's own rules, honest disclaimer). Route /impulse-break wraps it: reads config (impulseSeconds default 60 / 300 / 900, impulseBreathing, impulsePrompts from smart-trading config), builds rule reminders, and decides 'Open anyway' availability — shown only when NO active lock (api.lockStatus) and Strict Mode is OFF; otherwise a reason note (lock/strict/browser). Route accepts ?seconds=&source=&site=. Smart Trading Lock hub has a new IMPULSE BREAK section: duration chips (testID impulse-dur-60/300/900), breathing + prompts switches, and 'Take an impulse break now' (testID take-impulse-break). Safe Browser now routes a blocked TRADING site (category trading or a broker domain) through ImpulseBreak first (canOpenAnyway=false, blockReason=browser); 'return' then shows the standard blocked page; going home resets so the next visit pauses again. Active-lock screen has a 'Take an impulse break' TextAction (testID active-lock-impulse-break) — during a lock Open-anyway is correctly suppressed. Verified via screenshots: screen renders fully, countdown reaches 0:00 -> 'I'M GOOD — RETURN TO FOCUS' + 'Open anyway' (on-demand, no lock, not strict). Needs full flow + gating + browser-trigger retest."
metadata:
  test_sequence: 32
test_plan:
  current_focus:
    - "Impulse Break screen + config + Safe Browser trigger + on-demand launchers"
  test_all: false
  test_priority: "high_first"
agent_communication:
  - agent: "main"
    message: "No backend changes this iteration — FRONTEND ONLY. Please test on web preview: (1) /impulse-break?source=ondemand&seconds=3 renders breathing circle + countdown (testID impulse-countdown), reflection question (impulse-question), grounding prompt (impulse-prompt), YOUR RULES (impulse-rules), disclaimer; before the timer ends the wait note shows and NO action buttons; after ~3s the done state shows 'I'M GOOD — RETURN TO FOCUS' (impulse-return) and 'Open anyway' (impulse-open-anyway). (2) Smart Trading Lock hub /smart-trading-lock IMPULSE BREAK section: duration chips select (impulse-dur-60/300/900 persist), breathing/prompts switches toggle, 'Take an impulse break now' (take-impulse-break) opens the break. (3) GATING: turn Strict Mode ON in the hub, then open the break on-demand -> after the countdown 'Open anyway' must be ABSENT and a note 'Strict Mode is on' (impulse-block-note) shows instead. (4) Safe Browser: it always blocks trading sites; when you navigate to a broker site (e.g. type 'robinhood.com') the Impulse Break overlay should appear FIRST (testID impulse-break) before the blocked page; in the browser Open-anyway is never offered (blockReason browser). NOTE: the native per-app-launch trigger only runs in the installed Android build — do NOT try to verify real OS blocking in preview. Use seconds=3 via the route param to keep waits short."
```

### Iteration 32 — fixes after testing (2026-10-24, main)
- Safe Browser: added key={visibleBlocked.url} so switching between trading sites restarts the Impulse overlay countdown (SafeBrowserScreen.tsx).
- impulse-break.tsx: fail CLOSED on lock-status error — if the active-lock check throws, assume locked and suppress 'Open anyway' (important for the native deep-link path).
- ImpulseBreak.tsx: breathing rings now have visible borders on the light background; animation uses useNativeDriver only on native (removes the web console warning).
- Hub: impulse duration chips bumped to a 44px touch target.
- Left as-is (documented): 'Open anyway' only dismisses on-demand (native blocker hook that actually re-opens the app is a future device-build task); Safe Browser rule list omits the trading-window line (minor).

---

## Iteration 33 — Native broker-app Impulse trigger (2026-10-24)

```yaml
user_problem_statement: "Native App Trigger: make the Impulse Break pop up automatically when the user opens a sealed broker app on their phone, not just in the Safe Browser."
frontend:
  - task: "Native per-app impulse gate wiring (config toggle + bridge + deep-link ack)"
    implemented: true
    working: "NA"
    file: "frontend/plugins/with-ironlock-native/native/IronLockAccessibilityService.kt, frontend/plugins/with-ironlock-native/native/IronLockNativeModule.kt, frontend/src/lib/native-bridge.ts, frontend/src/lib/smart-trading.ts, frontend/app/smart-trading-lock.tsx, frontend/app/impulse-break.tsx"
    stuck_count: 0
    working: "NA"
    priority: "medium"
    needs_retesting: false
    status_history:
      - agent: "main"
        working: "NA"
        comment: "NATIVE-BUILD ONLY feature — cannot be verified in Expo Go / web preview. Kotlin: IronLockAccessibilityService.onAccessibilityEvent restructured so the impulse gate runs when NO lock is active (hard-block path unchanged during a lock); when a foregrounded package is in SharedPreferences 'impulse_apps' it deep-links ironlock://impulse-break?source=native&open=1&site=<pkg> (with a 90s grace window + 3s debounce to avoid loops). New native-module methods setImpulseApps(packages) and allowImpulseApp(pkg, graceSeconds) (sets grace + relaunches the broker). JS: native-bridge gained both methods (+ no-op stubs for preview); SmartTradingConfig gained impulseGuardApps (default true); hub syncs native.setImpulseApps(guard? apps: []) on load and every change and exposes a 'Pause when I open a broker app' toggle (testID impulse-guard-switch); impulse-break screen 'Open anyway' for source=native calls native.allowImpulseApp then dismisses. JS lints clean; hub + toggle smoke-tested in preview (native calls are no-op stubs there). Real per-app triggering must be validated on a signed Android build with Accessibility enabled."
metadata:
  test_sequence: 33
test_plan:
  current_focus: []
  test_all: false
  test_priority: "high_first"
agent_communication:
  - agent: "main"
    message: "Iteration 33 is a NATIVE Android feature (Kotlin accessibility service + native module). It CANNOT be tested in web preview or Expo Go — do not attempt automated testing of the per-app trigger. JS wiring lints clean and the new hub toggle renders/toggles without crashing (native bridge is a no-op stub in preview). Requires a fresh signed Android build with the Accessibility service enabled to validate end-to-end."

---

## Iteration 34 — Personal Trading Limits / Daily Trading Plan (2026-10-24)

```yaml
user_problem_statement: "Personal Trading Limits: set limits before the day (max trades/day, max time in trading apps, defined trading hours, personal stop-trading time); show a clear daily status like '2 of 3 planned trading sessions used'. Enforce from app usage + user input initially. User choices: count sessions by manual start/stop AND measure real broker-app time automatically on Android; when a limit is reached, offer to lock trading apps for the rest of the day."
frontend:
  - task: "Daily Trading Plan screen (status dashboard, sessions, time budget, stop-time, enforcement)"
    implemented: true
    working: "NA"
    file: "frontend/app/daily-trading-plan.tsx, frontend/src/lib/daily-plan.ts, frontend/src/lib/smart-trading.ts, frontend/app/(tabs)/index.tsx, frontend/app/smart-trading-lock.tsx, frontend/src/lib/native-bridge.ts"
    stuck_count: 0
    working: "NA"
    priority: "high"
    needs_retesting: true
    status_history:
      - agent: "main"
        working: "NA"
        comment: "New /daily-trading-plan screen. Config added to smart-trading store: plannedSessions (1-10, default 3), timeBudgetMin (0/30/60/90/120/180, default 60), stopTime ('HH:MM' or null). daily-plan.ts holds per-day session state (ironlock.plan.sessions/activeStart/accumMs.<date>) + helpers. Status dashboard rows (testIDs status-sessions/status-trades/status-time/status-hours/status-stop) with progress bars. Session control: testID session-toggle starts (increments sessions, starts timer) / ends a session. Limits editing: planned sessions stepper (sessions-minus/plus), time-budget chips (budget-0..budget-180), stop-time switch (stop-time-switch) + hour/min steppers (stop-h-minus/plus, stop-m-minus/plus). When any limit is reached (trades>=limit, sessions>=planned, time>=budget, now>=stop-time) a red banner (plan-reached-box) + LOCK TRADING APPS FOR THE DAY (plan-lock-day) routes into /lock-setup preset=smart_trading with broker packages/domains, title DAILY LIMIT LOCK, seconds-to-midnight. Reaching sessions via start-session also shows a lock prompt. Time-in-apps uses real Android broker-app usage (native getTradingAppUsageMs + existing isUsageStatsGranted/openUsageAccessSettings; grant-usage-access row) and falls back to the in-app session timer in preview. Vault trader card daily-trading-plan-button + hub link open-daily-plan. JS lints clean; smoke-tested in preview: dashboard renders, session start increments '1 of 3 used' and shows End, limits render."
metadata:
  test_sequence: 34
test_plan:
  current_focus:
    - "Daily Trading Plan screen (status dashboard, sessions, time budget, stop-time, enforcement)"
  test_all: false
  test_priority: "high_first"
agent_communication:
  - agent: "main"
    message: "FRONTEND ONLY (no backend change; /lock/start already supports custom packages). Test on web preview at /daily-trading-plan: (1) Today's Status rows render (sessions X of N, trades, time in apps, trading hours, and stop-time row only when enabled). (2) session-toggle: Start increments the sessions status (status-sessions) and switches to 'End'; End stops it. (3) Limits persist across reload: planned-sessions stepper (sessions-minus/sessions-plus), time budget chips (budget-30/budget-60/... and budget-0 = Off hides the time row), stop-time switch (stop-time-switch) reveals steppers (stop-h-plus etc.) and the status-stop row appears. (4) ENFORCEMENT: set planned sessions to 1 (sessions-minus) then Start a session -> a lock prompt appears (Alert is a no-op on web, but the red banner plan-reached-box + plan-lock-day button must show because sessions used >= planned); tapping plan-lock-day navigates to /lock-setup titled 'DAILY LIMIT LOCK' with the trading category preselected. (5) Links: open-daily-plan (from /smart-trading-lock) and the Vault card daily-trading-plan-button reach the screen; link-smart-lock and link-market navigate out. NOTE: real broker-app time measurement + the grant-usage-access row are Android-build-only; in preview the time row shows 'session timer' source — do not try to verify real usage stats."

### Iteration 34 — fixes after testing (2026-10-24, main)
- MEDIUM: added passive lock offers — crossing the time budget or the stop-trading time now also fires the "Lock for the day" prompt (useEffect on timeExceeded / passedStop, de-duped via ref), not just the banner. (Sessions already prompt on Start; trades prompt where logged in the hub.)
- LOW: stop-time minute stepper now carries the hour on wrap (3:00 − 15m = 2:45 PM) — verified.
- LOW: Trading-hours status row no longer shows red while the market is open (informational, ok=true).
- LOW: plan screen link rows bumped to a 44px touch target.
- Not changed (by design / consistent with iter 31): free users see the lock-setup free-cap notice + GET PREMIUM for a rest-of-day lock (duration exceeds the 60-min free cap); starting sessions past the plan is allowed but surfaces the reached banner.

### Deployment build fix (2026-10-24, main)
- Android EAS build failed at :app:compileReleaseKotlin — "Unresolved reference 'INTERVAL_DAY'" in IronLockNativeModule.kt:434 (getTradingAppUsageMs, added in iteration 34).
- Root cause: used the wrong Android constant. Fixed UsageStatsManager.INTERVAL_DAY -> UsageStatsManager.INTERVAL_DAILY (the correct name, already used by the existing getUsageStats in the same file). No other INTERVAL_DAY references remain.
- deployment_agent re-check: compilation_passed true; remaining findings (iOS GoogleService-Info.plist, Apple Sign-In, sensitive Android permissions) are PRE-EXISTING store/iOS-config items unrelated to this Android build failure and were not changed (permissions are core to the app; iOS plist is a user-supplied credential).
