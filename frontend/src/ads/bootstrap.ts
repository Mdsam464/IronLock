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
import {
  getTestDeviceIds,
  refreshForceTestAdsCache,
  recordEvent,
} from "./diagnostics";

let _ready: Promise<boolean> | undefined;

export function initializeAds(): Promise<boolean> {
  if (_ready) return _ready;
  _ready = (async () => {
    // Ads run on Android only. iOS has no free tier (trial → paid), so no
    // AdMob on iOS — never initialize the SDK there.
    if (Platform.OS !== "android") return false;
    const allowed = await ensureAdConsent();
    if (!allowed) {
      recordEvent("init_blocked_no_consent");
      return false;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mobileAds = require("react-native-google-mobile-ads").default;

      // Prime the force-test-ads cache so useRewardedAd can read it
      // synchronously when it picks the ad unit.
      await refreshForceTestAdsCache();

      // Apply the QA test-device allowlist BEFORE initialize so real
      // devices see test ads on internal-testing / signed builds.
      // Emulators + iOS simulators are always in test mode by default.
      try {
        const ids = await getTestDeviceIds();
        if (ids.length > 0 && typeof mobileAds().setRequestConfiguration === "function") {
          await mobileAds().setRequestConfiguration({
            testDeviceIdentifiers: ids,
          });
          recordEvent("test_devices_applied", ids.length + " ids");
        }
      } catch (e) {
        addBreadcrumb(`setRequestConfiguration failed: ${String(e).slice(0, 60)}`);
      }

      await mobileAds().initialize();
      addBreadcrumb("mobile-ads initialized");
      recordEvent("sdk_initialized");
      return true;
    } catch (e) {
      addBreadcrumb(`mobile-ads init failed: ${String(e).slice(0, 60)}`);
      recordEvent("sdk_init_failed", String(e).slice(0, 80));
      return false;
    }
  })();
  return _ready;
}

/**
 * Reset the bootstrap so ads can be re-initialized after a consent
 * change (e.g. user tapped Privacy choices → changed opt-in) or after a
 * test-device list edit.
 */
export function resetAdsBootstrap(): void {
  _ready = undefined;
  recordEvent("bootstrap_reset");
}
