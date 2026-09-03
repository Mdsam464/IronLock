// Interstitial ad hook for IronLock.
//
// Business context:
//   Free users see a full-screen interstitial at natural break points
//   (lock-session end, paywall dismiss). Premium & trial users are
//   exempt — they already pay to remove ads. See `WatchAdCard.tsx` for
//   the rewarded-ad counterpart used inside the Vault.
//
// Frequency cap:
//   Show at most ONE interstitial per INTERSTITIAL_MIN_INTERVAL_MS across
//   the app so we never spam the user (e.g. someone who dismisses the
//   paywall right after a lock ends). Stored in AsyncStorage so the cap
//   survives app relaunches.

import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { addBreadcrumb } from "@/src/lib/crash-reporter";
import { initializeAds } from "./bootstrap";
import { forceTestAdsSync, recordEvent } from "./diagnostics";

// PRODUCTION Interstitial ad unit — provided by the app owner. Uses
// the `/` separator (App IDs use `~`, Ad Unit IDs use `/`).
const PRODUCTION_INTERSTITIAL_UNIT = "ca-app-pub-6740674974745080/9858619198";

// Global rate-limiter — at most one interstitial per this window across
// ALL trigger points (lock-end, paywall-dismiss, etc.). 3 minutes is
// aggressive enough for revenue while still forgiving to power users.
const INTERSTITIAL_MIN_INTERVAL_MS = 3 * 60 * 1000;
const LAST_SHOWN_STORAGE_KEY = "@ironlock/interstitial_last_shown_ms";

// Lazy require so the web bundle never touches native modules.
function loadSdk(): any | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-google-mobile-ads");
  } catch {
    return null;
  }
}

function pickAdUnitId(sdk: any): string {
  // Use Google's stable test unit in __DEV__ / expo-go / non-signed builds
  // OR when QA has flipped the "Force test ads" toggle in Ad diagnostics.
  // TestIds.INTERSTITIAL = ca-app-pub-3940256099942544/1033173712
  if (__DEV__ || !PRODUCTION_INTERSTITIAL_UNIT || forceTestAdsSync()) {
    return sdk.TestIds.INTERSTITIAL;
  }
  return PRODUCTION_INTERSTITIAL_UNIT;
}

/**
 * Read the frequency-cap timestamp and return `true` if we are still
 * inside the cooldown window. Fails open (allows the show) on error so
 * a corrupt storage value never blocks revenue.
 */
async function isInCooldown(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(LAST_SHOWN_STORAGE_KEY);
    if (!raw) return false;
    const last = Number(raw);
    if (!Number.isFinite(last)) return false;
    return Date.now() - last < INTERSTITIAL_MIN_INTERVAL_MS;
  } catch {
    return false;
  }
}

async function markShown(): Promise<void> {
  try { await AsyncStorage.setItem(LAST_SHOWN_STORAGE_KEY, String(Date.now())); }
  catch { /* non-fatal */ }
}

export interface UseInterstitialAdResult {
  /** True when a fresh interstitial is preloaded and ready to `show()`. */
  loaded: boolean;
  /** True while the SDK is fetching the next ad. */
  loading: boolean;
  /**
   * Attempt to show the interstitial. Returns:
   *   * "shown"       — ad was displayed to completion
   *   * "capped"      — frequency cap active, no ad shown
   *   * "not_ready"   — preload not finished; caller may retry later
   *   * "error"       — SDK/network error
   */
  show: (source: string) => Promise<"shown" | "capped" | "not_ready" | "error">;
  /** Explicitly reload the ad (e.g. after showing). */
  reload: () => void;
}

/**
 * Hook: preload an interstitial in the background, expose show/reload.
 *
 * The preload is DEFERRED — we don't kick it off until `reload()` is
 * explicitly called (typically once the parent screen decides an
 * interstitial is likely, e.g. right when a lock session starts so
 * the ad is ready by session-end). Matches the pattern in
 * `useRewardedAd.ts` to keep SDK-init cold-path crashes contained.
 */
