// Screen 2 — Guess: How many hours?
import { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { GuessSlider } from "@/src/components/onboarding/GuessSlider";
import { colors, space, typography } from "@/src/lib/theme";
import { saveOnboarding } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
export default function GuessHours() {
  const router = useRouter();
  const [hours, setHours] = useState(3);

  const next = async () => {
    await saveOnboarding({ guessHours: hours });
    router.push("/(onboarding)/guess-pickups");
  };

  return (
    <OnboardingShell
      step={2}
      totalSteps={13}
      primaryLabel="CONTINUE"
      onPrimary={next}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.iconWrap} />
      <Text style={styles.h1}>How many hours do you think you spend on your phone daily?</Text>
      <Text style={styles.sub}>Just a rough guess works.</Text>

      <View style={styles.bigWrap}>
        <Text style={styles.big}>{hours >= 12 ? "12+ HRS" : `${hours} HRS`}</Text>
      </View>

      <View style={{ marginTop: space.xxl, paddingHorizontal: space.sm }}>
        <GuessSlider value={hours} onChange={setHours} min={0} max={12} step={1} />
        <View style={styles.rangeRow}>
          <Text style={styles.range}>0 HRS</Text>
          <Text style={styles.range}>12+ HRS</Text>
        </View>
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  iconWrap: { height: space.md },
  h1: {
    ...typography.h1,
    color: colors.textPrimary,
    marginTop: space.md,
  },
  sub: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: 4,
  },
  bigWrap: { alignItems: "center", marginTop: space.xxl },
  big: {
    fontSize: 56,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: -2,
  },
  rangeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: space.md,
  },
  range: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
});
