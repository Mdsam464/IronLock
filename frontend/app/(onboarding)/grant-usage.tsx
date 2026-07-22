// Screen 4 — Grant Usage Access permission bridge
import { useState, useRef, useCallback } from "react";
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { saveOnboarding } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
export default function GrantUsage() {
  const router = useRouter();
  const [checking, setChecking] = useState(false);

  // One-shot lock: once we start proceeding to the next screen, block any
  // further poll ticks / duplicate button presses from firing again. This
  // prevents the "screens auto-advance" bug where the interval kept calling
  // proceed() after navigation, pushing multiple copies of report-1.
  const advancedRef = useRef(false);

  const proceed = useCallback(async () => {
    if (advancedRef.current) return;
    advancedRef.current = true;
    setChecking(true);
    try {
      if (NATIVE_AVAILABLE) {
        const s = await native.getUsageStats(7);
        await saveOnboarding({
          realHoursPerDay: s.avgHoursPerDay,
          realPickupsPerDay: s.avgPickupsPerDay,
          longestDayHours: s.longestDayHours,
          weeklyBars: s.weeklyHours,
          topApps: s.topApps,
        });
      } else {
        await saveOnboarding({
          realHoursPerDay: 3.27,
          realPickupsPerDay: 59,
          longestDayHours: 4.05,
          weeklyBars: [2.9, 2.8, 2.7, 3.6, 3.5, 3.9, 0],
          topApps: [
            { package: "com.twitter.android", appName: "X", totalTimeMs: 8 * 3600 * 1000 + 20 * 60 * 1000 },
            { package: "com.android.chrome", appName: "Chrome", totalTimeMs: 2 * 3600 * 1000 + 21 * 60 * 1000 },
            { package: "com.ndtv.core", appName: "NDTV News", totalTimeMs: 59 * 60 * 1000 + 24 * 1000 },
            { package: "com.instagram.android", appName: "Instagram", totalTimeMs: 49 * 60 * 1000 + 48 * 1000 },
            { package: "org.wikipedia", appName: "Wikipedia", totalTimeMs: 29 * 60 * 1000 + 7 * 1000 },
          ],
        });
      }
      router.push("/(onboarding)/report-1");
    } catch (e) {
      console.warn("getUsageStats failed:", e);
      router.push("/(onboarding)/report-1");
    } finally {
      setChecking(false);
    }
  }, [router]);

  // Poll for permission ONLY while this screen is focused. useFocusEffect
  // sets up on focus and tears down on blur, so we never fire proceed()
  // from a background/parked screen.
  useFocusEffect(
    useCallback(() => {
      if (!NATIVE_AVAILABLE) return;
      // Reset the lock every time the screen regains focus so the user
      // can retry if they navigated back.
      advancedRef.current = false;
      let alive = true;
      const iv = setInterval(async () => {
        if (!alive || advancedRef.current) return;
        try {
          const ok = await native.isUsageStatsGranted();
          if (ok && alive && !advancedRef.current) {
            clearInterval(iv);
            proceed();
          }
        } catch {}
      }, 1500);
      return () => {
        alive = false;
        clearInterval(iv);
      };
    }, [proceed])
  );

  const openSettings = async () => {
    if (NATIVE_AVAILABLE) {
      try {
        await native.openUsageAccessSettings();
      } catch {}
    } else {
      // In preview, just skip forward.
      proceed();
    }
  };

  return (
    <OnboardingShell step={4} totalSteps={13}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.illoWrap}>
        <Ionicons name="analytics" size={56} color={colors.brand} />
      </View>
      <Text style={styles.h1}>Let&apos;s Compare With Real Screen Time</Text>
      <Text style={styles.sub}>
        Give us permission to track your actual screen time — and show how well you&apos;re doing.
      </Text>

      <View style={styles.stepBox}>
        <View style={styles.stepRow}>
          <View style={styles.stepDot}><Text style={styles.stepDotText}>1</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepText}>Find IronLock on the next screen</Text>
            <View style={styles.appRow}>
              <View style={styles.appIcon}><Ionicons name="shield-checkmark" size={16} color={colors.brand} /></View>
              <View>
                <Text style={styles.appName}>IronLock</Text>
                <Text style={styles.appStatus}>Off</Text>
              </View>
            </View>
          </View>
        </View>
        <View style={styles.stepRow}>
          <View style={styles.stepDot}><Text style={styles.stepDotText}>2</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepText}>Tap it and turn on the switch below</Text>
            <View style={styles.permitRow}>
              <Text style={styles.appName}>Permit usage access</Text>
              <View style={styles.toggleOn}><View style={styles.toggleDot} /></View>
            </View>
          </View>
        </View>
      </View>

      <Pressable
        style={styles.grantBtn}
        onPress={openSettings}
        testID="onboarding-usage-grant"
        disabled={checking}
      >
        {checking ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.grantBtnText}>TAP TO GRANT</Text>
        )}
      </Pressable>

      {!NATIVE_AVAILABLE && (
        <Pressable style={styles.skipInline} onPress={proceed}>
          <Text style={styles.skipInlineText}>Preview mode — skip to report</Text>
        </Pressable>
      )}
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  illoWrap: {
    alignSelf: "center",
    width: 96,
    height: 96,
    borderRadius: 22,
    backgroundColor: colors.brandDim,
    alignItems: "center",
    justifyContent: "center",
    marginTop: space.md,
    marginBottom: space.lg,
  },
  h1: { ...typography.h1, color: colors.textPrimary, textAlign: "center", marginBottom: space.sm },
  sub: { ...typography.body, color: colors.textSecondary, textAlign: "center", marginBottom: space.lg, paddingHorizontal: space.md },
  stepBox: { marginTop: space.md, gap: space.md },
  stepRow: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  stepDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.safe, alignItems: "center", justifyContent: "center", marginTop: 2 },
  stepDotText: { color: "#fff", fontWeight: "800", fontSize: 13 },
  stepText: { color: colors.textPrimary, fontSize: 15, fontWeight: "600", marginBottom: 8 },
  appRow: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.md, padding: 12, gap: 12 },
  appIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandDim, alignItems: "center", justifyContent: "center" },
  appName: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  appStatus: { color: colors.textTertiary, fontSize: 12 },
  permitRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.surface, borderRadius: radii.md, padding: 12 },
  toggleOn: { width: 40, height: 24, borderRadius: 12, backgroundColor: colors.safe, padding: 2, justifyContent: "center", alignItems: "flex-end" },
  toggleDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff" },
  grantBtn: { marginTop: space.xl, height: 56, borderRadius: radii.pill, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  grantBtnText: { color: "#fff", fontWeight: "700", fontSize: 15, letterSpacing: 1.5 },
  skipInline: { alignSelf: "center", marginTop: space.md, padding: space.sm },
  skipInlineText: { color: colors.textTertiary, fontSize: 12, textDecorationLine: "underline" },
});
