// Google UMP consent flow for AdMob.
//
// Why this file exists:
//   Google Mobile Ads MUST NOT be initialized until we've asked UMP
//   whether the current user (based on their geographic IP) needs a
//   consent form. EU/EEA + UK users must see the CMP form on first
//   launch. Everyone else short-circuits — UMP replies immediately with
//   canRequestAds=true.
//
// Called from `initializeAds()` in ./bootstrap.ts — never call directly.
//
// Safe on web: the whole module is compiled out via ./index.web.ts stubs.

import { Platform } from "react-native";
import { addBreadcrumb } from "@/src/lib/crash-reporter";

let _consentPromise: Promise<boolean> | undefined;

/**
 * Gather UMP consent — idempotent, memoized. Returns true iff we're
 * allowed to make ad requests (canRequestAds). Never throws; a failure
 * degrades gracefully to false so the caller can hide ad UI.
 */
export function ensureAdConsent(): Promise<boolean> {
  if (_consentPromise) return _consentPromise;

  _consentPromise = (async () => {
    if (Platform.OS === "web") return false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AdsConsent, AdsConsentStatus } = require("react-native-google-mobile-ads");
      addBreadcrumb("ump gather start");
      // UMP will decide whether to show the form. Never blocks in non-EU.
      await AdsConsent.gatherConsent();
      const info = await AdsConsent.getConsentInfo();
      const ok = Boolean(info.canRequestAds && info.status !== AdsConsentStatus.UNKNOWN);
      addBreadcrumb(`ump result canRequestAds=${ok} status=${info.status}`);
      return ok;
    } catch (e) {
      addBreadcrumb(`ump failed: ${String(e).slice(0, 60)}`);
      // Prior decisions are still respected — check canRequestAds one more time.
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { AdsConsent } = require("react-native-google-mobile-ads");
        const info = await AdsConsent.getConsentInfo();
        return Boolean(info.canRequestAds);
      } catch {
        return false;
      }
    }
  })();

  return _consentPromise;
}

/**
 * Manually re-present the UMP privacy-options form (e.g. from the
 * "Privacy choices" row in Settings). Required by Google when UMP
 * signals the privacy-options entry point should be surfaced.
 */
export async function showPrivacyOptionsForm(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AdsConsent } = require("react-native-google-mobile-ads");
    // v15 API — falls back to legacy showForm when the newer helper is absent.
    if (typeof AdsConsent.showPrivacyOptionsForm === "function") {
      await AdsConsent.showPrivacyOptionsForm();
    } else if (typeof AdsConsent.showForm === "function") {
      await AdsConsent.showForm();
    }
    // Reset the memoized promise so the caller can re-gather.
    _consentPromise = undefined;
  } catch (e) {
    addBreadcrumb(`ump showForm failed: ${String(e).slice(0, 60)}`);
  }
}

/**
 * Whether the "Privacy choices" entry point should be visible. UMP tells
 * us — usually true for EU users, false elsewhere.
 */
export async function shouldShowPrivacyOptions(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AdsConsent, PrivacyOptionsRequirementStatus } = require("react-native-google-mobile-ads");
    const info = await AdsConsent.getConsentInfo();
    return (
      info.privacyOptionsRequirementStatus === PrivacyOptionsRequirementStatus.REQUIRED
    );
  } catch {
    return false;
  }
}
