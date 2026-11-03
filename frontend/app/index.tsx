import { useEffect } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";

import { getOrCreateDeviceId } from "@/src/lib/device";
import { api } from "@/src/lib/api";
import { loadOnboarding } from "@/src/lib/onboarding-store";
import { trackTrialLifecycle } from "@/src/lib/trial-analytics";
import IronLockSplash from "@/src/components/IronLockSplash";
import { restoreNativeLock } from "@/src/lib/setup-service";
import { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      try {
        const id = await getOrCreateDeviceId();
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await api.registerDevice(id);
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          }
        }
        try {
          const status = await api.lockStatus(id);
          if (status.active) {
            if (NATIVE_AVAILABLE) await restoreNativeLock(status).catch(error => console.warn("Native lock refresh failed", error));
            router.replace("/lock-active");
            return;
          }
        } catch {}
        const ob = await loadOnboarding();
        if (!ob.completed) {
          router.replace("/onboarding-intro");
          return;
        }
        // Onboarding done. Freemium routing:
        //   * Premium → /(tabs) (unchanged)
        //   * Free user who previously tapped "Continue with free" → /(tabs)
        //   * First-time free user → /paywall (their first chance to convert)
        //   * If we cannot verify premium (offline) but they've dismissed
        //     the paywall before, respect that choice and land in /(tabs);
        //     otherwise show /paywall so the Restore flow is reachable.
        let isPremium = false;
        try {
          const status = await api.premiumStatus(id);
          isPremium = !!status.active;
          // Fire trial-lifecycle analytics on every cold-start.
          // Dual-tracks GA4 + Mixpanel (daily active-ping, expiring-soon
          // nudges at 7d/3d, expired, converted) + sets user properties
          // (subscription_state, trial_active, trial_days_remaining).
          // Fire-and-forget — dedup + error swallowing live inside.
          void trackTrialLifecycle(status);
        } catch {
          isPremium = false;
        }
        if (isPremium) {
          router.replace("/(tabs)");
          return;
        }
        // iOS has no free tier — a non-subscribed user always lands on the
        // paywall (they can start the 7-day free trial there). Android keeps
        // freemium: respect a prior "continue free" choice.
        if (ob.dismissedPaywall && Platform.OS !== "ios") {
          router.replace("/(tabs)");
          return;
        }
        router.replace("/paywall");
      } catch (e) {
        console.warn("Init error", e);
        router.replace("/onboarding-intro");
      }
    })();
  }, [router]);

  return <IronLockSplash />;
}
