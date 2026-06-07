import { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatFocusTime, formatDuration } from "@/src/lib/time";

export default function StatsScreen() {
  const [stats, setStats] = useState<{
    total_focus_seconds: number;
    sessions_completed: number;
    longest_session_seconds: number;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const id = await getOrCreateDeviceId();
      const s = await api.stats(id);
      setStats(s);
    } catch {}
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const avg =
    stats && stats.sessions_completed > 0
      ? Math.floor(stats.total_focus_seconds / stats.sessions_completed)
      : 0;

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.brand} />}
      >
        <Text style={styles.brand}>FOCUS LEDGER</Text>
        <Text style={styles.subtitle}>The discipline you&apos;ve earned</Text>

        <View style={styles.heroCard}>
          <Text style={styles.label}>TOTAL FOCUS TIME</Text>
          <Text style={styles.hero}>
            {formatFocusTime(stats?.total_focus_seconds || 0)}
          </Text>
          <Text style={styles.caption}>
            Across {stats?.sessions_completed || 0} completed sessions
          </Text>
        </View>

        <View style={styles.row}>
          <View style={styles.smallCard}>
            <Text style={styles.label}>LONGEST</Text>
            <Text style={styles.smallValue}>
              {formatDuration(stats?.longest_session_seconds || 0)}
            </Text>
          </View>
          <View style={styles.smallCard}>
            <Text style={styles.label}>AVERAGE</Text>
            <Text style={styles.smallValue}>{formatDuration(avg)}</Text>
          </View>
        </View>

        <View style={styles.heroCard}>
          <Text style={styles.label}>SESSIONS COMPLETED</Text>
          <Text style={styles.hero}>{stats?.sessions_completed || 0}</Text>
          <Text style={styles.caption}>Every session is a vote for who you become.</Text>
        </View>

        <View style={styles.infoBlock}>
          <Text style={styles.infoTitle}>Server-Synced. Tamper-Proof.</Text>
          <Text style={styles.infoBody}>
            Your focus time is tracked against authoritative server time. Changing your
            device clock has no effect — IronLock doesn&apos;t trust your phone, only the cloud.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  brand: { ...typography.label, color: colors.textPrimary, fontSize: 13, letterSpacing: 3 },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 4, marginBottom: space.lg },
  heroCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  label: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm },
  hero: { fontSize: 44, fontWeight: "800", color: colors.brand, letterSpacing: -1.5, marginBottom: 6 },
  caption: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  row: { flexDirection: "row", gap: space.sm, marginBottom: space.md },
  smallCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
  },
  smallValue: { fontSize: 22, fontWeight: "700", color: colors.textPrimary },
  infoBlock: {
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginTop: space.md,
  },
  infoTitle: { color: colors.brand, fontWeight: "800", marginBottom: 6, letterSpacing: 0.5 },
  infoBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
});
