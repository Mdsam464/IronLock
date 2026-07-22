// Screen 10 — Benefits checklist
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";

import { skipToPaywall } from "@/src/lib/onboarding-store";
const BENEFITS = [
  "Reduce screen time",
  "Stop doomscrolling",
  "Improve your focus",
  "Eliminate distractions",
  "Develop long term habit",
];

export default function Benefits() {
  const router = useRouter();
  return (
    <OnboardingShell step={10} totalSteps={13} primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/focus-goal")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <Text style={styles.h1}>This is how we help you succeed.</Text>
      <View style={{ marginTop: space.xl }}>
        {BENEFITS.map((b) => (
          <View key={b} style={styles.row}>
            <View style={styles.check}>
              <Ionicons name="checkmark" size={20} color="#fff" />
            </View>
            <Text style={styles.rowText}>{b}</Text>
          </View>
        ))}
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md, fontSize: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.lg },
  check: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.safe, alignItems: "center", justifyContent: "center" },
  rowText: { fontSize: 17, color: colors.textPrimary, fontWeight: "500", flex: 1 },
});
