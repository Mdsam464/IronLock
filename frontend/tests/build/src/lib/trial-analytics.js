"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.trackTrialLifecycle = trackTrialLifecycle;
exports.resetTrialLifecycleDedup = resetTrialLifecycleDedup;
/**
 * Trial-lifecycle analytics.
 *
 * Fires GA4 + Mixpanel events + user properties so both dashboards can
 * answer: "How many users are currently in a trial? Who converted?
 * Who let it expire? Who's approaching the 7-day / 3-day nudge window?"
 *
 * Design decisions (locked in by product):
 *   1. FRONTEND-ONLY. Every event fires from the client on cold-start
 *      after we poll /api/premium/status. No backend RTDN mirror.
 *   2. ONCE PER CALENDAR DAY for `trial_active_ping`. Deduped via
 *      AsyncStorage using UTC calendar date so a user who opens the
 *      app 10× a day only pings once.
 *   3. TWO expiring-soon thresholds: 7-day AND 3-day, each fired
 *      exactly once per install (dedup flag persisted).
 *   4. `trial_expired` and `trial_converted` are ALSO once-per-install.
 *      A previously-converted user re-installing is a fresh install
 *      (device_id changes), which is correct.
 *
 * Public API:
 *   • trackTrialLifecycle(status) — call after every /premium/status poll
 *   • resetTrialLifecycleDedup() — dev/test only, clears all one-shot flags
 *
 * Events fired (dual GA4 + Mixpanel via analytics.logEvent):
 *   • trial_active_ping        — once per UTC day while in trial
 *   • trial_expiring_soon_7d   — once when 3 < days_remaining ≤ 7
 *   • trial_expiring_soon_3d   — once when days_remaining ≤ 3
 *   • trial_expired            — once when we observe is_trial_expired=true
 *   • trial_converted          — once when we observe trial → active_paid
 *   • trial_cancelled          — once when user turns off auto-renew during trial
 *   • subscription_cancelled   — once when paid user turns off auto-renew
 *   • subscription_renewed     — once when canceled_active → active_paid (rare)
 *   • grace_period_entered     — once when payment fails and Play grants grace
 *   • on_hold_entered          — once when payment fails and entitlement is revoked
 *
 * User properties set (both dashboards):
 *   • subscription_state       — trial | active_paid | free | expired | lifetime
 *   • trial_active             — "true" | "false"
 *   • trial_days_remaining     — 0–30 (string, GA4 max 36 chars for values)
 *   • days_since_trial_start   — 0–999
 *   • trial_intent             — trading | productivity | both | null
 *   • is_test_device           — "true" if this device is on the admin
 *                                test-device allowlist (auto-tagged
 *                                elsewhere; see IRONLOCK_TEST_DEVICE_*)
 */
const async_storage_1 = __importDefault(require("@react-native-async-storage/async-storage"));
const analytics_1 = require("@/src/lib/analytics");
// -------------------------------------------------------------------
// AsyncStorage keys — versioned so a schema change forces a re-fire.
// -------------------------------------------------------------------
const K_PING_LAST_DATE = "ironlock.trial.ping.last_utc_date.v1";
const K_LAST_SUB_STATE = "ironlock.trial.last_sub_state.v1";
const K_FIRED_7D = "ironlock.trial.fired_expiring_7d.v1";
const K_FIRED_3D = "ironlock.trial.fired_expiring_3d.v1";
const K_FIRED_EXPIRED = "ironlock.trial.fired_expired.v1";
const K_FIRED_CONVERTED = "ironlock.trial.fired_converted.v1";
const K_FIRED_TRIAL_CANCELLED = "ironlock.trial.fired_trial_cancelled.v1";
const K_FIRED_SUB_CANCELLED = "ironlock.trial.fired_sub_cancelled.v1";
const K_FIRED_SUB_RENEWED = "ironlock.trial.fired_sub_renewed.v1";
const K_FIRED_GRACE = "ironlock.trial.fired_grace.v1";
const K_FIRED_ON_HOLD = "ironlock.trial.fired_on_hold.v1";
const K_TRIAL_START_TS = "ironlock.trial.start_ts_epoch_ms.v1";
const K_PAID_START_TS = "ironlock.trial.paid_start_ts_epoch_ms.v1";
// -------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------
/** Derive a single canonical subscription-state string from the API shape.
 * Matches the backend's SUB_STATE_* enum so we can wire straight-through.
 */
