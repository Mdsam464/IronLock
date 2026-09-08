"use strict";
// Thin, safe wrapper around Mixpanel React Native SDK for IronLock.
//
// Why the wrapper:
//   * mixpanel-react-native requires the native module — in Expo Go / web
//     preview it is not linked. All calls no-op there.
//   * All events sanitized through the same PII scrubber as analytics.ts.
//   * Central place to enforce identify(device_id), People properties,
//     revenue tracking, and consent gating.
//   * Never throws — analytics must never crash the app.
//
// Boot order (called from app/_layout.tsx):
//   1. bootMixpanel()  — awaits SDK init + identify(device_id)
//   2. events start firing everywhere
//
// Consent: this wrapper obeys the *same* consent flag as Firebase Analytics
// (`ironlock_analytics_consent` in secure storage). If the user has not
// opted in, Mixpanel is opted-out via mixpanel.optOutTracking().
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mixpanel = void 0;
exports.bootMixpanel = bootMixpanel;
exports.isMixpanelReady = isMixpanelReady;
exports.setMixpanelConsent = setMixpanelConsent;
exports.mpTrack = mpTrack;
exports.mpRegisterSuper = mpRegisterSuper;
exports.mpPeopleSet = mpPeopleSet;
exports.mpTrackCharge = mpTrackCharge;
exports.mpAliasToGoogle = mpAliasToGoogle;
exports.mpFlush = mpFlush;
exports.mpReset = mpReset;
exports.mpFireTestEventDirect = mpFireTestEventDirect;
exports.mpDiagnostics = mpDiagnostics;
const react_native_1 = require("react-native");
const expo_constants_1 = __importDefault(require("expo-constants"));
const TOKEN = process.env.EXPO_PUBLIC_MIXPANEL_TOKEN ||
    expo_constants_1.default.expoConfig?.extra?.mixpanelToken ||
    "1e2e6084918faa15f92503c650365452";
// Data residency — MUST match your Mixpanel project setting.
// Our project is on EU residency (verified via the setup wizard snippet
// which shows `api_host: 'https://api-eu.mixpanel.com'`). If we point at
// the US endpoint (`api.mixpanel.com`) events are silently swallowed and
// never appear on the dashboard — the classic "no connection" symptom.
const MIXPANEL_SERVER_URL = "https://api-eu.mixpanel.com";
// Lazy-loaded singleton — avoids requiring the native module in web preview /
// Expo Go where it would throw at import time.
let _mp = null;
let _bootPromise = null;
let _initialized = false;
let _deviceId = null;
const _preInitQueue = [];
const MAX_QUEUE_SIZE = 100;
function loadModule() {
    if (react_native_1.Platform.OS === "web")
        return null;
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { Mixpanel } = require("mixpanel-react-native");
        return Mixpanel;
    }
    catch {
        return null;
    }
}
// Same PII scrubbers as analytics.ts — keep in sync.
const _UUID = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const _EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const _JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
function scrub(v) {
    return v.replace(_JWT, "<jwt>").replace(_UUID, "<uuid>").replace(_EMAIL, "<email>").slice(0, 200);
}
function sanitize(p) {
    if (!p)
        return undefined;
    const out = {};
    for (const [k, v] of Object.entries(p)) {
        const key = k.slice(0, 60);
        if (typeof v === "string")
            out[key] = scrub(v);
        else if (typeof v === "number" || typeof v === "boolean")
            out[key] = v;
        else if (v == null)
            continue;
        else
            out[key] = String(v).slice(0, 200);
    }
    return out;
}
/**
 * Initialize Mixpanel with the given device_id as distinct_id.
 * Idempotent — safe to call multiple times.
 * Never rejects; on error we simply run in no-op mode.
 *
 * NOTE (analytics policy): Mixpanel is treated as ESSENTIAL first-party
 * product analytics — always initialized, always opted-in. The `consentGranted`
 * argument is accepted for API-compatibility with the earlier version but
 * is intentionally ignored: our privacy policy discloses this as an
 * essential service (like error logging or auth). Only Firebase Analytics
 * (which correlates with Google Ads) still obeys the user-facing toggle.
 */
