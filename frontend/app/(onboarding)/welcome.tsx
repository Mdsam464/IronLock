// Screen 1 — Welcome / Hook
import { View, Text, StyleSheet } from "react-native";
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
        {/* Data-safety disclosure — surfaced on the FIRST launch screen so
            users see it before continuing, satisfying Google Play's Data
            Safety "just-in-time" disclosure requirement. Anonymous only —
            no location, contacts, or content. */}
        <View style={styles.disclosure}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.textSecondary} />
          <Text style={styles.disclosureText}>
            We collect anonymous usage &amp; crash data (random device ID only) to improve reliability. No contacts, location, or content is ever collected.{" "}
            <Text
              style={styles.disclosureLink}
              onPress={() => router.push("/data-deletion")}
              accessibilityRole="link"
            >
              Learn more
            </Text>
            .
          </Text>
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
  disclosure: {
    marginTop: space.xl,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    paddingHorizontal: space.md,
    maxWidth: 360,
  },
  disclosureText: {
    ...typography.caption,
    flex: 1,
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "left",
  },
  disclosureLink: {
    color: colors.brand,
    textDecorationLine: "underline",
  },
});
