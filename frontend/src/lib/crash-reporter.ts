// Global JS crash reporter for IronLock.
//
// Why this exists:
//   React Native's native bridge reports any uncaught JS error as a
//   `com.facebook.react.common.JavascriptException` in Play Console —
//   which is what the top-line crash signature says but tells us nothing.
//
// What this does:
//   1. Installs a global ErrorUtils handler so uncaught errors OUTSIDE
//      React (promise rejections, timers, event handlers) don't crash the
//      native shell. They log and — if fatal — surface a friendly recovery
//      screen via the error boundary.
//   2. Ships each error to /api/telemetry/crash with the real JS stack.
//   3. Rate-limits + de-dupes so a runaway component can't spam the network.
//
// This module is a no-op on web (dev preview) since RN's ErrorUtils isn't
// installed there.

import { Platform } from "react-native";
import Constants from "expo-constants";
import {
  crashlyticsLog,
  crashlyticsRecordError,
} from "./crashlytics";

interface CrashReport {
  message: string;
  stack: string | null;
  fatal: boolean;
  is_promise_rejection: boolean;
  platform: string;
  platform_version: string | number;
  app_version: string;
  device_id?: string | null;
  breadcrumbs: string[];
  ts: number;
}

// ------- ring buffer of recent user actions for context -------
const _breadcrumbs: string[] = [];
const MAX_BREADCRUMBS = 20;

// Sanitizers: strip anything that could re-identify a user from a shipped crash log.
// Applied to every breadcrumb + the top-level error message before ship().
// See SEC-104 in the security audit.
const _UUID_RE = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const _EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const _JWT_RE = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
const _LONG_HEX_RE = /\b[0-9a-fA-F]{32,}\b/g;      // hashes, opaque tokens
const _BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;

function sanitize(input: string): string {
  if (!input) return input;
  return input
    .replace(_JWT_RE, "<jwt>")
    .replace(_BEARER_RE, "Bearer <redacted>")
    .replace(_UUID_RE, "<uuid>")
    .replace(_EMAIL_RE, "<email>")
    .replace(_LONG_HEX_RE, "<hex>");
}

export function addBreadcrumb(label: string): void {
  const stamped = `${new Date().toISOString().slice(11, 23)} ${sanitize(label)}`;
  _breadcrumbs.push(stamped);
  if (_breadcrumbs.length > MAX_BREADCRUMBS) _breadcrumbs.shift();
  // Mirror to Firebase Crashlytics so we get session context in Play Console.
  crashlyticsLog(stamped);
}

// ------- de-dupe + rate-limit -------
const _seenSignatures = new Map<string, number>();
const REPORT_THROTTLE_MS = 60_000;         // same error at most once/minute
const MAX_REPORTS_PER_SESSION = 30;
let _reportCount = 0;

function signatureOf(msg: string, stack: string | null): string {
  // First non-empty stack frame is a strong dedupe key.
  const firstFrame = (stack || "").split("\n").find((l) => l.trim()) || msg;
  return `${msg}|${firstFrame.trim()}`;
}

// ------- backend transport -------
async function ship(report: CrashReport): Promise<void> {
  try {
    const base = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
    if (!base) return;
    // Fire-and-forget; use no-auth endpoint so we can report before session exists.
    await fetch(`${base}/api/telemetry/crash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    });
  } catch {
    // Swallow — if we can't report, we can't report. Never crash while crashing.
  }
}

// ------- public entry: send an error report -------
export async function reportError(
  error: unknown,
  opts: { fatal?: boolean; isPromiseRejection?: boolean; deviceId?: string | null } = {},
): Promise<void> {
  try {
    if (_reportCount >= MAX_REPORTS_PER_SESSION) return;

    let msg = "Unknown error";
    let stack: string | null = null;
    if (error instanceof Error) {
      msg = error.message || error.name || "Error";
      stack = error.stack ?? null;
    } else if (typeof error === "string") {
      msg = error;
    } else {
      try { msg = JSON.stringify(error); } catch { msg = String(error); }
    }

    const sig = signatureOf(msg, stack);
    const now = Date.now();
    const lastSeen = _seenSignatures.get(sig) ?? 0;
    if (now - lastSeen < REPORT_THROTTLE_MS) return;
    _seenSignatures.set(sig, now);
    _reportCount++;

    const appVersion =
      (Constants.expoConfig?.version as string | undefined) ??
      (Constants.nativeAppVersion as string | undefined) ??
      "unknown";

    const report: CrashReport = {
      message: sanitize(msg).slice(0, 1000),
      stack: stack ? sanitize(stack).slice(0, 16000) : null,
      fatal: !!opts.fatal,
      is_promise_rejection: !!opts.isPromiseRejection,
      platform: Platform.OS,
      platform_version: Platform.Version,
      app_version: appVersion,
      device_id: opts.deviceId ?? null,
      breadcrumbs: _breadcrumbs.slice(),
      ts: now,
    };

    // Local dev log
    if (__DEV__) {
      console.warn("[crash-reporter]", report.message, report.stack);
    }
    // Firebase Crashlytics — captures native + JS stack per session so the
    // Play Console "Android vitals" dashboard shows real stack traces
    // instead of the opaque com.facebook.react.common.JavascriptException.
    // We forward BOTH fatal and non-fatal errors; Crashlytics groups them.
    try {
      const e = error instanceof Error ? error : new Error(sanitize(msg));
      crashlyticsRecordError(e, opts.isPromiseRejection ? "UnhandledPromiseRejection" : "JS");
    } catch { /* never crash while crashing */ }
    await ship(report);
  } catch {
    // Never crash while crashing.
  }
}

// ------- install the global handlers (call once, at boot) -------
let _installed = false;

export function installCrashHandlers(): void {
  if (_installed) return;
  _installed = true;

  // 1. React Native's global JS error handler.
  //    ErrorUtils exists on native RN and on Metro-served web preview.
  const anyGlobal: any = (globalThis as any);
  const errorUtils = anyGlobal.ErrorUtils;
  if (errorUtils && typeof errorUtils.setGlobalHandler === "function") {
    const previous = errorUtils.getGlobalHandler ? errorUtils.getGlobalHandler() : null;
    errorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
      // Report first, then defer to previous handler (RN default) so red-box
      // still shows in dev, and the OS still gets a chance to react in release.
      reportError(error, { fatal: !!isFatal });
      try { previous?.(error, isFatal); } catch { /* noop */ }
    });
  }

  // 2. Unhandled promise rejections.
  //    RN doesn't reliably route these to ErrorUtils; hook them explicitly.
  //    Uses the standard `unhandledrejection` event on globalThis when
  //    available; falls back to Hermes' rejection tracking otherwise.
  try {
    // Web + Hermes support this event.
    (globalThis as any).addEventListener?.("unhandledrejection", (ev: any) => {
      const reason = ev?.reason ?? ev;
      reportError(reason, { fatal: false, isPromiseRejection: true });
    });
  } catch { /* noop */ }

  try {
    // RN's own tracking module (best-effort — path may vary between SDKs).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const tracking = require("promise/setimmediate/rejection-tracking");
    tracking.enable({
      allRejections: true,
      onUnhandled: (_id: number, err: unknown) => {
        reportError(err, { fatal: false, isPromiseRejection: true });
      },
      onHandled: () => { /* not interesting */ },
    });
  } catch { /* module optional — ignore */ }
}

// Convenience: manually report from a catch block.
export function captureException(error: unknown, tag?: string): void {
  if (tag) addBreadcrumb(`[capture] ${tag}`);
  void reportError(error, { fatal: false });
}