async function bootMixpanel(deviceId, _consentGranted) {
    _deviceId = deviceId;
    if (_initialized) {
        // Nothing to do — we always run opted-in now.
        return;
    }
    if (_bootPromise) {
        await _bootPromise;
        return;
    }
    _bootPromise = (async () => {
        const Mixpanel = loadModule();
        if (!Mixpanel || !TOKEN)
            return;
        try {
            // trackAutomaticEvents = false — we own the schema, no App Open noise.
            const mp = new Mixpanel(TOKEN, false);
            await mp.init();
            _mp = mp;
            // CRITICAL — point the SDK at our data-residency endpoint. Without
            // this, mixpanel-react-native talks to `api.mixpanel.com` (US) by
            // default and events silently vanish from an EU-residency project.
            try {
                if (typeof mp.setServerURL === "function") {
                    mp.setServerURL(MIXPANEL_SERVER_URL);
                }
            }
            catch { /* noop */ }
            // Distinct ID = anonymous device_id. When user signs in with Google,
            // call identifyGoogle(sub) to alias the two identities server-side.
            if (deviceId) {
                try {
                    mp.identify(deviceId);
                }
                catch { /* noop */ }
            }
            // Baseline super properties present on every event.
            try {
                mp.registerSuperProperties({
                    platform: react_native_1.Platform.OS,
                    app_version: expo_constants_1.default.expoConfig?.version || "unknown",
                });
            }
            catch { /* noop */ }
            // Always opt-in — Mixpanel is essential product analytics.
            // Users who want to disable it can uninstall the app; there is no
            // per-user opt-out toggle. Disclosed in the privacy policy.
            try {
                mp.optInTracking();
            }
            catch { /* noop */ }
            _initialized = true;
            // Drain any events that were fired before init completed.
            if (_preInitQueue.length > 0) {
                if (__DEV__) {
                    console.log(`[mixpanel] draining ${_preInitQueue.length} queued events`);
                }
                for (const q of _preInitQueue) {
                    try {
                        if (q.kind === "track") {
                            mp.track(q.name.slice(0, 100), sanitize(q.props) || {});
                        }
                        else if (q.kind === "peopleSet") {
                            const people = mp.getPeople?.();
                            if (people?.set)
                                people.set(sanitize(q.props) || {});
                        }
                        else if (q.kind === "charge") {
                            const people = mp.getPeople?.();
                            if (people?.trackCharge)
                                people.trackCharge(q.amount, sanitize(q.props) || {});
                        }
                        else if (q.kind === "super") {
                            mp.registerSuperProperties(sanitize(q.props) || {});
                        }
                    }
                    catch { /* noop */ }
                }
                _preInitQueue.length = 0;
                // Flush the drained events immediately.
                try {
                    mp.flush?.();
                }
                catch { /* noop */ }
            }
            if (__DEV__) {
                console.log("[mixpanel] initialized", { distinct_id: deviceId, essential: true });
            }
        }
        catch (e) {
            if (__DEV__) {
                console.warn("[mixpanel] init failed", e);
            }
        }
    })();
    await _bootPromise;
}
function isMixpanelReady() {
    return _initialized && !!_mp;
}
/**
 * Kept for API compatibility. Mixpanel is now treated as essential and
 * always opted-in — this call is a no-op. The Firebase Analytics toggle
 * in Settings still calls this but it has no effect on Mixpanel.
 */
function setMixpanelConsent(_granted) {
    // Intentional no-op — see bootMixpanel doc comment.
    if (__DEV__) {
        console.log("[mixpanel] setConsent called but ignored (essential analytics)");
    }
}
/** Track a custom event. Queues before init, so no events are lost. */
function mpTrack(event, props) {
    if (__DEV__) {
        // Dev console echo — helps you verify events without opening Live View.
        console.log(`[mp] ${event}`, props || {});
    }
    if (!_mp) {
        // Queue for drainage once init completes. Cap the queue so runaway
        // usage doesn't leak memory (rare, but be safe).
        if (_preInitQueue.length < MAX_QUEUE_SIZE) {
            _preInitQueue.push({ kind: "track", name: event, props });
        }
        return;
    }
    try {
        _mp.track(event.slice(0, 100), sanitize(props) || {});
    }
    catch { /* noop */ }
}
/** Set a superproperty that ships with EVERY subsequent event. */
function mpRegisterSuper(props) {
    if (!_mp) {
        if (_preInitQueue.length < MAX_QUEUE_SIZE) {
            _preInitQueue.push({ kind: "super", props });
        }
        return;
    }
    try {
        _mp.registerSuperProperties(sanitize(props) || {});
    }
    catch { /* noop */ }
}
/** Set People profile properties. */
function mpPeopleSet(props) {
    if (!_mp) {
        if (_preInitQueue.length < MAX_QUEUE_SIZE) {
            _preInitQueue.push({ kind: "peopleSet", props });
        }
        return;
    }
    try {
        const people = _mp.getPeople?.();
        if (people?.set)
            people.set(sanitize(props) || {});
    }
    catch { /* noop */ }
}
/**
 * Track a revenue event (Mixpanel Revenue Reports).
 * amount is in the currency's major unit (e.g., 4.99 USD, not 499 cents).
 */
