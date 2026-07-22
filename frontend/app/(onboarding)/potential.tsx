// Screen 8 — Your Potential
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { ComparisonBar } from "@/src/components/onboarding/ComparisonBar";
import { colors, space, typography } from "@/src/lib/theme";
import { loadOnboarding, type OnboardingState } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
function hoursToHm(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

export default function Potential() {
  const router = useRouter();
  const [s, setS] = useState<OnboardingState | null>(null);
  useEffect(() => { loadOnboarding().then(setS).catch(() => {}); }, []);
  if (!s) return <OnboardingShell step={8} totalSteps={13}
      showSkip
      onSkip={() => skipToPaywall(router)}
    ><View /></OnboardingShell>;

  const targetHours = s.realHoursPerDay * 0.2;
  const targetPickups = Math.round(s.realPickupsPerDay * 0.19);

  return (
    <OnboardingShell step={8} totalSteps={13} primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/social-proof")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <Text style={styles.h1}>You&apos;ve already taken the first step.</Text>
      <Text style={styles.sub}>Here&apos;s your potential with IronLock.</Text>

      <View style={{ marginTop: space.xl }}>
        <ComparisonBar
          title="Screen Time"
          youLabel="You" youValue={hoursToHm(s.realHoursPerDay)} youPercent={1}
          focusedLabel="With IronLock" focusedValue={hoursToHm(targetHours)} focusedPercent={0.2}
        />
        <ComparisonBar
          title="Pickups"
          youLabel="You" youValue={`${s.realPickupsPerDay}x`} youPercent={1}
          focusedLabel="With IronLock" focusedValue={`${targetPickups}x`} focusedPercent={0.19}
        />
      </View>

      <Text style={styles.improvement}>~80% IMPROVEMENT</Text>
      <Text style={styles.improvementSub}>Based on data from thousands of app users.</Text>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  sub: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  improvement: { textAlign: "center", color: colors.safe, fontWeight: "800", fontSize: 20, letterSpacing: 1 },
  improvementSub: { textAlign: "center", color: colors.textSecondary, marginTop: 6, fontSize: 13 },
});
