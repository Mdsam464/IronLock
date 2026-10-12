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
  Clock3,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
} from "lucide-react-native";
import Svg, {
  Circle,
  Line,
  Polygon,
  Path,
  Rect,
  G,
  Defs,
  LinearGradient as SvgGrad,
  Stop,
  Ellipse,
} from "react-native-svg";

import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatFocusTime, formatDuration } from "@/src/lib/time";

const COLORS = {
  background: "#F5F9FD",
  white: "#FFFFFF",
  navy: "#0B1B34",
  text: "#48597B",
  muted: "#8292AA",
  blue: "#1571F3",
  blueLight: "#4D8CFF",
  blueSoft: "#EAF2FF",
  border: "#DFE6F0",
  green: "#1FCE82",
  purple: "#7555FD",
};

/* Bullseye target with an arrow striking the center (top-left logo). */
function Bullseye() {
  return (
    <Svg width={54} height={54} viewBox="0 0 48 48">
      <Defs>
        <SvgGrad id="bull" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4D8CFF" />
          <Stop offset="1" stopColor="#2878F5" />
        </SvgGrad>
      </Defs>
      <Circle cx="22" cy="26" r="18" stroke="url(#bull)" strokeWidth="4" fill="none" />
      <Circle cx="22" cy="26" r="10" stroke="url(#bull)" strokeWidth="4" fill="none" />
      <Circle cx="22" cy="26" r="3.4" fill="url(#bull)" />
      {/* arrow shaft — tail at top-right, running down into the center */}
      <Line x1="42" y1="6" x2="29" y2="19" stroke="#2878F5" strokeWidth="3.2" strokeLinecap="round" />
      {/* arrow head — tip at the bullseye center, pointing inward */}
      <Polygon points="23,25.5 31.6,22.2 25.8,16.4" fill="#1E63D8" />
      {/* fletching at the tail (top-right) */}
      <Line x1="42" y1="6" x2="36" y2="4.5" stroke="#2878F5" strokeWidth="3" strokeLinecap="round" />
      <Line x1="42" y1="6" x2="43.5" y2="12" stroke="#2878F5" strokeWidth="3" strokeLinecap="round" />
    </Svg>
  );
}

/* Two mountains with a sun behind and a flag on the taller summit. */
function MountainScene() {
  return (
    <Svg width={96} height={70} viewBox="0 0 128 92">
      <Defs>
        <SvgGrad id="mtnR" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#7DA9FF" />
          <Stop offset="1" stopColor="#2E6FE8" />
        </SvgGrad>
        <SvgGrad id="mtnL" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#C3CEFA" />
          <Stop offset="1" stopColor="#93A8F3" />
        </SvgGrad>
      </Defs>
      {/* sun */}
      <Circle cx="84" cy="34" r="17" fill="#FCE6A0" />
      <Circle cx="84" cy="34" r="17" fill="#FBD97A" opacity={0.45} />
      {/* faint clouds */}
      <Ellipse cx="16" cy="44" rx="15" ry="5" fill="#E3ECFB" />
      <Ellipse cx="116" cy="60" rx="14" ry="5" fill="#E3ECFB" />
      {/* left (shorter) mountain */}
      <Polygon points="6,86 42,46 78,86" fill="url(#mtnL)" />
      {/* right (taller) mountain */}
      <Polygon points="50,86 92,24 128,86" fill="url(#mtnR)" />
      {/* flag on the taller summit */}
      <Line x1="92" y1="24" x2="92" y2="6" stroke="#15305E" strokeWidth="2.4" strokeLinecap="round" />
      <Polygon points="92,7 108,11 92,17" fill="#2E82F8" />
    </Svg>
  );
}

/* Shield with the left half filled white (right half outline only). */
function HalfShield() {
  return (
    <Svg width={38} height={38} viewBox="0 0 24 24">
      <Path
        d="M12 2.5 L20 5.2 V11 C20 16 16.4 19.6 12 21 C7.6 19.6 4 16 4 11 V5.2 Z"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Path
        d="M12 2.5 L4 5.2 V11 C4 16 7.6 19.6 12 21 Z"
        fill="#FFFFFF"
      />
    </Svg>
  );
}

/* Blue cloud carrying a solid white padlock with a keyhole, surrounded by
   faint near-transparent cloud shapes. */