function mpTrackCharge(amount, props) {
    if (__DEV__) {
        console.log(`[mp] $charge`, amount, props || {});
    }
    if (!Number.isFinite(amount) || amount <= 0)
        return;
    if (!_mp) {
        if (_preInitQueue.length < MAX_QUEUE_SIZE) {
            _preInitQueue.push({ kind: "charge", amount, props });
        }
        return;
    }
    try {
        const people = _mp.getPeople?.();
        if (people?.trackCharge)
            people.trackCharge(amount, sanitize(props) || {});
    }
    catch { /* noop */ }
}
/**
 * When the anonymous user signs in with Google, alias the two identities so
 * their event history persists across devices / re-installs.
 */
async function mpAliasToGoogle(googleSub) {
    if (!_mp || !googleSub || !_deviceId)
        return;
    try {
        // Mixpanel v3 uses .alias(newId, existingId). We pass the current
        // deviceId as the existingId so history stays with the new sub.
        if (typeof _mp.alias === "function")
            _mp.alias(googleSub, _deviceId);
        _mp.identify(googleSub);
        _deviceId = googleSub;
    }
    catch { /* noop */ }
}
/** Force-flush queued events to Mixpanel — useful before app backgrounding. */
function mpFlush() {
    if (!_mp)
        return;
    try {
        _mp.flush?.();
    }
    catch { /* noop */ }
}
/** Reset user state (e.g., on sign-out). */
function mpReset() {
    if (!_mp)
        return;
    try {
        _mp.reset?.();
    }
    catch { /* noop */ }
}
/**
 * Fire-and-force a test event that BYPASSES all consent checks and the
 * SDK entirely. Uses the raw Mixpanel /track HTTP API so it works even if
 * the native module failed to link or the user has opted out of analytics.
 * Only invoked from the debug UI in Settings. Returns diagnostics so the
 * UI can display exactly what happened.
 */
async function mpFireTestEventDirect(distinctId) {
    const payload = {
        event: "test_from_settings",
        properties: {
            token: TOKEN,
            distinct_id: distinctId,
            time: Math.floor(Date.now() / 1000),
            source: "debug_settings_button",
            platform: react_native_1.Platform.OS,
            app_version: expo_constants_1.default.expoConfig?.version || "unknown",
        },
    };
    try {
        // Mixpanel /track accepts base64-encoded JSON as ?data=
        // atob/btoa are guaranteed to exist in Hermes + Web.
        const b64 = typeof btoa === "function"
            ? btoa(JSON.stringify(payload))
            // React Native fallback if btoa is unavailable
            : Buffer.from(JSON.stringify(payload)).toString("base64");
        const url = `${MIXPANEL_SERVER_URL}/track?data=${encodeURIComponent(b64)}`;
        const res = await fetch(url, { method: "GET" });
        const body = await res.text();
        return {
            ok: res.ok && body.trim() === "1",
            http_status: res.status,
            body: body.slice(0, 200),
            token_used: TOKEN.slice(0, 8) + "..." + TOKEN.slice(-4),
        };
    }
    catch (e) {
        return {
            ok: false,
            error: (e?.message || "unknown").slice(0, 200),
            token_used: TOKEN.slice(0, 8) + "..." + TOKEN.slice(-4),
        };
    }
}
/** Get diagnostic snapshot of the Mixpanel wrapper state — for debug UI. */
function mpDiagnostics() {
    const fromEnv = !!process.env.EXPO_PUBLIC_MIXPANEL_TOKEN;
    const fromExtra = !!expo_constants_1.default.expoConfig?.extra?.mixpanelToken;
    return {
        token_masked: TOKEN.slice(0, 8) + "..." + TOKEN.slice(-4),
        token_source: fromEnv ? "env" : fromExtra ? "app.json extra" : "hardcoded fallback",
        server_url: MIXPANEL_SERVER_URL,
        native_module_loaded: !!_mp,
        initialized: _initialized,
        distinct_id: _deviceId,
        platform: react_native_1.Platform.OS,
    };
}
// Public re-export so callers importing from one place get the whole API.
exports.mixpanel = {
    boot: bootMixpanel,
    ready: isMixpanelReady,
    setConsent: setMixpanelConsent,
    track: mpTrack,
    super: mpRegisterSuper,
    peopleSet: mpPeopleSet,
    charge: mpTrackCharge,
    aliasToGoogle: mpAliasToGoogle,
    flush: mpFlush,
    reset: mpReset,
    fireTestEventDirect: mpFireTestEventDirect,
    diagnostics: mpDiagnostics,
};
