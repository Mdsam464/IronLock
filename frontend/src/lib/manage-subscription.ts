/**
 * Deep-link into the Google Play Store subscription-management page
 * for THIS app's subscription. Fires `manage_subscription_opened` as a
 * leading-indicator analytics event (paired with `subscription_cancelled`
 * fired later by trial-analytics.ts once the user actually cancels).
 *
 * URL pattern (documented at
 * https://developer.android.com/google/play/billing/subscriptions#deep-link):
 *   https://play.google.com/store/account/subscriptions?sku=<sku>&package=<pkg>
 *
 * Falls back to the general "My Subscriptions" page when we don't know
 * the active SKU (e.g. lifetime users tapping the button, or web
 * preview).
 */
import { Linking, Platform } from "react-native";
import Constants from "expo-constants";

import { analytics } from "@/src/lib/analytics";

const GENERAL_SUBS_URL = "https://play.google.com/store/account/subscriptions";

function getPackageName(): string | null {
  // Expo Router exposes the Android package via expoConfig.android.package.
  const pkg = (Constants.expoConfig?.android?.package as string | undefined) ?? null;
  return pkg && pkg.length > 0 ? pkg : null;
}

/**
 * Open the Play Store subscription-management page for this app.
 * @param sku Optional active SKU (product-id) to deep-link straight to it.
 * @param source Screen or button that triggered the action, for analytics.
 */
export async function openManageSubscription(
  sku?: string | null,
  source: string = "settings",
): Promise<void> {
  const pkg = getPackageName();
  const url =
    sku && pkg
      ? `${GENERAL_SUBS_URL}?sku=${encodeURIComponent(sku)}&package=${encodeURIComponent(pkg)}`
      : GENERAL_SUBS_URL;

  // Leading-indicator analytics — fires every time the user opens the
  // subscription-management page, whether or not they actually cancel.
  // Pair this with `subscription_cancelled` (fired by trial-analytics
  // when we later observe the sub in canceled_active state) to compute
  // a "manage-intent → cancel" conversion rate for retention teams.
  try {
    analytics.logEvent("manage_subscription_opened", {
      source,
      has_sku: !!sku,
      platform: Platform.OS,
    });
  } catch { /* analytics best-effort */ }

  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    } else {
      // Fallback — try the general subs URL if the deep-link failed.
      await Linking.openURL(GENERAL_SUBS_URL);
    }
  } catch {
    // Last-ditch — swallow errors so we never crash the caller.
  }
}
