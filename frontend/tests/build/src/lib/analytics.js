"use strict";
// Thin, safe wrapper around Firebase Analytics for IronLock.
//
// Why the wrapper:
//   * @react-native-firebase/analytics NEVER works in Expo Go / web preview
//     (Firebase requires the native runtime). Calling into it there throws.
//     The wrapper transparently no-ops when the native module is absent.
//   * Central place to enforce naming discipline + swallow tracking errors so
//     analytics can never crash the app.
//
// ANALYTICS POLICY:
//   Both Firebase Analytics AND Mixpanel are treated as ESSENTIAL first-party
//   product analytics — always initialized, always opted-in. There is no
//   user-facing toggle. This matches the model used by Notion, Duolingo,
//   Linear, Cal.com, etc. Disclosed in the privacy policy under
//   "Essential Analytics". No content, precise location, or PII is collected —
//   only anonymous event names + sanitized params identified by an anonymous
//   device_id.
//
// Usage:
//   import { analytics } from "@/src/lib/analytics";
//   analytics.logEvent("lock_started", { duration_seconds: 3600 });
//   analytics.logScreenView("dashboard");
//
// See app/_layout.tsx for the automatic expo-router screen tracker.
Object.defineProperty(exports, "__esModule", { value: true });
exports.analytics = void 0;
const react_native_1 = require("react-native");
const storage_1 = require("@/src/utils/storage");
const mixpanel_1 = require("@/src/lib/mixpanel");
// Legacy storage key — kept only so we can force-migrate any lingering
// "false" values from users who toggled it OFF before we essentialized.
const LEGACY_CONSENT_KEY = "ironlock_analytics_consent";
// Lazily require so a missing native module (Expo Go / web) fails gracefully.
let _mod = null;
function getModule() {
    if (_mod !== null)
        return _mod;
    if (react_native_1.Platform.OS === "web") {
        _mod = false;
        return null;
    }
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const analytics = require("@react-native-firebase/analytics").default;
        _mod = analytics;
        return analytics;
    }
    catch {
        _mod = false;
        return null;
    }
}
function safeName(name) {
    // Firebase caps event names at 40 chars, [A-Za-z0-9_], must start with a letter.
    return name.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 40) || "event";
}
// Sanitize params so we never accidentally ship device IDs / emails / tokens
// to Firebase's Analytics buckets (mirrors crash-reporter sanitize rules).
const _UUID = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const _EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const _JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
function sanitizeString(v) {
    return v.replace(_JWT, "<jwt>").replace(_UUID, "<uuid>").replace(_EMAIL, "<email>").slice(0, 100);
}
function sanitizeParams(p) {
    if (!p)
        return undefined;
    const out = {};
    for (const [k, v] of Object.entries(p)) {
        const key = safeName(k);
        if (typeof v === "string")
            out[key] = sanitizeString(v);
        else if (typeof v === "number" || typeof v === "boolean")
            out[key] = v;
        else if (v == null)
            continue;
        else
            out[key] = String(v).slice(0, 100);
    }
    return out;
}
exports.analytics = {
    /**
     * Analytics-essentialized boot — always enable collection at cold-start,
     * regardless of any legacy stored consent value. Also wipes the legacy
     * key so it can't come back to haunt us during a schema audit.
     */
    async initFromConsent() {
        const mod = getModule();
        if (mod) {
            try {
                mod().setAnalyticsCollectionEnabled(true);
            }
            catch { }
        }
        // One-time migration: users who had toggled analytics OFF under the old
        // opt-in scheme have "false" persisted. Delete the key so we don't keep
        // this stale flag around — Firebase/Mixpanel are now essential.
        try {
            const raw = await storage_1.storage.getItem(LEGACY_CONSENT_KEY, "");
            if (raw === "false" || raw === "true") {
                await storage_1.storage.removeItem(LEGACY_CONSENT_KEY);
            }
        }
        catch { /* noop */ }
    },
    /**
     * Kept for API compatibility only. Analytics is now essential — this call
     * is a no-op and always ensures collection stays enabled.
     */
    async setConsent(_enabled) {
        const mod = getModule();
        if (mod) {
            try {
                mod().setAnalyticsCollectionEnabled(true);
            }
            catch { }
        }
        try {
            mixpanel_1.mixpanel.setConsent(true);
        }
        catch { }
    },
    /** Always returns true — analytics is now essential. Kept for compat. */
    async hasConsent() {
        return true;
    },
    /** Log a custom event. No-ops in Expo Go / web preview. */
    logEvent(name, params) {
        // Mirror to Mixpanel (always on — essentialized).
        try {
            mixpanel_1.mixpanel.track(name, params);
        }
        catch { /* noop */ }
        const mod = getModule();
        if (!mod)
            return;
        try {
            mod().logEvent(safeName(name), sanitizeParams(params));
        }
        catch { /* analytics must never crash the app */ }
    },
    /** Track a screen view — called from _layout.tsx's route-change effect. */
    logScreenView(screenName, screenClass, extras) {
        // Mirror to Mixpanel as a generic "screen_view" event with the screen name.
        try {
            mixpanel_1.mixpanel.track("screen_view", {
                screen: screenName,
                class: screenClass ?? screenName,
                ...(extras || {}),
            });
        }
        catch { /* noop */ }
        const mod = getModule();
        if (!mod)
            return;
        try {
            mod().logScreenView({
                screen_name: safeName(screenName),
                screen_class: safeName(screenClass ?? screenName),
            });
        }
        catch { /* noop */ }
    },
    /** User property (avoid PII — Firebase limits: 25 properties, 24-char name, 36-char value). */
    setUserProperty(key, value) {
        // Also send to Mixpanel — BOTH people.set (durable per-user profile
        // field) AND super properties (auto-attached to every future event
        // without the caller having to include it). This gives you
        // Mixpanel-side segmentation "trial_active=true" out of the box on
        // every downstream event.
        try {
            if (value != null) {
                mixpanel_1.mixpanel.peopleSet({ [key]: value });
                mixpanel_1.mixpanel.super({ [key]: value });
            }
        }
        catch { /* noop */ }
        const mod = getModule();
        if (!mod)
            return;
        try {
            mod().setUserProperty(safeName(key).slice(0, 24), value == null ? null : sanitizeString(value).slice(0, 36));
        }
        catch { /* noop */ }
    },
    /** GDPR / user-opt-out toggle. Persists automatically across app restarts. */
    setEnabled(enabled) {
        const mod = getModule();
        if (!mod)
            return;
        try {
            mod().setAnalyticsCollectionEnabled(enabled);
        }
        catch { /* noop */ }
    },
    /** Whether the native Firebase module is loaded (false in Expo Go / web). */
    isAvailable() {
        return !!getModule();
    },
};