function CloudLock() {
  return (
    <Svg width={120} height={96} viewBox="0 0 120 96">
      <Defs>
        <SvgGrad id="cloudGrad" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#69A6FF" />
          <Stop offset="1" stopColor="#2E82F8" />
        </SvgGrad>
      </Defs>
      {/* faint background clouds */}
      <G opacity={0.12}>
        <Circle cx="28" cy="68" r="20" fill="#2E82F8" />
        <Circle cx="52" cy="74" r="15" fill="#2E82F8" />
        <Ellipse cx="98" cy="36" rx="20" ry="13" fill="#2E82F8" />
      </G>
      {/* main cloud */}
      <G>
        <Circle cx="70" cy="52" r="26" fill="url(#cloudGrad)" />
        <Circle cx="46" cy="60" r="18" fill="url(#cloudGrad)" />
        <Circle cx="96" cy="60" r="16" fill="url(#cloudGrad)" />
        <Rect x="40" y="60" width="60" height="20" rx="10" fill="url(#cloudGrad)" />
      </G>
      {/* solid white padlock with keyhole */}
      <Path d="M60 50 V44 a10 10 0 0 1 20 0 V50" fill="none" stroke="#FFFFFF" strokeWidth="5" />
      <Rect x="56" y="50" width="28" height="24" rx="6" fill="#FFFFFF" />
      <Circle cx="70" cy="60" r="4" fill="#2E82F8" />
      <Rect x="68.4" y="60" width="3.2" height="8" rx="1.6" fill="#2E82F8" />
    </Svg>
  );
}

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
            <View style={styles.logoContainer}>
              <Bullseye />
            </View>
            <View style={styles.headerText}>
              <Text
                style={styles.title}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                Focus Ledger
              </Text>
              <Text
                style={styles.subtitle}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                The discipline you&apos;ve earned
              </Text>
            </View>
          </View>

          {/* Mountain illustration */}
          <MountainScene />
        </View>

        {/* HERO CARD */}
        <LinearGradient
          colors={["#3E8DFA", "#2570F4"]}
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
          <View style={styles.sessionsTopRow}>
            <View style={styles.checkCircleOuter}>
              <View style={styles.checkCircle}>
                <Check size={28} color="#FFFFFF" strokeWidth={3} />
              </View>
            </View>
            <View style={styles.sessionsContent}>
              <Text style={styles.sessionsLabel}>SESSIONS COMPLETED</Text>
              <Text style={styles.sessionsNumber}>{sessionsCompleted}</Text>
            </View>
            <ChevronRight size={24} color="#7B91B5" strokeWidth={2.3} style={styles.chevron} />
          </View>
          <Text
            style={styles.sessionsDescription}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
          >
            Every session is a vote for who you become.
          </Text>
        </View>

        {/* SECURITY / SERVER SYNC */}
        <View style={styles.securityCard}>
          <View style={styles.securityIcon}>
            <HalfShield />
          </View>
          <View style={styles.securityContent}>
            <Text
              style={styles.securityTitle}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
            >
              Server-Synced. Tamper-Proof.
            </Text>
            <Text style={styles.securityText}>
              Your focus time is tracked against authoritative server time.
              Changing your device clock has no effect — IronLock doesn&apos;t
              trust your phone, only the cloud.
            </Text>
          </View>

          {/* Cloud / lock decoration */}
          <View style={styles.cloudLockContainer}>
            <CloudLock />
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
    marginBottom: 20,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 6,
  },
  logoContainer: {
    width: 50,
    height: 50,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 23,
    lineHeight: 29,
    fontWeight: "800",
    color: COLORS.navy,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.muted,
    fontWeight: "500",
  },
  /* ---------------- HERO CARD ---------------- */
  heroCard: {
    height: 215,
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
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.2,
    color: "#EEF5FF",
  },
  heroValue: {
    marginTop: 16,
    fontSize: 46,
    lineHeight: 52,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: -1.5,
  },
  heroDescription: {
    marginTop: 10,
    fontSize: 14,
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
    height: 150,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: "hidden",
    padding: 20,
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
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    color: COLORS.text,
  },
  metricValue: {
    marginTop: 5,
    fontSize: 39,
    lineHeight: 44,
    fontWeight: "900",
    color: COLORS.navy,
  },
  metricDecorationOne: {
    position: "absolute",
    width: 115,
    height: 115,
    borderRadius: 58,
    backgroundColor: "rgba(31,206,130,0.07)",
    right: -35,
    bottom: -48,
  },
  metricDecorationTwo: {
    position: "absolute",
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: "rgba(31,206,130,0.055)",
    right: 4,
    bottom: -30,
  },
  metricDecorationPurpleOne: {
    position: "absolute",
    width: 115,
    height: 115,
    borderRadius: 58,
    backgroundColor: "rgba(117,85,253,0.07)",
    right: -36,
    bottom: -48,
  },
  metricDecorationPurpleTwo: {
    position: "absolute",
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(117,85,253,0.055)",
    right: 4,
    bottom: -28,
  },
  /* ---------------- SESSIONS ---------------- */
  sessionsCard: {
    minHeight: 150,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: "#D8E6FB",
    backgroundColor: "#F4F8FF",
    flexDirection: "column",
    padding: 25,
    position: "relative",
    marginBottom: 18,
  },
  sessionsTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  checkCircleOuter: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#CFE0FC",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    marginRight: 16,
  },
  checkCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#347FEF",
    alignItems: "center",
    justifyContent: "center",
  },
  sessionsContent: {
    flex: 1,
  },
  sessionsLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: COLORS.text,
    letterSpacing: 1,
    marginTop: 3,
  },
  sessionsNumber: {
    fontSize: 39,
    lineHeight: 44,
    color: COLORS.navy,
    fontWeight: "900",
    marginTop: 5,
  },
  sessionsDescription: {
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.muted,
    fontWeight: "500",
    marginTop: 12,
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
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#3384F3",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 16,
    marginTop: 2,
  },
  securityContent: {
    flex: 1,
    paddingRight: 5,
  },
  securityTitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.blue,
    fontWeight: "800",
    marginTop: 3,
  },
  securityText: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.text,
    fontWeight: "500",
    marginTop: 12,
  },
  /* cloud */
  cloudLockContainer: {
    position: "absolute",
    right: 4,
    bottom: 2,
    width: 120,
    height: 96,
    alignItems: "flex-end",
    justifyContent: "flex-end",
  },
});
