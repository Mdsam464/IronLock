// Rewarded-ad hook for IronLock.
//
// Business context:
//   Free users can only run "Soft Lock" sessions (max 1 hour). To try
//   Hard Lock without upgrading, they watch a rewarded ad → server credits
//   +60 minutes of Hard Lock time (via AdMob's Server-Side Verification
//   callback, not the client). The client-side EARNED_REWARD event is
//   UI-only — the backend is authoritative.
//
// Flow:
//   1. Client calls /api/ads/reward-claim → gets a fresh nonce.
//   2. Client shows RewardedAd with SSV custom_data = { nonce, device_id }.
//   3. AdMob (post-ad) calls /api/admob/ssv on our backend → verifies
//      Google's ECDSA signature → credits the device_id.
//   4. Client polls /api/ads/reward-status to see if credit landed.

import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { addBreadcrumb } from "@/src/lib/crash-reporter";
import { initializeAds } from "./bootstrap";
import { forceTestAdsSync, recordEvent } from "./diagnostics";

// PRODUCTION Rewarded ad unit — provided by the app owner. Note the `/`
// separator (App IDs use `~`, Ad Unit IDs use `/`).
const PRODUCTION_REWARDED_UNIT = "ca-app-pub-6740674974745080/8712544169";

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
  // TestIds.REWARDED = ca-app-pub-3940256099942544/5224354917
  if (__DEV__ || !PRODUCTION_REWARDED_UNIT || forceTestAdsSync()) {
    return sdk.TestIds.REWARDED;
  }
  return PRODUCTION_REWARDED_UNIT;
}

export interface RewardedShowClaim {
  nonce: string;
  deviceId: string;
}

export interface UseRewardedAdResult {
  loaded: boolean;
  loading: boolean;
  /**
   * Show the ad. Returns true when the user has watched to completion
   * (EARNED_REWARD fired) — but the credit only lands after backend SSV.
   * Returns false on error / dismissal.
   */
  show: (claim: RewardedShowClaim) => Promise<boolean>;
  /** Explicitly reload the ad (e.g. after showing) */
  reload: () => void;
}

/**
 * Load a rewarded ad in the background. Reloads automatically after
 * every close. The `claim` is only injected right before `show()` because
 * SSV options are baked into the ad request and can't be attached later.
 */
export function useRewardedAd(): UseRewardedAdResult {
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
      const { RewardedAd, AdEventType, RewardedAdEventType } = sdk;
      const ad = RewardedAd.createForAdRequest(pickAdUnitId(sdk), {
        requestNonPersonalizedAdsOnly: false,
      });
      const offLoaded = ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        setLoaded(true);
        setLoading(false);
        addBreadcrumb("rewarded loaded");
        recordEvent("preload_loaded");
      });
      const offError = ad.addAdEventListener(AdEventType.ERROR, (err: any) => {
        setLoaded(false);
        setLoading(false);
        addBreadcrumb(`rewarded load error: ${String(err?.message || err).slice(0, 60)}`);
        recordEvent("preload_error", String(err?.message || err).slice(0, 120));
      });
      // Track cleanup handles on the ad so we can dispose later.
      (ad as any)._offLoaded = offLoaded;
      (ad as any)._offError = offError;
      adRef.current = ad;
      ad.load();
    } catch (e) {
      setLoading(false);
      addBreadcrumb(`rewarded preload throw: ${String(e).slice(0, 60)}`);
    }
  }, [loading, loaded]);

  // Preload strategy — DEFERRED until first user interaction.
  //
  // We previously preloaded on mount, which triggered SDK init + a full
  // AdRequest on every dashboard visit. That's a huge crash surface for
  // free users whose AdMob-side config might not be complete yet
  // (unpublished GDPR message, ad unit under review, network hiccup).
  // Firebase Crashlytics logged elevated crash rates in v1.0.22-1.0.23
  // that align with this cold-start ad-load path.
  //
  // Instead: expose `loaded=false, loading=false` at rest and only preload
  // when the parent explicitly calls `reload()` OR the user taps "Watch
  // Ad". `show()` still creates its own fresh ad (with SSV data), so this
  // change is safe against the reward-attribution flow.
  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const show = useCallback<UseRewardedAdResult["show"]>(async (claim) => {
    const sdk = sdkRef.current;
    if (!sdk) return false;
    const ok = await initializeAds();
    if (!ok) return false;
    // We MUST create a NEW ad with SSV options attached for the reward
    // to be attributable to this specific claim/nonce. The already-loaded
    // preload ad is discarded — it has no SSV data attached.
    const { RewardedAd, AdEventType, RewardedAdEventType } = sdk;
    setLoaded(false);
    cleanup();
    const claimedAd = RewardedAd.createForAdRequest(pickAdUnitId(sdk), {
      requestNonPersonalizedAdsOnly: false,
      serverSideVerificationOptions: {
        userId: claim.deviceId.slice(0, 128),
        customData: JSON.stringify({ nonce: claim.nonce, device_id: claim.deviceId }).slice(0, 200),
      },
    });
    adRef.current = claimedAd;

    return new Promise<boolean>((resolve) => {
      let earned = false;
      const offEarned = claimedAd.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
        addBreadcrumb("rewarded earned");
        recordEvent("show_earned");
      });
      const offClosed = claimedAd.addAdEventListener(AdEventType.CLOSED, () => {
        addBreadcrumb(`rewarded closed earned=${earned}`);
        recordEvent("show_closed", `earned=${earned}`);
        try { offEarned(); offClosed(); offError(); offLoaded(); } catch { /* noop */ }
        cleanup();
        // Re-load the next preload ad in the background.
        setTimeout(() => { void preload(); }, 500);
        resolve(earned);
      });
      const offError = claimedAd.addAdEventListener(AdEventType.ERROR, (err: any) => {
        addBreadcrumb(`rewarded show error: ${String(err?.message || err).slice(0, 60)}`);
        recordEvent("show_error", String(err?.message || err).slice(0, 120));
        try { offEarned(); offClosed(); offError(); offLoaded(); } catch { /* noop */ }
        cleanup();
        setTimeout(() => { void preload(); }, 500);
        resolve(false);
      });
      const offLoaded = claimedAd.addAdEventListener(RewardedAdEventType.LOADED, () => {
        // Show as soon as it's ready.
        try { claimedAd.show(); } catch (e) {
          addBreadcrumb(`rewarded show throw: ${String(e).slice(0, 60)}`);
          resolve(false);
        }
      });
      // Wrap load() — some SDK internals (bad ad-unit config, malformed
      // bid response, missing CMP form) can throw synchronously here.
      try {
        claimedAd.load();
      } catch (e) {
        addBreadcrumb(`rewarded load throw: ${String(e).slice(0, 60)}`);
        try { offEarned(); offClosed(); offError(); offLoaded(); } catch { /* noop */ }
        cleanup();
        resolve(false);
      }
    });
  }, [cleanup, preload]);

  const reload = useCallback(() => { void preload(); }, [preload]);

  return { loaded, loading, show, reload };
}
