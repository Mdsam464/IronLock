// Ads bootstrap — one-time initialization of Google Mobile Ads SDK
// after UMP consent gathering. Idempotent and memoized.
//
// Contract:
//   - Never throws. Returns false when we cannot request ads.
//   - Must be called BEFORE any RewardedAd.load(). The hook does this
//     automatically via `initializeAds()`.

import { Platform } from "react-native";
import { ensureAdConsent } from "./consent";
import { addBreadcrumb } from "@/src/lib/crash-reporter";

let _ready: Promise<boolean> | undefined;

export function initializeAds(): Promise<boolean> {
  if (_ready) return _ready;
  _ready = (async () => {
    if (Platform.OS === "web") return false;
    const allowed = await ensureAdConsent();
    if (!allowed) return false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mobileAds = require("react-native-google-mobile-ads").default;
      await mobileAds().initialize();
      addBreadcrumb("mobile-ads initialized");
      return true;
    } catch (e) {
      addBreadcrumb(`mobile-ads init failed: ${String(e).slice(0, 60)}`);
      return false;
    }
  })();
  return _ready;
}

/**
 * Reset the bootstrap so ads can be re-initialized after a consent
 * change (e.g. user tapped Privacy choices → changed opt-in).
 */
export function resetAdsBootstrap(): void {
  _ready = undefined;
}
