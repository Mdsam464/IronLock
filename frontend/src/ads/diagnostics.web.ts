// Web stub — never touches native ad module. Same shape as diagnostics.ts.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const TEST_DEVICES_KEY = "ironlock.ads.test_devices.v1";
const FORCE_TEST_ADS_KEY = "ironlock.ads.force_test.v1";

export const GOOGLE_TEST_AD_UNIT_ANDROID = "ca-app-pub-3940256099942544/5224354917";
export const GOOGLE_TEST_AD_UNIT_IOS = "ca-app-pub-3940256099942544/1712485313";

export async function getTestDeviceIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(TEST_DEVICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.length > 0) : [];
  } catch { return []; }
}
export async function addTestDeviceId(id: string): Promise<string[]> {
  const trimmed = id.trim().toUpperCase();
  if (!trimmed) return getTestDeviceIds();
  const current = await getTestDeviceIds();
  if (current.includes(trimmed)) return current;
  const next = [...current, trimmed];
  await AsyncStorage.setItem(TEST_DEVICES_KEY, JSON.stringify(next));
  return next;
}
export async function removeTestDeviceId(id: string): Promise<string[]> {
  const current = await getTestDeviceIds();
  const next = current.filter((x) => x !== id);
  await AsyncStorage.setItem(TEST_DEVICES_KEY, JSON.stringify(next));
  return next;
}

export async function isForceTestAdsEnabled(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(FORCE_TEST_ADS_KEY)) === "1"; }
  catch { return false; }
}
export function forceTestAdsSync(): boolean { return false; }
export async function refreshForceTestAdsCache(): Promise<void> { /* noop */ }
export async function setForceTestAdsEnabled(enabled: boolean): Promise<void> {
  try {
    if (enabled) await AsyncStorage.setItem(FORCE_TEST_ADS_KEY, "1");
    else await AsyncStorage.removeItem(FORCE_TEST_ADS_KEY);
  } catch { /* noop */ }
}

export interface AdEvent { ts: number; kind: string; detail?: string; }
export function recordEvent(_kind: string, _detail?: string): void { /* noop */ }
export function getRecentEvents(): AdEvent[] { return []; }
export function clearRecentEvents(): void { /* noop */ }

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
  return {
    platform: Platform.OS,
    isDev: !!__DEV__,
    forceTestAds,
    testDeviceIds,
    consent: {
      canRequestAds: null,
      status: null,
      privacyOptionsRequirementStatus: null,
      raw: null,
    },
    sdkVersion: null,
    events: [],
  };
}
