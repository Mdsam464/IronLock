import React, { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { colors } from "@/src/lib/theme";
import { rateFromSettings } from "@/src/lib/rating";
import { mixpanel } from "@/src/lib/mixpanel";

/**
 * /rate — deeplink target for broadcast push notifications.
 *
 * Tap flow:
 *   Push notification (data.deeplink = "/rate")
 *     → app opens, expo-router navigates here
 *     → this screen mounts and immediately fires the native Google Play
 *       in-app review overlay via `rateFromSettings()` (no eligibility
 *       gate — user explicitly opted in by tapping the push).
 *     → if the overlay isn't available (very old Play Services or
 *       non-Play device), rateFromSettings falls back to opening the
 *       Play Store listing.
 *     → after ~800ms we navigate to the dashboard so the user doesn't
 *       stay on this loading screen.
 */
export default function RateScreen() {
  const router = useRouter();
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;

    (async () => {
      try {
        mixpanel.track("rate_deeplink_opened", { source: "push_broadcast" });
      } catch { /* noop */ }

      try {
        // rateFromSettings handles: native overlay → Play Store URL fallback.
        // It also tags mixpanel + peopleSet(has_rated_app) internally.
        await rateFromSettings();
      } catch { /* rateFromSettings never throws, but be safe */ }

      setTimeout(() => {
        try { router.replace("/(tabs)"); } catch { /* noop */ }
      }, 800);
    })();
  }, [router]);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.brand} />
        <Text style={styles.title}>Opening review…</Text>
        <Text style={styles.subtitle}>Thanks for supporting IronLock 🙏</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 20,
    paddingHorizontal: 32,
  },
  title: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: "center",
  },
});
