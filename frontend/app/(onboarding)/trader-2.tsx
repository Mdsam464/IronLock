// Trader onboarding — Stat 2: OVERTRADING is the specific killer.
// Source: Barber & Odean (2000), "Trading Is Hazardous to Your Wealth"
// — 66,465 US household brokerage accounts, 1991–1996. The most active
// 20% of traders underperformed the least active 20% by 6.5 percentage
// points annually, net of trading costs. Published in Journal of Finance.
// Also: Barber, Lee, Liu & Odean (2014), Taiwan — <1% of day traders
// outperformed net of fees.
import { View, Text, StyleSheet, Linking } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { skipToPaywall } from "@/src/lib/onboarding-store";

const CITATION_URL = "https://faculty.haas.berkeley.edu/odean/papers/returns/individual_investor_performance_final.pdf";

export default function Trader2() {
  const router = useRouter();
  return (
    <OnboardingShell
      step={3}
      totalSteps={4}
      primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/trader-3")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.iconWrap}>
        <Ionicons name="trending-down-outline" size={40} color={colors.nuclear} />
      </View>

      <Text style={styles.eyebrow}>WHERE THE MONEY GOES</Text>
      <Text style={styles.big}>−6.5%</Text>
      <Text style={styles.title}>Overtrading is the tax you pay to yourself</Text>

      <View style={styles.card}>
        <Text style={styles.cardBody}>
          Berkeley&apos;s Odean & Barber tracked{" "}
          <Text style={styles.emph}>66,465</Text> real US brokerage
          accounts. The most active 20% of traders underperformed the
          least active 20% by <Text style={styles.emph}>6.5 percentage points</Text> per
          year — every year. The only difference? How often they clicked
          &quot;buy&quot; and &quot;sell.&quot;
        </Text>
      </View>

      <View style={styles.compareRow} testID="trader-overtrade-compare">
        <View style={[styles.compareBox, styles.compareBad]}>
          <Text style={styles.compareLabel}>MOST ACTIVE 20%</Text>
          <Text style={styles.compareValue}>11.4%</Text>
          <Text style={styles.compareSub}>net annual return</Text>
        </View>
        <Ionicons name="arrow-forward" size={22} color={colors.textTertiary} />
        <View style={[styles.compareBox, styles.compareGood]}>
          <Text style={styles.compareLabel}>LEAST ACTIVE 20%</Text>
          <Text style={styles.compareValue}>17.9%</Text>
          <Text style={styles.compareSub}>net annual return</Text>
        </View>
      </View>

      <View style={styles.triggerCard}>
        <Text style={styles.triggerTitle}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.nuclear} /> The most expensive impulses
        </Text>
        <Row label="Revenge trades after a loss" cost="+40% loss rate" />
        <Row label="FOMO chases at market open" cost="worst risk/reward" />
        <Row label="Late-night crypto scrolling" cost="doubles overtrading" />
        <Row label="Weekend chart-checking" cost="Monday panic exits" />
      </View>

      <Text
        style={styles.source}
        onPress={() => Linking.openURL(CITATION_URL).catch(() => {})}
        accessibilityRole="link"
      >
        Source: Barber & Odean (2000), Journal of Finance
      </Text>
    </OnboardingShell>
  );
}

function Row({ label, cost }: { label: string; cost: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowCost}>{cost}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.nuclearDim,
    alignItems: "center",
    justifyContent: "center",
    marginTop: space.sm,
    marginBottom: space.md,
    alignSelf: "flex-start",
  },
  eyebrow: {
    ...typography.label,
    color: colors.textTertiary,
    letterSpacing: 2,
    marginBottom: 4,
  },
  big: {
    fontSize: 60,
    fontWeight: "900",
    color: colors.nuclear,
    letterSpacing: -2,
    marginTop: 4,
    marginBottom: 4,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    marginBottom: space.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.md,
  },
  cardBody: { color: colors.textPrimary, fontSize: 14, lineHeight: 22 },
  emph: { fontWeight: "800", color: colors.textPrimary },
  compareRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: space.md,
  },
  compareBox: {
    flex: 1,
    padding: space.md,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: "center",
  },
  compareBad: {
    backgroundColor: colors.nuclearDim,
    borderColor: "rgba(255,51,51,0.4)",
  },
  compareGood: {
    backgroundColor: colors.brandDim,
    borderColor: colors.borderActive,
  },
  compareLabel: {
    ...typography.label,
    color: colors.textSecondary,
    fontSize: 9,
    letterSpacing: 1,
    marginBottom: 6,
    textAlign: "center",
  },
  compareValue: {
    fontSize: 26,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: -1,
  },
  compareSub: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    fontSize: 10,
    textAlign: "center",
  },
  triggerCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.md,
  },
  triggerTitle: {
    color: colors.textPrimary,
    fontWeight: "800",
    marginBottom: space.sm,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowLabel: {
    color: colors.textPrimary,
    fontSize: 13,
    flex: 1,
  },
  rowCost: {
    color: colors.nuclear,
    fontSize: 12,
    fontWeight: "700",
  },
  source: {
    ...typography.caption,
    color: colors.brand,
    textDecorationLine: "underline",
    marginTop: space.sm,
  },
});