export function useInterstitialAd(): UseInterstitialAdResult {
  const sdkRef = useRef<any>(loadSdk());
  const adRef = useRef<any>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);

  const cleanup = useCallback(() => {
    const ad = adRef.current;
    if (ad && typeof ad.removeAllListeners === "function") {
      try { ad.removeAllListeners(); } catch { /* noop */ }
    }
    adRef.current = null;
  }, []);

  const preload = useCallback(async () => {
    const sdk = sdkRef.current;
    if (!sdk || loading || loaded) return;
    const ok = await initializeAds();
    if (!ok) return;
    setLoading(true);
    try {
      const { InterstitialAd, AdEventType } = sdk;
      const ad = InterstitialAd.createForAdRequest(pickAdUnitId(sdk), {
        requestNonPersonalizedAdsOnly: false,
      });
      const offLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
        setLoaded(true);
        setLoading(false);
        addBreadcrumb("interstitial loaded");
        recordEvent("interstitial_preload_loaded");
      });
      const offError = ad.addAdEventListener(AdEventType.ERROR, (err: any) => {
        setLoaded(false);
        setLoading(false);
        addBreadcrumb(`interstitial load error: ${String(err?.message || err).slice(0, 60)}`);
        recordEvent("interstitial_preload_error", String(err?.message || err).slice(0, 120));
      });
      // Track cleanup handles on the ad so we can dispose later.
      (ad as any)._offLoaded = offLoaded;
      (ad as any)._offError = offError;
      adRef.current = ad;
      ad.load();
    } catch (e) {
      setLoading(false);
      addBreadcrumb(`interstitial preload throw: ${String(e).slice(0, 60)}`);
    }
  }, [loading, loaded]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const show = useCallback<UseInterstitialAdResult["show"]>(async (source: string) => {
    const sdk = sdkRef.current;
    if (!sdk) return "error";
    if (await isInCooldown()) {
      recordEvent("interstitial_capped", source);
      return "capped";
    }
    const ok = await initializeAds();
    if (!ok) return "error";
    const ad = adRef.current;
    if (!ad || !loaded) {
      // Kick a fresh preload so a subsequent trigger has an ad ready.
      setTimeout(() => { void preload(); }, 100);
      return "not_ready";
    }
    return new Promise<"shown" | "error">((resolve) => {
      const { AdEventType } = sdk;
      let shown = false;
      const offOpened = ad.addAdEventListener(AdEventType.OPENED, () => {
        shown = true;
        recordEvent("interstitial_shown", source);
      });
      const offClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
        addBreadcrumb(`interstitial closed source=${source} shown=${shown}`);
        recordEvent("interstitial_closed", `source=${source}`);
        try { offOpened(); offClosed(); offError(); } catch { /* noop */ }
        cleanup();
        setLoaded(false);
        void markShown();
        // Reload next ad in background for the following trigger.
        setTimeout(() => { void preload(); }, 500);
        resolve(shown ? "shown" : "error");
      });
      const offError = ad.addAdEventListener(AdEventType.ERROR, (err: any) => {
        addBreadcrumb(`interstitial show error: ${String(err?.message || err).slice(0, 60)}`);
        recordEvent("interstitial_show_error", String(err?.message || err).slice(0, 120));
        try { offOpened(); offClosed(); offError(); } catch { /* noop */ }
        cleanup();
        setLoaded(false);
        setTimeout(() => { void preload(); }, 500);
        resolve("error");
      });
      try {
        ad.show();
      } catch (e) {
        addBreadcrumb(`interstitial show throw: ${String(e).slice(0, 60)}`);
        try { offOpened(); offClosed(); offError(); } catch { /* noop */ }
        cleanup();
        setLoaded(false);
        resolve("error");
      }
    });
  }, [cleanup, loaded, preload]);

  const reload = useCallback(() => { void preload(); }, [preload]);

  return { loaded, loading, show, reload };
}
