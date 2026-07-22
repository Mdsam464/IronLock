// Screen 3 — Guess: How many pickups?
import { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { GuessSlider } from "@/src/components/onboarding/GuessSlider";
import { colors, space, typography } from "@/src/lib/theme";
import { saveOnboarding } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
export default function GuessPickups() {
  const router = useRouter();
  const [pickups, setPickups] = useState(60);

  const next = async () => {
    await saveOnboarding({ guessPickups: pickups });
    router.push("/(onboarding)/grant-usage");
  };

  return (
    <OnboardingShell
      step={3}
      totalSteps={13}
      primaryLabel="CONTINUE"
      onPrimary={next}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <Text style={styles.h1}>And how often do you think you pickup your phone daily?</Text>
      <Text style={styles.sub}>Just a rough guess works.</Text>

      <View style={styles.bigWrap}>
        <Text style={styles.big}>{pickups >= 300 ? "300+x" : `${pickups}x`}</Text>
      </View>

      <View style={{ marginTop: space.xxl, paddingHorizontal: space.sm }}>
        <GuessSlider value={pickups} onChange={setPickups} min={0} max={300} step={1} />
        <View style={styles.rangeRow}>
          <Text style={styles.range}>0x</Text>
          <Text style={styles.range}>300+x</Text>
        </View>
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  sub: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  bigWrap: { alignItems: "center", marginTop: space.xxl },
  big: { fontSize: 56, fontWeight: "800", color: colors.brand, letterSpacing: -2 },
  rangeRow: { flexDirection: "row", justifyContent: "space-between", marginTop: space.md },
  range: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
});
