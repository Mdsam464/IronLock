import { useCallback, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  StatusBar,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import {
  Target,
  Clock3,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Shield,
  LockKeyhole,
  Cloud,
} from "lucide-react-native";

import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatFocusTime, formatDuration } from "@/src/lib/time";

const COLORS = {
  background: "#F8FAFF",
  white: "#FFFFFF",
  navy: "#0C1935",
  text: "#17213A",
  muted: "#637392",
  blue: "#2878F5",
  blueLight: "#4D8CFF",
  blueSoft: "#EAF2FF",
  border: "#D9E5FA",
  green: "#16B98B",
  purple: "#7C6CF6",
};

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
  const sessionsCompleted = stats?.sessions_completed || 0;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={COLORS.blue}
          />
        }
      >
        {/* HEADER */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.targetContainer}>
              <Target size={48} strokeWidth={2.4} color={COLORS.blue} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>Focus Ledger</Text>
              <Text style={styles.subtitle}>The discipline you&apos;ve earned</Text>
            </View>
          </View>

          {/* Mountain illustration */}
          <View style={styles.mountainContainer}>
            <View style={styles.sun} />
            <View style={styles.mountainBack} />
            <View style={styles.mountainFront} />
            <View style={styles.flagPole}>
              <View style={styles.flag} />
            </View>
            <View style={[styles.cloud, styles.cloudOne]} />
            <View style={[styles.cloud, styles.cloudTwo]} />
          </View>
        </View>

        {/* HERO CARD */}
        <LinearGradient
          colors={["#2878F5", "#4E80F7", "#82A6F5"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroContent}>
            <Text style={styles.heroLabel}>TOTAL FOCUS TIME</Text>
            <Text style={styles.heroValue}>
              {formatFocusTime(stats?.total_focus_seconds || 0)}
            </Text>
            <Text style={styles.heroDescription}>
              Across {sessionsCompleted} completed sessions
            </Text>
          </View>

          {/* Clock graphic */}
          <View style={styles.clockOuter}>
            <View style={styles.clockMiddle}>
              <View style={styles.clockInner}>
                <Clock3 size={58} color="#FFFFFF" strokeWidth={2.7} />
              </View>
            </View>
          </View>

          {/* Decorative waves */}
          <View style={styles.waveOne} />
          <View style={styles.waveTwo} />
        </LinearGradient>

        {/* METRICS */}
        <View style={styles.metricsRow}>
          {/* Longest */}
          <View style={[styles.metricCard, styles.longestCard]}>
            <View style={styles.metricIconGreen}>
              <CalendarDays size={26} color={COLORS.green} strokeWidth={2.3} />
            </View>
            <Text style={styles.metricLabel}>LONGEST</Text>
            <Text style={styles.metricValue}>
              {formatDuration(stats?.longest_session_seconds || 0)}
            </Text>
            <View style={styles.metricDecorationOne} />
            <View style={styles.metricDecorationTwo} />
          </View>

          {/* Average */}
          <View style={[styles.metricCard, styles.averageCard]}>
            <View style={styles.metricIconPurple}>
              <ChartNoAxesCombined size={26} color={COLORS.purple} strokeWidth={2.3} />
            </View>
            <Text style={styles.metricLabel}>AVERAGE</Text>
            <Text style={styles.metricValue}>{formatDuration(avg)}</Text>
            <View style={styles.metricDecorationPurpleOne} />
            <View style={styles.metricDecorationPurpleTwo} />
          </View>
        </View>

        {/* SESSIONS COMPLETED */}
        <View style={styles.sessionsCard}>
          <View style={styles.checkCircleOuter}>
            <View style={styles.checkCircle}>
              <Check size={30} color="#FFFFFF" strokeWidth={3} />
            </View>
          </View>
          <View style={styles.sessionsContent}>
            <Text style={styles.sessionsLabel}>SESSIONS COMPLETED</Text>
            <Text style={styles.sessionsNumber}>{sessionsCompleted}</Text>
            <Text style={styles.sessionsDescription}>
              Every session is a vote for who you become.
            </Text>
          </View>
          <ChevronRight size={29} color="#7B91B5" strokeWidth={2.3} style={styles.chevron} />
        </View>

        {/* SECURITY / SERVER SYNC */}
        <View style={styles.securityCard}>
          <View style={styles.securityIcon}>
            <Shield size={42} color="#FFFFFF" strokeWidth={1.9} />
          </View>
          <View style={styles.securityContent}>
            <Text style={styles.securityTitle}>Server-Synced. Tamper-Proof.</Text>
            <Text style={styles.securityText}>
              Your focus time is tracked against authoritative server time.
              Changing your device clock has no effect — IronLock doesn&apos;t
              trust your phone, only the cloud.
            </Text>
          </View>

          {/* Cloud / lock decoration */}
          <View style={styles.cloudLockContainer}>
            <View style={styles.cloudDecorationOne} />
            <View style={styles.cloudDecorationTwo} />
            <View style={styles.blueCloud}>
              <Cloud size={68} color="#2E82F8" fill="#2E82F8" strokeWidth={1} />
              <View style={styles.cloudLock}>
                <LockKeyhole size={24} color="#FFFFFF" strokeWidth={2.5} />
              </View>
            </View>
          </View>
        </View>

        <View style={{ height: 25 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

/* ========================================================= */
/* STYLES */
/* ========================================================= */
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  /* ---------------- HEADER ---------------- */
  header: {
    minHeight: 130,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  targetContainer: {
    width: 62,
    height: 62,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 11,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: "800",
    color: COLORS.navy,
    letterSpacing: -0.7,
  },
  subtitle: {
    marginTop: 3,
    fontSize: 17,
    lineHeight: 23,
    color: COLORS.muted,
    fontWeight: "500",
  },
  /* ---------------- MOUNTAINS ---------------- */
  mountainContainer: {
    width: 115,
    height: 125,
    position: "relative",
    marginLeft: 5,
  },
  sun: {
    position: "absolute",
    width: 45,
    height: 45,
    borderRadius: 23,
    backgroundColor: "#FFD26A",
    top: 19,
    right: 21,
  },
  mountainBack: {
    position: "absolute",
    width: 70,
    height: 70,
    backgroundColor: "#9287F4",
    transform: [{ rotate: "45deg" }],
    left: 8,
    top: 52,
    borderRadius: 4,
  },
  mountainFront: {
    position: "absolute",
    width: 83,
    height: 83,
    backgroundColor: "#367BF1",
    transform: [{ rotate: "45deg" }],
    right: 3,
    top: 43,
    borderRadius: 4,
  },
  flagPole: {
    position: "absolute",
    height: 80,
    width: 2,
    backgroundColor: "#163B80",
    right: 34,
    top: 0,
  },
  flag: {
    position: "absolute",
    top: 1,
    left: 2,
    width: 30,
    height: 19,
    backgroundColor: "#377BF2",
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  cloud: {
    position: "absolute",
    height: 12,
    width: 32,
    backgroundColor: "#DFE9FA",
    borderRadius: 10,
  },
  cloudOne: {
    top: 49,
    left: -4,
  },
  cloudTwo: {
    top: 68,
    right: -5,
  },
  /* ---------------- HERO CARD ---------------- */
  heroCard: {
    height: 296,
    borderRadius: 26,
    overflow: "hidden",
    position: "relative",
    marginBottom: 18,
    elevation: 5,
    shadowColor: "#377EF5",
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
  },
  heroContent: {
    padding: 27,
    zIndex: 5,
  },
  heroLabel: {
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: 2.2,
    color: "#EEF5FF",
  },
  heroValue: {
    marginTop: 20,
    fontSize: 68,
    lineHeight: 74,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: -2.5,
  },
  heroDescription: {
    marginTop: 10,
    fontSize: 17,
    color: "#FFFFFF",
    fontWeight: "500",
  },
  /* Clock */
  clockOuter: {
    position: "absolute",
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 11,
    borderColor: "rgba(255,255,255,0.23)",
    right: 22,
    top: 47,
    alignItems: "center",
    justifyContent: "center",
  },
  clockMiddle: {
    width: 94,
    height: 94,
    borderRadius: 47,
    borderWidth: 5,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  clockInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  /* Decorative hero waves */
  waveOne: {
    position: "absolute",
    width: 280,
    height: 100,
    borderRadius: 100,
    backgroundColor: "rgba(255,255,255,0.09)",
    right: -55,
    bottom: -45,
    transform: [{ rotate: "-10deg" }],
  },
  waveTwo: {
    position: "absolute",
    width: 230,
    height: 80,
    borderRadius: 100,
    backgroundColor: "rgba(255,255,255,0.08)",
    right: -40,
    bottom: -27,
    transform: [{ rotate: "-14deg" }],
  },
  /* ---------------- METRICS ---------------- */
  metricsRow: {
    flexDirection: "row",
    gap: 16,
    marginBottom: 18,
  },
  metricCard: {
    flex: 1,
    height: 180,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: "hidden",
    padding: 24,
    position: "relative",
  },
  longestCard: {
    backgroundColor: "#F1FBF9",
    borderColor: "#CDEFE7",
  },
  averageCard: {
    backgroundColor: "#F6F3FF",
    borderColor: "#E2DDFE",
  },
  metricIconGreen: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#DEF6EF",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  metricIconPurple: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#ECE7FE",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  metricLabel: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 2,
    color: "#516684",
  },
  metricValue: {
    marginTop: 9,
    fontSize: 52,
    lineHeight: 57,
    fontWeight: "800",
    color: COLORS.navy,
    letterSpacing: -1.5,
  },
  metricDecorationOne: {
    position: "absolute",
    width: 115,
    height: 115,
    borderRadius: 58,
    backgroundColor: "rgba(38,190,150,0.07)",
    right: -35,
    bottom: -48,
  },
  metricDecorationTwo: {
    position: "absolute",
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: "rgba(38,190,150,0.055)",
    right: 4,
    bottom: -30,
  },
  metricDecorationPurpleOne: {
    position: "absolute",
    width: 115,
    height: 115,
    borderRadius: 58,
    backgroundColor: "rgba(124,108,246,0.07)",
    right: -36,
    bottom: -48,
  },
  metricDecorationPurpleTwo: {
    position: "absolute",
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(124,108,246,0.055)",
    right: 4,
    bottom: -28,
  },
  /* ---------------- SESSIONS ---------------- */
  sessionsCard: {
    minHeight: 190,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: "#D8E6FB",
    backgroundColor: "#F4F8FF",
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 25,
    position: "relative",
    marginBottom: 18,
  },
  checkCircleOuter: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: "#CFE0FC",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    marginRight: 21,
  },
  checkCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#347FEF",
    alignItems: "center",
    justifyContent: "center",
  },
  sessionsContent: {
    flex: 1,
  },
  sessionsLabel: {
    fontSize: 16,
    fontWeight: "800",
    color: "#4C6487",
    letterSpacing: 1.7,
    marginTop: 3,
  },
  sessionsNumber: {
    fontSize: 58,
    lineHeight: 62,
    color: COLORS.navy,
    fontWeight: "800",
    marginTop: 4,
  },
  sessionsDescription: {
    fontSize: 16,
    lineHeight: 23,
    color: "#7185A5",
    fontWeight: "500",
    paddingRight: 5,
  },
  chevron: {
    marginTop: 15,
  },
  /* ---------------- SECURITY ---------------- */
  securityCard: {
    minHeight: 280,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: "#BCD8FF",
    backgroundColor: "#F1F7FF",
    padding: 25,
    flexDirection: "row",
    position: "relative",
    overflow: "hidden",
  },
  securityIcon: {
    width: 65,
    height: 65,
    borderRadius: 33,
    backgroundColor: "#3384F3",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 20,
    marginTop: 2,
  },
  securityContent: {
    flex: 1,
    paddingRight: 5,
  },
  securityTitle: {
    fontSize: 19,
    lineHeight: 25,
    color: "#2878ED",
    fontWeight: "800",
    marginTop: 3,
  },
  securityText: {
    fontSize: 16,
    lineHeight: 25,
    color: "#5D7292",
    fontWeight: "500",
    marginTop: 12,
  },
  /* cloud */
  cloudLockContainer: {
    position: "absolute",
    right: 7,
    bottom: -3,
    width: 135,
    height: 100,
  },
  cloudDecorationOne: {
    position: "absolute",
    width: 83,
    height: 83,
    borderRadius: 42,
    backgroundColor: "rgba(77,140,255,0.08)",
    right: 23,
    bottom: -32,
  },
  cloudDecorationTwo: {
    position: "absolute",
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: "rgba(77,140,255,0.08)",
    right: 65,
    bottom: -23,
  },
  blueCloud: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 86,
    height: 70,
    alignItems: "center",
    justifyContent: "center",
  },
  cloudLock: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    top: 24,
  },
});
