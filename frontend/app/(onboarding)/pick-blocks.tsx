// Screen 12 — Pick blocks (top distractions pre-checked)
import { useState, useEffect } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import { loadOnboarding, saveOnboarding, type TopApp } from "@/src/lib/onboarding-store";

import { skipToPaywall } from "@/src/lib/onboarding-store";
export default function PickBlocks() {
  const router = useRouter();
  const [apps, setApps] = useState<TopApp[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadOnboarding()
      .then((s) => {
        setApps(s.topApps);
        // Pre-check the top 3
        setSelected(new Set(s.topApps.slice(0, 3).map((a) => a.package)));
      })
      .catch(() => {});
  }, []);

  const toggle = (pkg: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(pkg)) n.delete(pkg);
      else n.add(pkg);
      return n;
    });
  };

  const confirm = async () => {
    await saveOnboarding({ blockedPackages: Array.from(selected) });
    router.push("/(onboarding)/permissions");
  };

  return (
    <OnboardingShell step={12} totalSteps={13} primaryLabel="CONFIRM SELECTION"
      onPrimary={confirm} showSkip onSkip={() => skipToPaywall(router)}>
      <Text style={styles.h1}>Let&apos;s block your biggest distractions.</Text>
      <Text style={styles.sub}>We&apos;ve pre-selected a few common ones.</Text>

      <View style={{ marginTop: space.lg }}>
        {apps.map((a) => {
          const on = selected.has(a.package);
          return (
            <Pressable key={a.package} style={styles.row} onPress={() => toggle(a.package)}>
              <View style={styles.appIcon}>
                <Ionicons name="apps" size={18} color={colors.textSecondary} />
              </View>
              <Text style={styles.appName}>{a.appName}</Text>
              <View style={[styles.check, on && styles.checkOn]}>
                {on && <Ionicons name="checkmark" size={18} color="#fff" />}
              </View>
            </Pressable>
          );
        })}
        {apps.length === 0 && (
          <Text style={{ color: colors.textSecondary, textAlign: "center", marginTop: space.xl }}>
            No usage data yet — we&apos;ll add distractions here after your first day.
          </Text>
        )}
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  sub: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: space.md, marginBottom: space.sm },
  appIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceElevated, alignItems: "center", justifyContent: "center" },
  appName: { flex: 1, color: colors.textPrimary, fontSize: 16, fontWeight: "600" },
  check: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: colors.borderSubtle, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: colors.brand, borderColor: colors.brand },
});
