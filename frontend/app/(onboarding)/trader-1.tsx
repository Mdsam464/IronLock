// Trader onboarding — Stat 1: The devastating base rate
// Source: Chague, De-Losso & Giovannetti (2020), "Day Trading for a Living?"
// FGV EESP working paper #522/525 & SSRN 3423101. Sample: 1,551 retail
// day traders on B3 (Brazilian exchange, 2013–2015) who persisted ≥300
// sessions. 97% lost money after fees. Only 1.1% cleared minimum wage.
import { View, Text, StyleSheet, Linking } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { skipToPaywall } from "@/src/lib/onboarding-store";

const CITATION_URL = "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3423101";

export default function Trader1() {
  const router = useRouter();
  return (
    <OnboardingShell
      step={2}
      totalSteps={4}
      primaryLabel="CONTINUE"
      onPrimary={() => router.push("/(onboarding)/trader-2")}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.iconWrap}>
        <Ionicons name="warning-outline" size={40} color={colors.nuclear} />
      </View>

      <Text style={styles.eyebrow}>THE HARD TRUTH</Text>
      <Text style={styles.big}>97%</Text>
      <Text style={styles.title}>
        of persistent day traders lose money
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardBody}>
          Out of <Text style={styles.emph}>1,551</Text> retail day traders
          tracked for 300+ sessions on Brazil&apos;s B3 exchange, only{" "}
          <Text style={styles.emph}>1.1%</Text> earned more than the local
          minimum wage. The single-best trader had a std-dev over{" "}
          <Text style={styles.emph}>8×</Text> their average daily P&amp;L —
          a lifestyle indistinguishable from ruin.
        </Text>
      </View>

      <View style={styles.bulletList}>
        <Bullet
          icon="pulse-outline"
          text="The odds don't improve with practice — the researchers found no evidence of learning over time."
        />
        <Bullet
          icon="flame-outline"
          text="Revenge-trading and overtrading amplify losses — every extra trade is another chance to lose."
        />
        <Bullet
          icon="moon-outline"
          text="Most damage happens outside market hours — pre-market chasing and after-hours FOMO."
        />
      </View>

      <Text
        style={styles.source}
        onPress={() => Linking.openURL(CITATION_URL).catch(() => {})}
        accessibilityRole="link"
      >
        Source: Chague, De-Losso & Giovannetti (2020) · SSRN 3423101
      </Text>
    </OnboardingShell>
  );
}

function Bullet({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.bullet}>
      <Ionicons name={icon} size={18} color={colors.brand} style={{ marginTop: 2 }} />
      <Text style={styles.bulletText}>{text}</Text>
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
    fontSize: 64,
    fontWeight: "900",
    color: colors.nuclear,
    letterSpacing: -2,
    marginTop: 4,
    marginBottom: 4,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    marginBottom: space.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.md,
  },
  cardBody: {
    color: colors.textPrimary,
    fontSize: 14,
    lineHeight: 22,
  },
  emph: {
    fontWeight: "800",
    color: colors.textPrimary,
  },
  bulletList: { gap: 10, marginBottom: space.lg },
  bullet: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },
  bulletText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  source: {
    ...typography.caption,
    color: colors.brand,
    textDecorationLine: "underline",
    marginTop: space.sm,
  },
});
