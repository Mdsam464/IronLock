// Screen 6 — Report Ready: pickups + Top Distractions
import { View, Text, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { loadOnboarding, type OnboardingState } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
function msToHm(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${String(h).padStart(2, "0")} hrs ${String(m).padStart(2, "0")} mins`;
  const s = Math.floor((ms % 60000) / 1000);
  return `${m} mins ${String(s).padStart(2, "0")} sec`;
}

export default function Report2() {
  const router = useRouter();
  const [s, setS] = useState<OnboardingState | null>(null);
  useEffect(() => { loadOnboarding().then(setS).catch(() => {}); }, []);
  if (!s) return <OnboardingShell step={6} totalSteps={13}
      showSkip
      onSkip={() => skipToPaywall(router)}
    ><View /></OnboardingShell>;

  const maxTime = Math.max(1, ...s.topApps.map((a) => a.totalTimeMs));

  return (
    <OnboardingShell
      step={6}
      totalSteps={13}
      primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/life-cost")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.headerCard}>
        <Ionicons name="trending-up" size={22} color={"#fff"} />
        <Text style={styles.headerText}>Report is Ready!</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>And how often do you think you pickup your phone daily?</Text>
        <View style={styles.pill}>
          <Text style={styles.pillText}>Your assumption was {s.guessPickups}x</Text>
        </View>
        <Text style={styles.bigStat}>{s.realPickupsPerDay}x</Text>
        <Text style={styles.bigStatSub}>is your daily average</Text>

        <Text style={styles.sectionTitle}>Top Distractions</Text>
        {s.topApps.slice(0, 5).map((a) => (
          <View key={a.package} style={styles.appRow}>
            <View style={styles.appIcon}>
              <Ionicons name="apps" size={18} color={colors.textSecondary} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.appRowTop}>
                <Text style={styles.appName} numberOfLines={1}>{a.appName}</Text>
                <Text style={styles.appTime}>{msToHm(a.totalTimeMs)}</Text>
              </View>
              <View style={styles.appBar}>
                <View style={[styles.appBarFill, { width: `${Math.max(4, (a.totalTimeMs / maxTime) * 100)}%` }]} />
              </View>
            </View>
          </View>
        ))}
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  headerCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.brand, borderRadius: radii.md, padding: 14, marginBottom: space.md },
  headerText: { ...typography.h2, color: "#fff" },
  card: { backgroundColor: "#fff", borderRadius: radii.lg, padding: space.lg, borderWidth: 1, borderColor: colors.border },
  cardTitle: { ...typography.h2, color: colors.textPrimary, textAlign: "center", marginBottom: space.md, fontSize: 18 },
  pill: { alignSelf: "center", paddingHorizontal: 14, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.brandDim, marginBottom: space.md },
  pillText: { color: colors.brand, fontSize: 13, fontWeight: "600" },
  bigStat: { fontSize: 56, fontWeight: "800", color: colors.brand, textAlign: "center", letterSpacing: -2 },
  bigStatSub: { textAlign: "center", color: colors.textSecondary, fontSize: 14, marginBottom: space.lg },
  sectionTitle: { ...typography.h2, color: colors.textPrimary, marginTop: space.md, marginBottom: space.md },
  appRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: space.md },
  appIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  appRowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  appName: { color: colors.textPrimary, fontSize: 15, fontWeight: "700", flex: 1 },
  appTime: { color: colors.textSecondary, fontSize: 12 },
  appBar: { height: 8, borderRadius: radii.pill, backgroundColor: colors.surfaceElevated, overflow: "hidden" },
  appBarFill: { height: "100%", borderRadius: radii.pill, backgroundColor: colors.brand },
});