function deriveSubscriptionState(s) {
    if (s.tier === "lifetime")
        return "lifetime";
    const raw = (s.status || "").toLowerCase();
    const cpeMs = parseIsoMs(s.current_period_end);
    const isFuture = cpeMs != null && cpeMs > Date.now();
    // Google Play sub states surfaced by /api/premium/status:
    //   raw "canceled"  → auto-renew OFF; still valid while current_period_end
    //                     is in the future ⇒ CANCELED_ACTIVE (paid or trial-canceled)
    //                                       otherwise ⇒ expired
    //   raw "on_hold"   → payment failed, entitlement revoked (30-day dunning)
    //   raw "grace"     → payment failed, entitlement kept during dunning
    //   raw "paused"    → user paused (Google Play pause feature)
    //   raw "revoked"   → refund/chargeback
    if (raw === "canceled") {
        return isFuture ? "canceled_active" : "expired";
    }
    if (raw === "on_hold")
        return "on_hold";
    if (raw === "grace")
        return "grace";
    if (raw === "paused")
        return "paused";
    if (raw === "revoked")
        return "revoked";
    if (s.active && s.is_trial)
        return "trial";
    if (s.active)
        return "active_paid";
    if (s.is_trial_expired)
        return "expired";
    return "free";
}
/** UTC "YYYY-MM-DD" — dedup key for once-per-calendar-day. */
function utcDateStr(d = new Date()) {
    return d.toISOString().slice(0, 10);
}
/** Best-effort parse of an ISO string → epoch ms. Returns null on failure. */
function parseIsoMs(iso) {
    if (!iso)
        return null;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}
/** Days remaining until `endMs`, floored to 0. Rounded to whole days. */
function daysUntil(endMs, nowMs) {
    if (endMs == null)
        return 0;
    const ms = endMs - nowMs;
    if (ms <= 0)
        return 0;
    return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}
/** Whole days between two epoch-ms timestamps, floored. */
function daysBetween(startMs, nowMs) {
    if (startMs == null)
        return 0;
    const ms = nowMs - startMs;
    if (ms <= 0)
        return 0;
    return Math.floor(ms / (24 * 60 * 60 * 1000));
}
/** Fire a one-shot event only if the AsyncStorage flag isn't set. */
async function fireOnce(flagKey, eventName, params) {
    try {
        const already = await async_storage_1.default.getItem(flagKey);
        if (already)
            return false;
    }
    catch { /* storage failure — proceed and fire; worst case is a dupe. */ }
    try {
        analytics_1.analytics.logEvent(eventName, params);
    }
    catch { /* analytics must never crash the caller */ }
    try {
        await async_storage_1.default.setItem(flagKey, String(Date.now()));
    }
    catch { /* dedup persistence best-effort */ }
    return true;
}
// -------------------------------------------------------------------
// Public API
// -------------------------------------------------------------------
/**
 * Main entrypoint. Called from _layout.tsx cold-start (after we've polled
 * /premium/status) and can also be called after any manual refresh
 * (e.g. after user upgrades on the paywall).
 *
 * Safe to call repeatedly — the internal dedup ensures no double-fires.
 */
