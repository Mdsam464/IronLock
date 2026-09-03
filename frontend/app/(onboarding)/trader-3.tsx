// Trader onboarding — Stat 3: The regulator-mandated warning + pitch.
// Source: ESMA product intervention notice (2018–present) — every EU
// CFD broker must display the 74–89% figure. See ESMA35-43-1000 and
// subsequent renewals. This is regulatory disclosure — not an estimate.
//
// This screen is the last of the trader funnel. Routes downstream:
//   * intent = "trading" → grant 30-day trial + straight to Vault
//                          (bypasses the productivity flow entirely).
//   * intent = "both"    → chain into /(onboarding)/welcome to walk the
//                          classic productivity funnel first; the trial
//                          is granted when THAT flow completes.
//   * intent = null      → treat as "both" (safe default) so the user
//                          still sees the full picture.
import { View, Text, StyleSheet, Linking } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { loadOnboarding, skipToPaywall } from "@/src/lib/onboarding-store";

const CITATION_URL = "https://www.esma.europa.eu/press-news/esma-news/esma-agrees-prohibit-binary-options-and-restrict-cfds-protect-retail";

export default function Trader3() {
  const router = useRouter();

  const onContinue = async () => {
    const ob = await loadOnboarding();
    if (ob.intent === "trading") {
      // Trading-only path bypasses the productivity flow entirely.
      // Grant the 30-day trial and drop the user on the Vault — matches
      // the "automatic full access" behavior for both intents.
      await skipToPaywall(router);
      return;
    }
    // Default (both / null / productivity-that-somehow-got-here) — chain
    // into the classic productivity welcome funnel; the trial is granted
    // at the tail end (permissions.tsx finish).
    router.push("/(onboarding)/welcome");
  };

  return (
    <OnboardingShell
      step={4}
      totalSteps={4}
      primaryLabel="THIS IS ME"
      onPrimary={onContinue}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.iconWrap}>
        <Ionicons name="shield-checkmark-outline" size={40} color={colors.brand} />
      </View>

      <Text style={styles.eyebrow}>WHAT WORKS</Text>
      <Text style={styles.big}>74–89%</Text>
      <Text style={styles.title}>
        of retail CFD accounts lose money. Regulators mandate this warning for a reason.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardBody}>
          The EU securities regulator (ESMA) forces every broker to plaster
          this range on their website. Under the hood: <Text style={styles.emph}>impulse control
          </Text>, not skill, is the biggest differentiator between winners
          and the losing majority.
        </Text>
      </View>

      <View style={styles.pitchCard}>
        <Text style={styles.pitchTitle}>HOW IRONLOCK HELPS</Text>
        <PitchRow
          icon="time-outline"
          title="Market-Hours Lock"
          desc="Seal Robinhood, Coinbase, TradingView & 70+ others outside your market's open window."
        />
        <PitchRow
          icon="flame-outline"
          title="Nuclear Lock"
          desc="Commit for a full session, day, or week. No back-doors — even you can't undo it mid-lock."
        />
        <PitchRow
          icon="stats-chart-outline"
          title="Clean-session streak"
          desc="Track every session you rode to the close without touching. Reinforce the habit."
        />
        <PitchRow
          icon="lock-closed-outline"
          title="Anti-uninstall"
          desc="Once armed, IronLock can't be removed until the timer expires. That's the whole point."
        />
      </View>

      <Text
        style={styles.source}
        onPress={() => Linking.openURL(CITATION_URL).catch(() => {})}
        accessibilityRole="link"
      >
        Source: ESMA product intervention measures on CFDs
      </Text>
    </OnboardingShell>
  );
}

function PitchRow({ icon, title, desc }: {
  icon: keyof typeof Ionicons.glyphMap; title: string; desc: string;
}) {
  return (
    <View style={styles.pitchRow}>
      <View style={styles.pitchIconWrap}>
        <Ionicons name={icon} size={18} color={colors.brand} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.pitchName}>{title}</Text>
        <Text style={styles.pitchDesc}>{desc}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.brandDim,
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
    fontSize: 52,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: -2,
    marginTop: 4,
    marginBottom: 4,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    marginBottom: space.md,
    lineHeight: 30,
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
  pitchCard: {
    backgroundColor: colors.brandDim,
    borderWidth: 1,
    borderColor: colors.borderActive,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.md,
    gap: 4,
  },
  pitchTitle: {
    ...typography.label,
    color: colors.brand,
    marginBottom: space.sm,
    letterSpacing: 1.5,
  },
  pitchRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 6,
  },
  pitchIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  pitchName: {
    color: colors.textPrimary,
    fontWeight: "700",
    fontSize: 14,
  },
  pitchDesc: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  source: {
    ...typography.caption,
    color: colors.brand,
    textDecorationLine: "underline",
    marginTop: space.sm,
  },
});
