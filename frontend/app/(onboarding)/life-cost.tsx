// Screen 7 — Life cost projection
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, space, typography } from "@/src/lib/theme";
import { loadOnboarding } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
function hoursToHm(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${String(h).padStart(2, "0")}H ${String(m).padStart(2, "0")}M`;
}

export default function LifeCost() {
  const router = useRouter();
  const [hours, setHours] = useState(0);
  useEffect(() => {
    loadOnboarding().then((s) => setHours(s.realHoursPerDay)).catch(() => {});
  }, []);

  // Years of *waking life* lost to the phone over 30 years.
  // Formula:
  //   hours/day  ÷  24 hours/day  =  fraction of day on phone
  //   fraction   ×  30 years      =  years of the next 30 years spent on the phone
  //
  // Example: 3.27 h/day  →  (3.27 / 24) × 30  ≈  4.09 years
  //
  // The previous version was missing the final `/ 365`, which returned days
  // (≈ 1,491 "years" for the same input) — obviously nonsense.
  const yearsLostNum = (hours / 24) * 30;
  const yearsLost = yearsLostNum.toFixed(1);

  return (
    <OnboardingShell
      step={7}
      totalSteps={13}
      primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/potential")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.center}>
        <Text style={styles.huge}>
          <Text style={{ color: colors.textPrimary }}>{hoursToHm(hours)} A DAY = </Text>
          <Text style={{ color: colors.brand }}>{yearsLost} YEARS </Text>
          <Text style={{ color: colors.textPrimary }}>OF YOUR LIFE</Text>
        </Text>
        <Text style={styles.sub}>Projected over the next 30 years.</Text>
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", paddingVertical: space.xxl },
  huge: {
    ...typography.hero,
    fontSize: 34,
    lineHeight: 44,
    textAlign: "center",
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  sub: {
    textAlign: "center",
    color: colors.textSecondary,
    marginTop: space.lg,
    fontSize: 15,
  },
});
