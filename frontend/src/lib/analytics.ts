// Thin, safe wrapper around Firebase Analytics for IronLock.
//
// Why the wrapper:
//   * @react-native-firebase/analytics NEVER works in Expo Go / web preview
//     (Firebase requires the native runtime). Calling into it there throws.
//     The wrapper transparently no-ops when the native module is absent.
//   * Central place to enforce naming discipline + swallow tracking errors so
//     analytics can never crash the app.
//
// Usage:
//   import { analytics } from "@/src/lib/analytics";
//   analytics.logEvent("lock_started", { duration_seconds: 3600 });
//   analytics.logScreenView("dashboard");
//   analytics.setEnabled(false);   // GDPR opt-out
//
// See app/_layout.tsx for the automatic expo-router screen tracker.

import { Platform } from "react-native";
import { storage } from "@/src/utils/storage";
import { mixpanel } from "@/src/lib/mixpanel";

const CONSENT_KEY = "ironlock_analytics_consent";

// Lazily require so a missing native module (Expo Go / web) fails gracefully.
let _mod: any = null;
function getModule(): any | null {
  if (_mod !== null) return _mod;
  if (Platform.OS === "web") { _mod = false; return null; }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const analytics = require("@react-native-firebase/analytics").default;
    _mod = analytics;
    return analytics;
  } catch {
    _mod = false;
    return null;
  }
}

type EventParams = Record<string, string | number | boolean | null | undefined>;

function safeName(name: string): string {
  // Firebase caps event names at 40 chars, [A-Za-z0-9_], must start with a letter.
  return name.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 40) || "event";
}

// Sanitize params so we never accidentally ship device IDs / emails / tokens
// to Firebase's Analytics buckets (mirrors crash-reporter sanitize rules).
const _UUID = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const _EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const _JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;

function sanitizeString(v: string): string {
  return v.replace(_JWT, "<jwt>").replace(_UUID, "<uuid>").replace(_EMAIL, "<email>").slice(0, 100);
}

function sanitizeParams(p?: EventParams): EventParams | undefined {
  if (!p) return undefined;
  const out: EventParams = {};
  for (const [k, v] of Object.entries(p)) {
    const key = safeName(k);
    if (typeof v === "string") out[key] = sanitizeString(v);
    else if (typeof v === "number" || typeof v === "boolean") out[key] = v;
    else if (v == null) continue;
    else out[key] = String(v).slice(0, 100);
  }
  return out;
}

export const analytics = {
  /**
   * SEC-005 consent gate — call this at app boot BEFORE any logEvent.
   * Reads the persisted user choice; if the user has not opted in,
   * disables Firebase collection (including AD_ID). GDPR/CCPA compliant.
   */
  async initFromConsent(): Promise<void> {
    const mod = getModule();
    if (!mod) return;
    try {
      const raw = await storage.getItem(CONSENT_KEY, "");
      const enabled = raw === "true";
      mod().setAnalyticsCollectionEnabled(enabled);
    } catch {
      // On any error, default OFF (privacy-safe default)
      try { mod().setAnalyticsCollectionEnabled(false); } catch {}
    }
  },

  /**
   * Update the user's analytics consent + persist it. Applies immediately.
   * Wire this to a toggle in Settings.
   */
  async setConsent(enabled: boolean): Promise<void> {
    try {
      await storage.setItem(CONSENT_KEY, enabled ? "true" : "false");
    } catch {}
    const mod = getModule();
    if (mod) {
      try { mod().setAnalyticsCollectionEnabled(enabled); } catch {}
    }
    try { mixpanel.setConsent(enabled); } catch {}
  },

  /** Read current persisted consent flag (default false = not consented). */
  async hasConsent(): Promise<boolean> {
    try {
      return (await storage.getItem(CONSENT_KEY, "")) === "true";
    } catch { return false; }
  },

  /** Log a custom event. No-ops in Expo Go / web preview OR without consent. */
  logEvent(name: string, params?: EventParams): void {
    // Mirror to Mixpanel (own consent + init gating inside).
    try { mixpanel.track(name, params); } catch { /* noop */ }
    const mod = getModule();
    if (!mod) return;
    try {
      mod().logEvent(safeName(name), sanitizeParams(params));
    } catch { /* analytics must never crash the app */ }
  },

  /** Track a screen view — called from _layout.tsx's route-change effect. */
  logScreenView(screenName: string, screenClass?: string): void {
    // Mirror to Mixpanel as a generic "screen_view" event with the screen name.
    try { mixpanel.track("screen_view", { screen: screenName, class: screenClass ?? screenName }); } catch { /* noop */ }
    const mod = getModule();
    if (!mod) return;
    try {
      mod().logScreenView({
        screen_name: safeName(screenName),
        screen_class: safeName(screenClass ?? screenName),
      });
    } catch { /* noop */ }
  },

  /** User property (avoid PII — Firebase limits: 25 properties, 24-char name, 36-char value). */
  setUserProperty(key: string, value: string | null): void {
    // Also send to Mixpanel super-properties (People.set for durable ones).
    try {
      if (value != null) mixpanel.peopleSet({ [key]: value });
    } catch { /* noop */ }
    const mod = getModule();
    if (!mod) return;
    try {
      mod().setUserProperty(safeName(key).slice(0, 24), value == null ? null : sanitizeString(value).slice(0, 36));
    } catch { /* noop */ }
  },

  /** GDPR / user-opt-out toggle. Persists automatically across app restarts. */
  setEnabled(enabled: boolean): void {
    const mod = getModule();
    if (!mod) return;
    try {
      mod().setAnalyticsCollectionEnabled(enabled);
    } catch { /* noop */ }
  },

  /** Whether the native Firebase module is loaded (false in Expo Go / web). */
  isAvailable(): boolean {
    return !!getModule();
  },
};