async function trackTrialLifecycle(status) {
    try {
        const now = new Date();
        const nowMs = now.getTime();
        const subState = deriveSubscriptionState(status);
        // --- User properties (fired every call — cheap on both platforms) ---
        // Firebase user-property values must be strings, ≤ 36 chars.
        analytics_1.analytics.setUserProperty("subscription_state", subState);
        analytics_1.analytics.setUserProperty("trial_active", status.is_trial ? "true" : "false");
        // Test-device tag — set once we've seen the flag come back true even
        // once. Sticky so a network hiccup on a later poll doesn't un-flag
        // your QA session (both GA4 and Mixpanel treat "true" as sticky).
        if (status.is_test_device) {
            analytics_1.analytics.setUserProperty("is_test_device", "true");
        }
        const trialEndMs = parseIsoMs(status.trial_ends_at ?? status.current_period_end);
        const trialStartMs = parseIsoMs(status.trial_started_at);
        const daysRemaining = status.is_trial ? daysUntil(trialEndMs, nowMs) : 0;
        const daysSinceStart = trialStartMs ? daysBetween(trialStartMs, nowMs) : 0;
        if (status.is_trial) {
            analytics_1.analytics.setUserProperty("trial_days_remaining", String(daysRemaining));
            analytics_1.analytics.setUserProperty("days_since_trial_start", String(daysSinceStart));
        }
        // Persist the trial_started_ts once so we can compute `days_used`
        // on the `trial_converted` event even if the user has since expired
        // (backend no longer returns trial_started_at once active_paid).
        if (trialStartMs) {
            try {
                const existing = await async_storage_1.default.getItem(K_TRIAL_START_TS);
                if (!existing) {
                    await async_storage_1.default.setItem(K_TRIAL_START_TS, String(trialStartMs));
                }
            }
            catch { /* noop */ }
        }
        // --- Detect transitions vs. the previous cold-start ------------------
        // Used to fire `trial_converted` when we observe trial → active_paid.
        let prevState = null;
        try {
            prevState = await async_storage_1.default.getItem(K_LAST_SUB_STATE);
        }
        catch { /* noop */ }
        // --- Lifecycle events -----------------------------------------------
        if (subState === "trial") {
            // -- (a) Daily active-trial ping --
            // Fire ONCE per UTC calendar date. Gives GA4/Mixpanel a clean DAU-
            // in-trial signal without event-count inflation from power users.
            try {
                const today = utcDateStr(now);
                const last = await async_storage_1.default.getItem(K_PING_LAST_DATE);
                if (last !== today) {
                    analytics_1.analytics.logEvent("trial_active_ping", {
                        days_remaining: daysRemaining,
                        days_since_start: daysSinceStart,
                    });
                    await async_storage_1.default.setItem(K_PING_LAST_DATE, today);
                }
            }
            catch { /* noop */ }
            // -- (b) 7-day expiring-soon warning --
            if (daysRemaining > 3 && daysRemaining <= 7) {
                await fireOnce(K_FIRED_7D, "trial_expiring_soon_7d", {
                    days_remaining: daysRemaining,
                });
            }
            // -- (c) 3-day expiring-soon warning --
            if (daysRemaining <= 3) {
                await fireOnce(K_FIRED_3D, "trial_expiring_soon_3d", {
                    days_remaining: daysRemaining,
                });
            }
        }
        // -- (d) trial_expired — fire when server flag flips OR when a user
        //        who was in a trial last time is no longer active + not paid --
        const wasInTrial = prevState === "trial";
        const nowExpired = !!status.is_trial_expired || (wasInTrial && subState === "free");
        if (nowExpired) {
            await fireOnce(K_FIRED_EXPIRED, "trial_expired", {
                days_since_start: daysSinceStart,
            });
        }
        // -- (e) trial_converted — fire when we observe trial → active_paid --
        if (subState === "active_paid" && (wasInTrial || status.is_trial === false)) {
            // Only fire if we've seen a trial on this device at some point —
            // avoids counting users who paid directly without a trial.
            let daysUsed = daysSinceStart;
            try {
                const startedStr = await async_storage_1.default.getItem(K_TRIAL_START_TS);
                const startedMs = startedStr ? Number(startedStr) : null;
                if (startedMs && Number.isFinite(startedMs)) {
                    daysUsed = daysBetween(startedMs, nowMs);
                }
            }
            catch { /* noop */ }
            // Guard against firing for users who never had a trial on this
            // install — daysUsed will be 0 with no persisted start ts.
            if (wasInTrial || daysUsed > 0) {
                await fireOnce(K_FIRED_CONVERTED, "trial_converted", {
                    days_used: daysUsed,
                    tier_purchased: status.tier || "unknown",
                });
            }
            // Persist paid_start_ts once so future subscription_cancelled
            // events can report `days_before_cancel` accurately.
            try {
                const existingPaid = await async_storage_1.default.getItem(K_PAID_START_TS);
                if (!existingPaid) {
                    await async_storage_1.default.setItem(K_PAID_START_TS, String(nowMs));
                }
            }
            catch { /* noop */ }
        }
        // Also stamp paid_start_ts on any first-observed active_paid state
        // even without a trial (e.g. lifetime upgrade or restore).
        if (subState === "active_paid" || subState === "lifetime") {
            try {
                const existingPaid = await async_storage_1.default.getItem(K_PAID_START_TS);
                if (!existingPaid) {
                    await async_storage_1.default.setItem(K_PAID_START_TS, String(nowMs));
                }
            }
            catch { /* noop */ }
        }
        // -- (f) trial_cancelled — user was in trial, auto-renew now OFF.
        //        Detected when we observe trial → canceled_active / expired
        //        while a trial was active on the previous poll. Distinct
        //        from `trial_expired` which fires when the trial simply
        //        ran its 30-day course without an explicit cancel.
        if (wasInTrial &&
            (subState === "canceled_active" ||
                (subState === "expired" && (status.status || "").toLowerCase() === "canceled"))) {
            await fireOnce(K_FIRED_TRIAL_CANCELLED, "trial_cancelled", {
                days_before_cancel: daysSinceStart,
                intent: status.tier === "trial" ? "trading" : (status.tier || "unknown"),
            });
        }
        // -- (g) subscription_cancelled — paid user turned off auto-renew.
        //        Detected on any active_paid → canceled_active/expired-with-
        //        canceled-status transition, OR when we first observe
        //        canceled_active on a device where paid_start_ts is set.
        const wasPaid = prevState === "active_paid";
        const observedCancel = subState === "canceled_active" ||
            (subState === "expired" && (status.status || "").toLowerCase() === "canceled");
        if (observedCancel) {
            let daysBeforeCancel = null;
            try {
                const paidStr = await async_storage_1.default.getItem(K_PAID_START_TS);
                const paidMs = paidStr ? Number(paidStr) : null;
                if (paidMs && Number.isFinite(paidMs)) {
                    daysBeforeCancel = daysBetween(paidMs, nowMs);
                }
            }
            catch { /* noop */ }
            // Only fire subscription_cancelled if we know the user was paid
            // at some point — otherwise this transition is a trial cancel
            // (handled in (f) above) and we'd double-count.
            if (wasPaid || (daysBeforeCancel != null && !wasInTrial)) {
                await fireOnce(K_FIRED_SUB_CANCELLED, "subscription_cancelled", {
                    tier: status.tier || "unknown",
                    days_before_cancel: daysBeforeCancel ?? daysSinceStart,
                });
            }
        }
        // -- (h) subscription_renewed — canceled sub came back to life
        //        (user tapped "Resubscribe" in Play Store).
        if (prevState === "canceled_active" && subState === "active_paid") {
            await fireOnce(K_FIRED_SUB_RENEWED, "subscription_renewed", {
                tier: status.tier || "unknown",
            });
        }
        // -- (i) Payment-failure states (grace + on_hold). Fires once each
        //        per install so we can measure dunning outcomes without
        //        flooding on every poll.
        if (subState === "grace" && prevState !== "grace") {
            await fireOnce(K_FIRED_GRACE, "grace_period_entered", {
                tier: status.tier || "unknown",
            });
        }
        if (subState === "on_hold" && prevState !== "on_hold") {
            await fireOnce(K_FIRED_ON_HOLD, "on_hold_entered", {
                tier: status.tier || "unknown",
            });
        }
        // --- Persist current state so we can detect transitions next boot ---
        try {
            await async_storage_1.default.setItem(K_LAST_SUB_STATE, subState);
        }
        catch { /* noop */ }
    }
    catch { /* analytics must never crash caller */ }
}
/**
 * Reset all one-shot dedup flags. Dev/test-only — DO NOT call from
 * production UI unless you want the user to receive repeat nudges.
 */
async function resetTrialLifecycleDedup() {
    await Promise.allSettled([
        async_storage_1.default.removeItem(K_PING_LAST_DATE),
        async_storage_1.default.removeItem(K_LAST_SUB_STATE),
        async_storage_1.default.removeItem(K_FIRED_7D),
        async_storage_1.default.removeItem(K_FIRED_3D),
        async_storage_1.default.removeItem(K_FIRED_EXPIRED),
        async_storage_1.default.removeItem(K_FIRED_CONVERTED),
        async_storage_1.default.removeItem(K_FIRED_TRIAL_CANCELLED),
        async_storage_1.default.removeItem(K_FIRED_SUB_CANCELLED),
        async_storage_1.default.removeItem(K_FIRED_SUB_RENEWED),
        async_storage_1.default.removeItem(K_FIRED_GRACE),
        async_storage_1.default.removeItem(K_FIRED_ON_HOLD),
        async_storage_1.default.removeItem(K_TRIAL_START_TS),
        async_storage_1.default.removeItem(K_PAID_START_TS),
    ]);
}
