// Screen 11 — Focus Goal picker
import { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { saveOnboarding, type FocusGoal } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
interface Opt { id: FocusGoal; icon: string; label: string; subtitle: string; }
const OPTIONS: Opt[] = [
  { id: "school", icon: "📚", label: "School", subtitle: "Ace your exams and assignments." },
  { id: "work", icon: "💼", label: "Work", subtitle: "Achieve deep work and hit deadlines." },
  { id: "me", icon: "🧘", label: "Time for Myself", subtitle: "Be more present and mindful." },
  { id: "family", icon: "👪", label: "Family", subtitle: "Connect with loved ones, distraction-free." },
];

export default function FocusGoalScreen() {
  const router = useRouter();
  const [pick, setPick] = useState<FocusGoal | null>(null);
  const next = async () => {
    if (!pick) return;
    await saveOnboarding({ focusGoal: pick });
    router.push("/(onboarding)/pick-blocks");
  };
  return (
    <OnboardingShell step={11} totalSteps={13} primaryLabel="CONTINUE"
      onPrimary={next} primaryDisabled={!pick} showSkip
      onSkip={() => skipToPaywall(router)}>
      <Text style={styles.h1}>Where do you want to improve your focus first?</Text>
      <Text style={styles.sub}>This simply helps us get you started. You can still explore many more features in IronLock.</Text>

      <View style={{ marginTop: space.xl }}>
        {OPTIONS.map((o) => (
          <Pressable
            key={o.id}
            style={[styles.card, pick === o.id && styles.cardActive]}
            onPress={() => setPick(o.id)}
          >
            <Text style={styles.cardIcon}>{o.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{o.label}</Text>
              <Text style={styles.cardSub}>{o.subtitle}</Text>
            </View>
            <View style={[styles.radio, pick === o.id && styles.radioActive]}>
              {pick === o.id && <View style={styles.radioDot} />}
            </View>
          </Pressable>
        ))}
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  sub: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  card: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: space.md, marginBottom: space.sm, borderWidth: 2, borderColor: "transparent" },
  cardActive: { borderColor: colors.brand, backgroundColor: colors.brandDim },
  cardIcon: { fontSize: 32 },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "800" },
  cardSub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.borderSubtle, alignItems: "center", justifyContent: "center" },
  radioActive: { borderColor: colors.brand },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand },
});
