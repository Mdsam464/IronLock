// Screen 5 — Report Ready: real hours vs guess + weekly chart
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { BarChart } from "@/src/components/onboarding/BarChart";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { loadOnboarding, type OnboardingState } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function hoursToHm(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

export default function Report1() {
  const router = useRouter();
  const [s, setS] = useState<OnboardingState | null>(null);
  useEffect(() => { loadOnboarding().then(setS).catch(() => {}); }, []);
  if (!s) return <OnboardingShell step={5} totalSteps={13}
      showSkip
      onSkip={() => skipToPaywall(router)}
    ><View /></OnboardingShell>;

  const longestDayIdx = s.weeklyBars.indexOf(Math.max(...s.weeklyBars));
  const longestDayLabel = DAY_LABELS[longestDayIdx] || "Fri";

  return (
    <OnboardingShell
      step={5}
      totalSteps={13}
      primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/report-2")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.headerCard}>
        <Ionicons name="trending-up" size={22} color={"#fff"} />
        <Text style={styles.headerText}>Report is Ready!</Text>
      </View>

      <View style={styles.card}>
        <Ionicons name="time-outline" size={34} color={colors.brand} style={{ alignSelf: "center" }} />
        <Text style={styles.cardTitle}>Here&apos;s Your 7-Day Average.</Text>
        <View style={styles.pill}>
          <Text style={styles.pillText}>Your assumption was {s.guessHours}h</Text>
        </View>
        <Text style={styles.bigStat}>{hoursToHm(s.realHoursPerDay)}</Text>
        <Text style={styles.bigStatSub}>is your daily average</Text>
        <Text style={styles.longestDay}>Longest Day: {longestDayLabel}, {hoursToHm(s.longestDayHours)}</Text>

        <BarChart
          values={s.weeklyBars}
          labels={DAY_LABELS}
          average={s.realHoursPerDay}
        />
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: colors.brand, borderRadius: radii.md, padding: 14,
    marginBottom: space.md,
  },
  headerText: { ...typography.h2, color: "#fff" },
  card: {
    backgroundColor: "#fff", borderRadius: radii.lg, padding: space.lg,
    borderWidth: 1, borderColor: colors.border,
  },
  cardTitle: {
    ...typography.h2, color: colors.textPrimary, textAlign: "center", marginTop: space.md, marginBottom: space.md,
  },
  pill: {
    alignSelf: "center", paddingHorizontal: 14, paddingVertical: 6,
    borderRadius: radii.pill, backgroundColor: colors.brandDim, marginBottom: space.md,
  },
  pillText: { color: colors.brand, fontSize: 13, fontWeight: "600" },
  bigStat: { fontSize: 56, fontWeight: "800", color: colors.brand, textAlign: "center", letterSpacing: -2 },
  bigStatSub: { textAlign: "center", color: colors.textSecondary, fontSize: 14 },
  longestDay: {
    textAlign: "center", color: colors.textPrimary, fontWeight: "700", fontSize: 17,
    marginTop: space.md,
  },
});
