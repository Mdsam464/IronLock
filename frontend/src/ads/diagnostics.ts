// AdMob diagnostics helpers — persists a list of test-device identifiers
// (from Android/iOS ad-request logs), records the last N ad events in a
// ring buffer for the in-app diagnostics screen, and exposes accessors
// used by the diagnostics UI + bootstrap.
//
// All state lives in AsyncStorage so it survives cold-starts and can be
// managed offline. Ring buffer is in-memory only (resets on cold-start,
// by design — a tester who reproduces a crash sees only recent events).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { addBreadcrumb } from "@/src/lib/crash-reporter";

const TEST_DEVICES_KEY = "ironlock.ads.test_devices.v1";
const FORCE_TEST_ADS_KEY = "ironlock.ads.force_test.v1";

/** Google's stable test ad units — always show a test ad regardless of
 *  ad-unit config. See https://developers.google.com/admob/android/test-ads */
export const GOOGLE_TEST_AD_UNIT_ANDROID = "ca-app-pub-3940256099942544/5224354917";
export const GOOGLE_TEST_AD_UNIT_IOS = "ca-app-pub-3940256099942544/1712485313";

// ---------------------------------------------------------------------------
// Test-device registration
// ---------------------------------------------------------------------------
export async function getTestDeviceIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(TEST_DEVICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.length > 0) : [];
  } catch {
    return [];
  }
}

export async function addTestDeviceId(id: string): Promise<string[]> {
  const trimmed = id.trim().toUpperCase();
  if (!trimmed) return getTestDeviceIds();
  const current = await getTestDeviceIds();
  if (current.includes(trimmed)) return current;
  const next = [...current, trimmed];
  await AsyncStorage.setItem(TEST_DEVICES_KEY, JSON.stringify(next));
  recordEvent("test_device_added", trimmed);
  return next;
}

export async function removeTestDeviceId(id: string): Promise<string[]> {
  const current = await getTestDeviceIds();
  const next = current.filter((x) => x !== id);
  await AsyncStorage.setItem(TEST_DEVICES_KEY, JSON.stringify(next));
  recordEvent("test_device_removed", id);
  return next;
}

// ---------------------------------------------------------------------------
// Force test ads toggle
// ---------------------------------------------------------------------------
/** When true, useRewardedAd() will use Google's test ad unit even in a
 *  production/signed build. Handy for QA on internal-testing tracks where
 *  the production ad unit hasn't been approved yet. */
export async function isForceTestAdsEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(FORCE_TEST_ADS_KEY)) === "1";
  } catch {
    return false;
  }
}

/** Sync accessor used by the ad-loading hook. Reads the last cached value
 *  set via setForceTestAdsEnabled(). Never awaits (would break the hook). */
let _forceTestAdsCached = false;
export function forceTestAdsSync(): boolean {
  return _forceTestAdsCached;
}
export async function refreshForceTestAdsCache(): Promise<void> {
  _forceTestAdsCached = await isForceTestAdsEnabled();
}

export async function setForceTestAdsEnabled(enabled: boolean): Promise<void> {
  try {
    if (enabled) await AsyncStorage.setItem(FORCE_TEST_ADS_KEY, "1");
    else await AsyncStorage.removeItem(FORCE_TEST_ADS_KEY);
    _forceTestAdsCached = enabled;
    recordEvent(enabled ? "force_test_ads_on" : "force_test_ads_off");
  } catch { /* noop */ }
}

// ---------------------------------------------------------------------------
// Ad-event ring buffer (in-memory, session-only)
// ---------------------------------------------------------------------------
export interface AdEvent {
  ts: number;
  kind: string;
  detail?: string;
}
const _events: AdEvent[] = [];
const RING_SIZE = 40;

export function recordEvent(kind: string, detail?: string): void {
  _events.unshift({ ts: Date.now(), kind, detail });
  if (_events.length > RING_SIZE) _events.length = RING_SIZE;
  // Also feed the breadcrumb pipeline so Firebase Crashlytics sees them
  // in the stack trail of any subsequent crash.
  addBreadcrumb(`ads:${kind}${detail ? ":" + detail.slice(0, 30) : ""}`);
}

export function getRecentEvents(): AdEvent[] {
  return [..._events];
}

export function clearRecentEvents(): void {
  _events.length = 0;
}

// ---------------------------------------------------------------------------
// Snapshot for the diagnostics screen (single-shot, best-effort)
// ---------------------------------------------------------------------------
export interface AdsSnapshot {
  platform: string;
  isDev: boolean;
  forceTestAds: boolean;
  testDeviceIds: string[];
  consent: {
    canRequestAds: boolean | null;
    status: number | null;
    privacyOptionsRequirementStatus: number | null;
    raw: unknown;
  };
  sdkVersion: string | null;
  events: AdEvent[];
}

export async function getAdsSnapshot(): Promise<AdsSnapshot> {
  const [testDeviceIds, forceTestAds] = await Promise.all([
    getTestDeviceIds(),
    isForceTestAdsEnabled(),
  ]);
  let consent: AdsSnapshot["consent"] = {
    canRequestAds: null,
    status: null,
    privacyOptionsRequirementStatus: null,
    raw: null,
  };
  let sdkVersion: string | null = null;
  if (Platform.OS !== "web") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod: any = require("react-native-google-mobile-ads");
      if (mod?.AdsConsent?.getConsentInfo) {
        const info = await mod.AdsConsent.getConsentInfo().catch(() => null);
        if (info) {
          consent = {
            canRequestAds: !!info.canRequestAds,
            status: info.status ?? null,
            privacyOptionsRequirementStatus: info.privacyOptionsRequirementStatus ?? null,
            raw: info,
          };
        }
      }
      if (typeof mod?.default === "function") {
        try {
          const v = await mod.default().getVersion?.();
          if (v && typeof v === "object") sdkVersion = `${v.major}.${v.minor}.${v.patch}`;
          else if (typeof v === "string") sdkVersion = v;
        } catch { /* noop */ }
      }
    } catch { /* noop */ }
  }
  return {
    platform: Platform.OS,
    isDev: !!__DEV__,
    forceTestAds,
    testDeviceIds,
    consent,
    sdkVersion,
    events: getRecentEvents(),
  };
}
