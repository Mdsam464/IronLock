// Banner ad — persistent, above-tab-bar strip shown on every /(tabs)
// screen for FREE users only.
//
// Business context:
//   Free users see a banner pinned globally above the tab bar. Premium
//   & trial users see nothing — the ad-free experience is one of the
//   headline reasons to upgrade. Placement matches the "d" option from
//   the ad-placement product spec: one instance, mounted in the tabs
//   layout, invisible until premium status resolves as inactive.
//
// Layout contract:
//   * Renders `null` on web + Expo Go (no native SDK) so callers can
//     always mount it without platform guards.
//   * Fills its parent's width; height defaults to AdMob's ANCHORED_ADAPTIVE_BANNER
//     which sizes itself based on screen width (55–90 px on phones).

import { useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { colors } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { addBreadcrumb } from "@/src/lib/crash-reporter";
import { initializeAds } from "@/src/ads/bootstrap";
import { forceTestAdsSync, recordEvent } from "@/src/ads/diagnostics";

// PRODUCTION Banner ad unit — provided by the app owner. Note the `/`
// separator (App IDs use `~`, Ad Unit IDs use `/`).
const PRODUCTION_BANNER_UNIT = "ca-app-pub-6740674974745080/5826156211";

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
  // TestIds.BANNER = ca-app-pub-3940256099942544/6300978111
  if (__DEV__ || !PRODUCTION_BANNER_UNIT || forceTestAdsSync()) {
    return sdk.TestIds.BANNER;
  }
  return PRODUCTION_BANNER_UNIT;
}

/**
 * Global banner strip. Mount ONCE in the tabs layout — do not scatter
 * copies across screens (each copy triggers its own ad request and
 * burns your fill rate).
 */
export function BannerAdView() {
  const [sdk] = useState<any>(() => loadSdk());
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [sdkReady, setSdkReady] = useState(false);

  // Silent premium check on mount — if the user has an active
  // subscription OR the 30-day trial, we render nothing. Fails
  // closed (assume PREMIUM on network error) so we never accidentally
  // show ads to a paying user during a flaky connection.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const id = await getOrCreateDeviceId();
        const st = await api.premiumStatus(id);
        if (cancelled) return;
        setIsPremium(!!st.active);
      } catch {
        if (!cancelled) setIsPremium(true); // fail-closed
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Initialize the ads SDK exactly once. `initializeAds()` handles UMP
  // consent gathering + de-dupes across all ad surfaces (rewarded,
  // interstitial, banner).
  useEffect(() => {
    let cancelled = false;
    if (!sdk) return;
    (async () => {
      const ok = await initializeAds();
      if (!cancelled) setSdkReady(ok);
    })();
    return () => { cancelled = true; };
  }, [sdk]);

  // Don't render on web, on Expo Go (no sdk), while premium status is
  // unknown, or for premium users.
  if (!sdk || !sdkReady) return null;
  if (isPremium == null || isPremium) return null;

  const { BannerAd, BannerAdSize } = sdk;

  return (
    <View style={styles.container} testID="banner-ad-strip">
      <BannerAd
        unitId={pickAdUnitId(sdk)}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: false }}
        onAdLoaded={() => {
          addBreadcrumb("banner loaded");
          recordEvent("banner_loaded");
        }}
        onAdFailedToLoad={(err: any) => {
          addBreadcrumb(`banner failed: ${String(err?.message || err).slice(0, 60)}`);
          recordEvent("banner_failed", String(err?.message || err).slice(0, 120));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    alignItems: "center",
    // No fixed height — ANCHORED_ADAPTIVE_BANNER sizes itself.
    minHeight: 50,
    justifyContent: "center",
  },
});
