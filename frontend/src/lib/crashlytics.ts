// Thin wrapper around @react-native-firebase/crashlytics.
//
// Why this file exists:
//   1. Crashlytics is a NATIVE module — it throws on web/Expo Go where the
//      native code isn't linked. We wrap every call in try/catch so a crash
//      reporter can never itself crash the app.
//   2. Centralizes tagging (breadcrumbs, user id, custom keys) so callers
//      don't need to know about the SDK surface.
//   3. Coexists with the existing /api/telemetry/crash reporter — we ship
//      to both so the Play Console dashboards work AND we still have the
//      raw payload in Mongo for cross-referencing.
//
// This is loaded lazily so ExpoGo / web preview never touch native code.

import { Platform } from "react-native";

type CrashlyticsModule = {
  crash: () => void;
  recordError: (error: Error, jsErrorName?: string) => void;
  log: (message: string) => void;
  setAttribute: (name: string, value: string) => Promise<void>;
  setAttributes: (attributes: Record<string, string>) => Promise<void>;
  setUserId: (userId: string) => Promise<void>;
  setCrashlyticsCollectionEnabled: (enabled: boolean) => Promise<void>;
  isCrashlyticsCollectionEnabled: boolean;
};

let _mod: CrashlyticsModule | null = null;
let _tried = false;

function getModule(): CrashlyticsModule | null {
  if (_tried) return _mod;
  _tried = true;
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crashlytics = require("@react-native-firebase/crashlytics").default;
    _mod = crashlytics();
    return _mod;
  } catch {
    // Native module not linked (Expo Go, dev preview) — silently skip.
    return null;
  }
}

/**
 * Log a breadcrumb-style message. Non-fatal, shows up in the Crashlytics
 * console under the next crash's session. Truncated to 1kb to stay under
 * SDK limits.
 */
export function crashlyticsLog(message: string): void {
  try {
    const m = getModule();
    if (!m) return;
    const clean = String(message).slice(0, 1024);
    m.log(clean);
  } catch { /* never crash while logging */ }
}

/**
 * Record a non-fatal JS exception with full stack. Play Console will show
 * it under "Non-fatals" with the real stack — unlike native's default
 * `JavascriptException` which is opaque.
 */
export function crashlyticsRecordError(err: unknown, jsErrorName?: string): void {
  try {
    const m = getModule();
    if (!m) return;
    let e: Error;
    if (err instanceof Error) {
      e = err;
    } else if (typeof err === "string") {
      e = new Error(err);
    } else {
      try { e = new Error(JSON.stringify(err)); } catch { e = new Error(String(err)); }
    }
    m.recordError(e, jsErrorName);
  } catch { /* never crash while reporting */ }
}

/**
 * Tag the current Crashlytics session with a user id. We use the anonymous
 * device UUID (NOT PII) so we can group crashes-per-user without exposing
 * identity in the console.
 */
export function crashlyticsSetUserId(deviceId: string | null | undefined): void {
  try {
    if (!deviceId) return;
    const m = getModule();
    if (!m) return;
    void m.setUserId(String(deviceId).slice(0, 64));
  } catch { /* noop */ }
}

/**
 * Attach a key/value pair to future crashes in this session. Values must
 * be strings — coerce here to prevent SDK-level throws.
 */
export function crashlyticsSetAttribute(key: string, value: string | number | boolean | null | undefined): void {
  try {
    const m = getModule();
    if (!m) return;
    if (value === null || value === undefined) return;
    void m.setAttribute(String(key).slice(0, 64), String(value).slice(0, 256));
  } catch { /* noop */ }
}

/**
 * Force-enable crashlytics collection. Our privacy posture is
 * essentialized-analytics — see PRD. This is called from boot.
 */
export function crashlyticsEnable(): void {
  try {
    const m = getModule();
    if (!m) return;
    void m.setCrashlyticsCollectionEnabled(true);
  } catch { /* noop */ }
}

/**
 * Dev-only: intentionally crash the native app to verify the pipeline. Do
 * NOT call from production code paths.
 */
export function crashlyticsForceCrash(): void {
  try {
    const m = getModule();
    if (!m) return;
    m.crash();
  } catch { /* noop */ }
}
