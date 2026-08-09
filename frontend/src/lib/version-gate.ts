// Version-gate + OTA-updates orchestration.
//
// Two mechanisms that run in parallel:
//
//   1. **OTA (expo-updates)** — silently fetches new JS bundle at cold start
//      and applies it on next relaunch. Never blocks the user. Covers ~80%
//      of updates (paywall copy, quote fixes, non-native config).
//
//   2. **Server-driven version gate** — calls /api/app-version-gate on cold
//      start + on every foreground resume:
//        - "current"  → no-op
//        - "outdated" → soft nudge (dismissible)
//        - "blocked"  → hard modal, no dismiss, must Update or Close app.
//      Covers the case where a new NATIVE build ships (permissions changed,
//      SDK bumped) and OTA cannot help.
//
// Uses Constants.expoConfig.version as the source of truth for the current
// app version — matches what EAS builds ship to Play/App stores.

import { Platform } from "react-native";
import Constants from "expo-constants";
import { api } from "@/src/lib/api";
import { mixpanel } from "@/src/lib/mixpanel";

export type VersionGateStatus = "current" | "outdated" | "blocked";

export type VersionGateResponse = {
  status: VersionGateStatus;
  min_version: string;
  latest_version: string;
  update_url: string | null;
  message: string | null;
  current_version: string;
};

// ---- OTA (expo-updates) ---------------------------------------------

/**
 * Silently checks for a JS-bundle OTA update. If one is available, fetches
 * it in the background and reloads the app so the user gets it on their
 * next natural relaunch. NEVER shown as a modal — the user simply gets a
 * newer version the next time they open the app.
 *
 * No-ops if expo-updates isn't linked (Expo Go / web preview).
 * No-ops if updates.enabled is false in app.json.
 */
export async function checkForOtaUpdate(): Promise<void> {
  // Web preview: no native runtime, skip.
  if (Platform.OS === "web") return;

  let Updates: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Updates = require("expo-updates");
  } catch {
    return; // module not linked
  }

  // isEnabled comes from the app.json `updates.enabled` field + the EAS
  // Update project ID being configured. If either is missing, silently no-op.
  if (Updates?.isEnabled !== true) return;

  try {
    mixpanel.track("ota_check_started", {
      channel: Updates?.channel || "unknown",
      runtime_version: Updates?.runtimeVersion || "unknown",
    });
    const result = await Updates.checkForUpdateAsync();
    if (!result?.isAvailable) {
      mixpanel.track("ota_no_update");
      return;
    }
    mixpanel.track("ota_update_available");
    await Updates.fetchUpdateAsync();
    mixpanel.track("ota_update_fetched");
    // NB: we do NOT call Updates.reloadAsync() here. That would jarringly
    // reload the app under the user's fingers. Instead the new bundle is
    // applied on the next natural cold start. This is the recommended
    // "silent" pattern.
  } catch (e: any) {
    mixpanel.track("ota_check_failed", {
      error: (e?.message || "unknown").slice(0, 60),
    });
  }
}

// ---- Server-driven Version Gate ------------------------------------

/**
 * Ask the backend whether the current app version is still supported.
 * Returns null if the request failed — caller should treat as "current"
 * so a backend outage never blocks users.
 */
export async function fetchVersionGate(): Promise<VersionGateResponse | null> {
  const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
  const version =
    (Constants.expoConfig?.version as string | undefined) ||
    (Constants.nativeAppVersion as string | undefined) ||
    "0.0.0";
  try {
    return await api.appVersionGate(platform, version);
  } catch (e: any) {
    mixpanel.track("version_gate_fetch_failed", {
      error: (e?.message || "unknown").slice(0, 60),
    });
    return null;
  }
}
