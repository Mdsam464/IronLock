// Screen 9 — 32% social proof
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, space, typography } from "@/src/lib/theme";

import { skipToPaywall } from "@/src/lib/onboarding-store";
export default function SocialProof() {
  const router = useRouter();
  return (
    <OnboardingShell step={9} totalSteps={13} primaryLabel="SEE HOW"
      onPrimary={() => router.push("/(onboarding)/benefits")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <Text style={styles.h1}>The First Week Matters Most</Text>
      <Text style={styles.sub}>Users cut screen time by 32% in their first week with IronLock.</Text>

      <View style={styles.center}>
        <Text style={styles.giant}>32%</Text>
        <Text style={styles.giantSub}>Based on data from thousands of app users.</Text>
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  sub: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  center: { alignItems: "center", justifyContent: "center", paddingVertical: space.xxl * 2, flex: 1 },
  giant: { fontSize: 140, fontWeight: "800", color: colors.safe, letterSpacing: -6, lineHeight: 140 },
  giantSub: { marginTop: space.md, color: colors.textPrimary, fontSize: 14, fontWeight: "600", textAlign: "center" },
});
