import { useEffect } from "react";
import { View, ActivityIndicator, StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";

import { colors, typography } from "@/src/lib/theme";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { api } from "@/src/lib/api";
import { loadOnboarding } from "@/src/lib/onboarding-store";
import { trackTrialLifecycle } from "@/src/lib/trial-analytics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { WELCOME_SEEN_KEY } from "@/src/lib/auth-theme";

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
          if ((status as any).active) {
            router.replace("/lock-active");
            return;
          }
        } catch {}
        const ob = await loadOnboarding();
        const welcomeSeen = await AsyncStorage.getItem(WELCOME_SEEN_KEY);
        if (!welcomeSeen && !ob.completed) {
          router.replace("/welcome-intro");
          return;
        }
        if (!ob.completed) {
          router.replace("/(onboarding)/intent");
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
        if (ob.dismissedPaywall) {
          router.replace("/(tabs)");
          return;
        }
        router.replace("/paywall");
      } catch (e) {
        console.warn("Init error", e);
        router.replace("/(onboarding)/intent");
      }
    })();
  }, [router]);

  return (
    <View style={styles.container} testID="splash-screen">
      <View style={styles.brandMark}>
        <View style={styles.brandBar} />
        <View style={[styles.brandBar, styles.brandBarShort]} />
      </View>
      <Text style={styles.brand} testID="splash-brand">IRONLOCK</Text>
      <Text style={styles.subtitle}>The Nuclear Discipline Engine</Text>
      <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMark: {
    width: 56,
    height: 56,
    marginBottom: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  brandBar: {
    width: 28,
    height: 4,
    backgroundColor: colors.brand,
    marginVertical: 3,
  },
  brandBarShort: {
    width: 18,
  },
  brand: {
    ...typography.hero,
    color: colors.textPrimary,
    letterSpacing: 4,
  },
  subtitle: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: 8,
  },
});
