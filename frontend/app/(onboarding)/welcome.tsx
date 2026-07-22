// Screen 1 — Welcome / Hook
import { View, Text, Image, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, space, typography } from "@/src/lib/theme";
import { skipToPaywall } from "@/src/lib/onboarding-store";

const TOTAL = 13;

export default function Welcome() {
  const router = useRouter();
  return (
    <OnboardingShell
      step={1}
      totalSteps={TOTAL}
      primaryLabel="GET STARTED"
      onPrimary={() => router.push("/(onboarding)/guess-hours")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.center}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark" size={56} color={colors.brand} />
        </View>
        <Text style={styles.title}>Reclaim Your Time & Focus</Text>
        <Text style={styles.subtitle}>
          Let&apos;s take 60 seconds to create a personalized plan that puts you back in control of your day.
        </Text>
        <View style={styles.illoWrap}>
          <Ionicons name="phone-portrait-outline" size={120} color={colors.brand} />
        </View>
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", paddingTop: space.xl },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: 22,
    backgroundColor: colors.brandDim,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.xl,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: space.sm,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: space.xxl,
    maxWidth: 340,
  },
  illoWrap: {
    marginTop: space.lg,
    padding: space.xl,
    borderRadius: 180,
    backgroundColor: colors.brandDim,
  },
});
