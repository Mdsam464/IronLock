import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  Image,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import {
  Clock3,
  CalendarDays,
  Rocket,
  Hourglass,
  Target,
  AlertCircle,
  Accessibility,
  Smartphone,
  Layers,
  BatteryCharging,
  ChevronRight,
  TrendingUp,
  Ban,
  Check,
  Eye,
  Zap,
  Flame,
  Lock,
} from "lucide-react-native";

import { colors, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatFocusTime, formatDuration } from "@/src/lib/time";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { WatchAdCard } from "@/src/components/WatchAdCard";
import { SilentBoundary } from "@/src/components/SilentBoundary";
import { analytics } from "@/src/lib/analytics";
import { loadOnboarding, type UserIntent } from "@/src/lib/onboarding-store";
import { buyDayPass, type DayPassTier } from "@/src/lib/day-pass";

// ---- Reference palette (sampled from user screenshot 'Ironlock Vault 1A') ----
const BLUE = "#1571F3";
const DARK = "#0B1B34";
const TEXT = "#48597B";
const MUTED = "#8292AA";
const BG = "#F5F9FD";
const CARD = "#FFFFFF";
const BORDER = "#DFE6F0";
const GREEN = "#1FCE82";
const PURPLE = "#7555FD";

// ---- Preset "Quick Nuclear Lock" tiles ----
// Each tile carries its icon + tint so the 2x2 grid stays scannable at a
// glance. Tapping any preset prefills /lock-setup with that duration so
// the user still gets one confirmation tap before we ship them into the
// blackout screen.
const QUICK_LOCKS: {
  label: string;
  seconds: number;
  Icon: typeof Clock3;
  tint: string;
}[] = [
  { label: "1 Hour", seconds: 3600, Icon: Clock3, tint: BLUE },
  { label: "4 Hours", seconds: 14400, Icon: Clock3, tint: BLUE },
  { label: "1 Day", seconds: 86400, Icon: CalendarDays, tint: BLUE },
  { label: "7 Days", seconds: 604800, Icon: CalendarDays, tint: PURPLE },
];

export default function Dashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [stats, setStats] = useState<{
    total_focus_seconds: number;
    sessions_completed: number;
    longest_session_seconds: number;
  } | null>(null);
  const [premium, setPremium] = useState<{
    active: boolean;
    tier: string | null;
    current_period_end?: string | null;
    is_trial?: boolean;
    trial_consumed?: boolean;
    is_trial_expired?: boolean;
    trial_ends_at?: string | null;
    trial_started_at?: string | null;
  } | null>(null);
  const [quote, setQuote] = useState("");
  const [streak, setStreak] = useState<{
    clean_sessions_week: number;
    clean_sessions_today: number;
    current_streak_days: number;
  } | null>(null);
  const [intent, setIntent] = useState<UserIntent | null>(null);
  // Live tick — drives the day-pass + trial countdown chips. 30s cadence
  // is plenty for a "days left" display and won't drain battery.
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // ---- Extend-pass modal ----
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendBusy, setExtendBusy] = useState<DayPassTier | null>(null);
  const [dayPassPricing, setDayPassPricing] = useState<{
    tier: DayPassTier; label: string; duration_days: number; amount_display: string;
  }[] | null>(null);

  const openExtend = useCallback(async () => {
    setExtendOpen(true);
    analytics.logEvent("day_pass_extend_opened");
    if (dayPassPricing) return;
    try {
      const region = (Intl.DateTimeFormat().resolvedOptions().timeZone || "").toLowerCase();
      const currency: "inr" | "usd" = /kolkata|calcutta|delhi|mumbai/.test(region) ? "inr" : "usd";
      const p = await api.pricing(currency);
      const passes = (p.day_passes || []).map((d) => ({
        tier: d.tier as DayPassTier,
        label: d.label,
        duration_days: d.duration_days,
        amount_display: d.amount_display,
      }));
      setDayPassPricing(passes);
    } catch { /* leave modal without prices — user can retry */ }
  }, [dayPassPricing]);

  const doExtend = useCallback(async (tier: DayPassTier) => {
    if (extendBusy) return;
    setExtendBusy(tier);
    try {
      const res = await buyDayPass(tier, "vault_countdown");
      if (!res.ok) {
        Alert.alert("Couldn't extend", res.error || "Please try again.");
        return;
      }
      await load();
      setExtendOpen(false);
    } finally {
      setExtendBusy(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extendBusy]);

  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [perms, setPerms] = useState<{
    accessibility: boolean;
    deviceAdmin: boolean;
    overlay: boolean;
    battery: boolean;
  } | null>(null);

  const checkPerms = useCallback(async () => {
    if (!NATIVE_AVAILABLE) {
      setPerms(null);
      return;
    }
    try {
      const [accessibility, deviceAdmin, overlay, battery] = await Promise.all([
        native.isAccessibilityEnabled().catch(() => false),
        native.isDeviceAdminActive().catch(() => false),
        native.isOverlayPermissionGranted().catch(() => false),
        native.isBatteryOptimizationIgnored().catch(() => false),
      ]);
      setPerms({ accessibility, deviceAdmin, overlay, battery });
    } catch {}
  }, []);

  const load = useCallback(async () => {
    try {
      const id = await getOrCreateDeviceId();
      setDeviceId(id);
      const tzOffset = -new Date().getTimezoneOffset();
      const [s, p, q, status, st, ob] = await Promise.all([
        api.stats(id).catch(() => null),
        api.premiumStatus(id).catch(() => null),
        api.randomQuote().catch(() => ({ quote: "" })),
        api.lockStatus(id).catch(() => null),
        api.lockStreak(id, tzOffset).catch(() => null),
        loadOnboarding().catch(() => null),
      ]);
      if (s) setStats(s);
      if (p) setPremium(p);
      if (q) setQuote(q.quote || "");
      if (st) setStreak(st);
      if (ob) setIntent(ob.intent ?? null);
      if (p && !p.active && p.trial_consumed) {
        try {
          const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
          const ack = await AsyncStorage.getItem("ironlock.trial_paywall_acknowledged");
          if (!ack) {
            router.replace("/paywall" as any);
            return;
          }
        } catch { /* fall through */ }
      }
      if (status && (status as any).active) {
        router.replace("/lock-active");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      load();
      checkPerms();
    }, [load, checkPerms]),
  );

  useEffect(() => {
    load();
    checkPerms();
  }, [load, checkPerms]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  if (loading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ActivityIndicator color={BLUE} style={{ marginTop: 80 }} />
      </View>
    );
  }

  // Trader mode drives the Market-Hours CTA (traders always see the
  // solid-blue card; other intents see the plain grey link variant).
  const traderMode = intent === "trading" || intent === "both";

  return (
    <View style={styles.root}>
      {/* ================== NAVY HEADER (fixed band) ==================
          Dark-blue gradient band with a shield badge on the left and a
          filled PRO pill + kebab on the right. The status hero card
          below overlaps its rounded bottom edge. */}
      <LinearGradient
        colors={["#1E4C97", "#0D2757"]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 16 }]}
      >
        <View style={styles.brandContainer}>
          <View style={styles.shieldWrap}>
            <Ionicons name="shield" size={54} color="#3B7DF5" />
            <Ionicons name="lock-closed" size={20} color="#FFFFFF" style={styles.shieldLock} />
          </View>
          <View>
            <Text style={styles.brand}>IRONLOCK</Text>
            <Text style={styles.headerSubtitle}>The Vault Is Open</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <View style={styles.proButton} testID="premium-badge">
            <Ionicons name="diamond" size={13} color="#FFFFFF" />
            <Text style={styles.proText}>
              {premium?.tier === "lifetime" ? "LIFETIME" : "PRO"}
            </Text>
          </View>
          <Pressable
            hitSlop={12}
            onPress={() => router.push("/settings" as any)}
            testID="header-settings-button"
          >
            <Ionicons name="ellipsis-horizontal" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
      </LinearGradient>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scrollView}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BLUE} />
        }
      >
        {/* ================== STATUS HERO CARD ================== */}
        <View style={styles.statusCard} testID="dashboard-status-card">
          <View style={styles.statusGlow} />
          <View style={styles.statusIcon}>
            <MaterialCommunityIcons name="lock-open-variant" size={46} color="#FFFFFF" />
          </View>
          <View style={styles.statusContent}>
            <View style={styles.unlockedBadge}>
              <View style={styles.greenDot} />
              <Text style={styles.unlockedText}>UNLOCKED</Text>
            </View>
            <Text style={styles.statusTitle} testID="dashboard-status-label">No active lock.</Text>
            <Text style={styles.statusDescription}>Your discipline is yours to choose.</Text>
            <View style={styles.systemStatus}>
              <View style={styles.systemDot} />
              <Text style={styles.systemText}>All systems calm</Text>
            </View>
          </View>
        </View>

        {/* ================== STATS ROW ================== */}
        <View style={styles.statsRow}>
          <View style={styles.statCard} testID="total-time-saved-metric">
            <View style={[styles.statIcon, { backgroundColor: BLUE }]}>
              <Ionicons name="time" size={26} color="#FFFFFF" />
            </View>
            <Text style={styles.statTitle}>FOCUS TIME SAVED</Text>
            <Text style={styles.statValue}>{formatFocusTime(stats?.total_focus_seconds || 0)}</Text>
            <Text style={styles.statSubtitle}>
              {stats?.sessions_completed || 0} sessions completed
            </Text>
          </View>
          <View style={styles.statCard}>
            <View style={[styles.statIcon, { backgroundColor: PURPLE }]}>
              <Ionicons name="calendar" size={24} color="#FFFFFF" />
            </View>
            <Text style={styles.statTitle}>LONGEST</Text>
            <Text style={styles.statValue}>{formatDuration(stats?.longest_session_seconds || 0)}</Text>
          </View>
        </View>

        {/* ================== TRIAL COUNTDOWN BANNER ================== */}
        {premium?.is_trial && (() => {
          const endStr = premium.trial_ends_at || premium.current_period_end;
          const endMs = endStr ? Date.parse(endStr) : NaN;
          const remainMs = endMs - nowTick;
          if (!isFinite(endMs) || remainMs <= 0) return null;
          const totalMin = Math.floor(remainMs / 60000);
          const days = Math.floor(totalMin / (60 * 24));
          const hours = Math.floor((totalMin % (60 * 24)) / 60);
          const minutes = totalMin % 60;
          const chunks: string[] = [];
          if (days > 0) chunks.push(`${days} day${days === 1 ? "" : "s"}`);
          if (hours > 0 || days > 0) chunks.push(`${hours}h`);
          chunks.push(`${minutes}m`);
          const runningLow = remainMs <= 2 * 24 * 60 * 60 * 1000;
          const startMs = premium.trial_started_at ? Date.parse(premium.trial_started_at) : NaN;
          const trialLenDays = isFinite(startMs) && isFinite(endMs)
            ? Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)))
            : 30;
          return (
            <LinearGradient
              colors={runningLow ? ["#F87171", "#DC2626"] : ["#3E8DFA", "#2570F4"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.trialCard}
              testID="free-trial-chip"
            >
              <View style={styles.trialIcon}>
                {runningLow ? (
                  <Hourglass size={27} color="#FFFFFF" strokeWidth={2} />
                ) : (
                  <Rocket size={27} color="#FFFFFF" strokeWidth={2} />
                )}
              </View>
              <View style={styles.trialContent}>
                <Text testID="trial-reminder-title" style={styles.trialTitle}>
                  {runningLow ? remainMs <= 86400000 ? "TRIAL ENDS WITHIN 1 DAY" : "TRIAL ENDS WITHIN 2 DAYS" : `${trialLenDays}-DAY FREE TRIAL`}
                </Text>
                <Text style={styles.trialTime} testID="trial-remaining">
                  {chunks.join(" · ")} left
                </Text>
                <Text testID="trial-exact-end-date" style={styles.trialTitle}>{`Ends ${new Date(endMs).toLocaleDateString()} · No auto-charge`}</Text>
              </View>
              <Pressable
                onPress={() => router.push("/paywall" as any)}
                style={styles.upgradeButton}
                testID="trial-upgrade"
              >
                <Text style={styles.upgradeText}>Upgrade</Text>
                <ChevronRight size={17} color={BLUE} />
              </Pressable>
            </LinearGradient>
          );
        })()}

        {/* ================== DAY-PASS COUNTDOWN ================== */}
        {(() => {
          const tier = premium?.tier;
          const cpe = premium?.current_period_end;
          if (!premium?.active || !cpe) return null;
          if (tier !== "day1" && tier !== "day3" && tier !== "day7") return null;
          const endMs = Date.parse(cpe);
          const remainMs = endMs - nowTick;
          if (!isFinite(endMs) || remainMs <= 0) return null;
          const totalMin = Math.floor(remainMs / 60000);
          const days = Math.floor(totalMin / (60 * 24));
          const hours = Math.floor((totalMin % (60 * 24)) / 60);
          const minutes = totalMin % 60;
          const chunks: string[] = [];
          if (days > 0) chunks.push(`${days} day${days === 1 ? "" : "s"}`);
          if (hours > 0 || days > 0) chunks.push(`${hours}h`);
          chunks.push(`${minutes}m`);
          const passLabel = tier === "day1" ? "1-DAY PASS" : tier === "day3" ? "3-DAY PASS" : "7-DAY PASS";
          const runningLow = remainMs < 24 * 60 * 60 * 1000;
          return (
            <LinearGradient
              colors={runningLow ? ["#F87171", "#DC2626"] : ["#3E8DFA", "#2570F4"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.trialCard}
              testID="day-pass-countdown"
            >
              <View style={styles.trialIcon}>
                {runningLow ? (
                  <Hourglass size={27} color="#FFFFFF" strokeWidth={2} />
                ) : (
                  <Zap size={27} color="#FFFFFF" strokeWidth={2} />
                )}
              </View>
              <View style={styles.trialContent}>
                <Text style={styles.trialTitle}>{passLabel}</Text>
                <Text style={styles.trialTime} testID="day-pass-remaining">
                  {chunks.join(" · ")} left
                </Text>
              </View>
              <Pressable onPress={openExtend} style={styles.upgradeButton} testID="day-pass-extend">
                <Text style={styles.upgradeText}>Extend</Text>
                <ChevronRight size={17} color={BLUE} />
              </Pressable>
            </LinearGradient>
          );
        })()}

        {/* ================== QUOTE CARD ================== */}
        {!!quote && (
          <View style={styles.quoteCard} testID="dashboard-quote">
            <View style={styles.quoteLine} />
            <Target size={24} color={BLUE} style={styles.quoteIcon} />
            <Text style={styles.quoteText}>{quote}</Text>
          </View>
        )}

        {/* ================== STREAK CARD ================== */}
        {streak && streak.clean_sessions_week > 0 && (
          <View style={styles.streakCard} testID="trading-streak-widget">
            <View style={styles.streakIconWrap}>
              <Flame size={20} color="#F59E0B" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.streakBig} testID="streak-headline">
                {streak.clean_sessions_week} clean session
                {streak.clean_sessions_week === 1 ? "" : "s"} this week
              </Text>
              <Text style={styles.streakSub}>
                {streak.current_streak_days > 1
                  ? `🔥 ${streak.current_streak_days}-day streak · keep the discipline compounding`
                  : streak.clean_sessions_today > 0
                    ? "Today's lock complete · one more tomorrow to start a streak"
                    : "Set one lock today to start a streak"}
              </Text>
            </View>
          </View>
        )}

        {/* ================== PERMISSIONS NEEDED ================== */}
        {NATIVE_AVAILABLE && perms && (() => {
          const items: {
            key: keyof typeof perms;
            label: string;
            hint: string;
            Icon: typeof Accessibility;
            fix: () => void;
          }[] = [
            {
              key: "accessibility",
              label: "Accessibility Service",
              hint: "Installed apps > IronLock > Toggle ON",
              Icon: Accessibility,
              fix: () => native.openAccessibilitySettings(),
            },
            {
              key: "deviceAdmin",
              label: "Device Administrator",
              hint: "Enable device administrator",
              Icon: Smartphone,
              fix: async () => {
                try { await native.requestDeviceAdmin(); } catch {}
                setTimeout(() => {
                  Alert.alert(
                    "Activating Device Admin",
                    "If the Device admin activation dialog didn't appear, your phone (especially Samsung Knox) may have blocked it.\n\n" +
                    "Tap \"Open Security Settings\" below, then go to:\n" +
                    "Other security settings → Device admin apps → IronLock → Enable.",
                    [
                      { text: "Done", style: "cancel" },
                      { text: "Open Security Settings", onPress: () => native.openDeviceAdminSettings().catch(() => {}) },
                    ],
                  );
                }, 800);
              },
            },
            {
              key: "overlay",
              label: "Display Over Other Apps",
              hint: "Allow draw over other apps",
              Icon: Layers,
              fix: () => native.requestOverlayPermission(),
            },
            {
              key: "battery",
              label: "Battery Optimization Off",
              hint: "Keep it off for stable blocking",
              Icon: BatteryCharging,
              fix: () => native.requestBatteryOptimizationExemption(),
            },
          ];
          const missing = items.filter((i) => !perms[i.key]);
          if (missing.length === 0) return null;
          return (
            <View style={styles.permissionsCard} testID="permission-status-card">
              <View style={styles.permissionsHeader}>
                <View style={styles.alertIcon}>
                  <AlertCircle size={22} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.permissionsTitle}>PERMISSIONS NEEDED</Text>
                  <Text style={styles.permissionsDescription}>
                    Tap each missing item below to grant. The lock works best with all 4.
                  </Text>
                </View>
              </View>
              <View style={styles.permissionList}>
                {missing.map((it, idx) => (
                  <Pressable
                    key={it.key}
                    style={[styles.permissionRow, idx === missing.length - 1 && styles.permissionRowLast]}
                    onPress={async () => {
                      try { await it.fix(); } catch {}
                      setTimeout(checkPerms, 2500);
                    }}
                    testID={`perm-row-${it.key}`}
                  >
                    <View style={styles.permissionIcon}>
                      <it.Icon size={20} color="#FFFFFF" />
                    </View>
                    <View style={styles.permissionText}>
                      <Text style={styles.permissionTitle}>{it.label}</Text>
                      <Text style={styles.permissionSubtitle} testID={`perm-hint-${it.key}`}>{it.hint}</Text>
                    </View>
                    <Text style={styles.fixText}>Fix</Text>
                    <ChevronRight size={19} color="#1857F3" />
                  </Pressable>
                ))}
              </View>
            </View>
          );
        })()}

        {/* ================== QUICK NUCLEAR LOCK ================== */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIcon}>
              <Zap size={22} color={BLUE} fill={BLUE} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>QUICK NUCLEAR LOCK</Text>
              <Text style={styles.sectionSubtitle}>Lock everything. Stay focused.</Text>
            </View>
          </View>
          <View style={styles.lockGrid}>
            {QUICK_LOCKS.map((q) => (
              <Pressable
                key={q.label}
                style={({ pressed }) => [styles.lockOption, pressed && styles.pressed]}
                onPress={() =>
                  router.push({
                    pathname: "/lock-setup" as any,
                    params: { seconds: String(q.seconds), preset: `quick_${q.seconds}` },
                  })
                }
                testID={`quick-lock-button-${q.seconds}`}
              >
                <View style={styles.lockOptionIcon}>
                  <q.Icon size={24} color={q.tint} style={[styles.lockIconShadow, { color: q.tint }]} />
                  <q.Icon size={24} color={q.tint} />
                </View>
                <Text style={styles.lockOptionText}>{q.label}</Text>
                <Lock size={19} color="#173257" strokeWidth={2.5} style={styles.lockOptionAdorn} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* ================== SMART TRADING LOCK (traders) ================== */}
        {traderMode && (
          <Pressable
            onPress={() => {
              analytics.logEvent("smart_trading_lock_cta_tapped", { trader_mode: true });
              router.push("/smart-trading-lock" as any);
            }}
            testID="smart-trading-lock-button"
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <LinearGradient
              colors={["#4FA1FC", "#2C80F6"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.marketCard}
            >
              <View style={styles.marketIcon}>
                <TrendingUp size={28} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <View style={styles.marketContent}>
                <Text style={styles.marketTitle}>SMART TRADING LOCK</Text>
                <Text style={styles.marketSubtitle}>Trade limits, market-hours seal & strict mode</Text>
              </View>
              <ChevronRight size={28} color="#FFFFFF" />
            </LinearGradient>
          </Pressable>
        )}

        {/* ================== DAILY TRADING PLAN (traders) ================== */}
        {traderMode && (
          <Pressable
            onPress={() => {
              analytics.logEvent("daily_trading_plan_cta_tapped", { trader_mode: true });
              router.push("/daily-trading-plan" as any);
            }}
            testID="daily-trading-plan-button"
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <LinearGradient
              colors={["#2BB6A3", "#17907F"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.marketCard}
            >
              <View style={styles.marketIcon}>
                <Target size={28} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <View style={styles.marketContent}>
                <Text style={styles.marketTitle}>DAILY TRADING PLAN</Text>
                <Text style={styles.marketSubtitle}>Sessions, time & stop-time · see today&apos;s status</Text>
              </View>
              <ChevronRight size={28} color="#FFFFFF" />
            </LinearGradient>
          </Pressable>
        )}

        {/* ================== CUSTOM LOCK CTA ================== */}
        <Pressable
          onPress={() => router.push("/lock-setup" as any)}
          testID="custom-lock-button"
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <LinearGradient
            colors={["#2A7CF4", "#1C6BEC"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.customLockButton}
          >
            <Lock size={20} color="#FFFFFF" />
            <Text style={styles.customLockText}>CUSTOM LOCK</Text>
            <ChevronRight size={23} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>

        {/* ================== FEATURES CARD ================== */}
        <Pressable onPress={() => router.push("/my-plan")} testID="open-saved-plan" style={({ pressed }) => [styles.featureRow, pressed && styles.pressed]}>
          <View style={styles.featureText}><Text style={styles.featureTitle}>MY GOALS & RULES</Text><Text style={styles.featureSubtitle}>Start a saved focus session or track your daily trade goal.</Text></View>
          <ChevronRight size={23} color="#2A7CF4" />
        </Pressable>
        <View style={styles.featuresCard}>
          <View style={styles.featuresHeader}>
            <View style={styles.featuresHeaderIcon}>
              <View style={styles.gridDot} />
              <View style={styles.gridDot} />
              <View style={styles.gridDot} />
              <View style={styles.gridDot} />
            </View>
            <Text style={styles.featuresTitle}>FEATURES</Text>
          </View>
          <Pressable
            style={({ pressed }) => [styles.featureRow, pressed && styles.pressed]}
            onPress={() => router.push("/blocklist" as any)}
            testID="open-blocklist"
          >
            <View style={[styles.featureIcon, { backgroundColor: "#FDE6E8" }]}>
              <Ban size={22} color="#F2263C" />
            </View>
            <View style={styles.featureText}>
              <Text style={styles.featureTitle}>Blocklist</Text>
              <Text style={styles.featureSubtitle}>Manage apps and websites to block.</Text>
            </View>
            <ChevronRight size={21} color="#6B7C94" />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.featureRow, pressed && styles.pressed]}
            onPress={() => router.push("/whitelist" as any)}
            testID="open-whitelist"
          >
            <View style={[styles.featureIcon, { backgroundColor: "#12C05A" }]}>
              <Check size={24} color="#FFFFFF" strokeWidth={3} />
            </View>
            <View style={styles.featureText}>
              <Text style={styles.featureTitle}>Whitelist</Text>
              <Text style={styles.featureSubtitle}>Allow only what you need.</Text>
            </View>
            <ChevronRight size={21} color="#6B7C94" />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.featureRow, pressed && styles.pressed]}
            onPress={() => router.push("/lock-preview" as any)}
            testID="preview-lock-screen"
          >
            <View style={[styles.featureIcon, { backgroundColor: "#E9E2FC" }]}>
              <Eye size={22} color="#6A46F2" />
            </View>
            <View style={styles.featureText}>
              <Text style={styles.featureTitle}>Preview</Text>
              <Text style={styles.featureSubtitle}>See what gets blocked before you lock.</Text>
            </View>
            <ChevronRight size={21} color="#6B7C94" />
          </Pressable>
        </View>

        {/* ================== NON-TRADER MARKET-HOURS LINK ================== */}
        {!traderMode && (
          <Pressable
            onPress={() => {
              analytics.logEvent("market_lock_cta_tapped", { trader_mode: false });
              router.push("/market-lock" as any);
            }}
            style={styles.plainLinkRow}
            testID="market-lock-button-plain"
          >
            <TrendingUp size={20} color={BLUE} />
            <Text style={styles.plainLinkText}>Lock during market hours (9:30 – 4)</Text>
            <ChevronRight size={16} color={MUTED} />
          </Pressable>
        )}

        {/* ================== JIT WATCH-AD CARD (free-tier only) ================== */}
        {deviceId && !premium?.active && (
          <SilentBoundary label="WatchAdCard">
            <WatchAdCard deviceId={deviceId} isPremium={false} />
          </SilentBoundary>
        )}

        {/* ================== MOUNTAIN FOOTER ================== */}
        <View style={styles.mountainFooter}>
          <Image
            source={require("@/assets/images/vault-mountain.png")}
            style={styles.mountainImg}
            resizeMode="contain"
          />
          <View style={styles.mountainCaptionWrap}>
            <Text style={styles.mountainCaption}>Small steps.</Text>
            <Text style={styles.mountainCaption}>Big focus.</Text>
          </View>
        </View>

        {!NATIVE_AVAILABLE && (
          <View style={styles.previewNote} testID="native-preview-note">
            <Text style={styles.previewNoteLabel}>PREVIEW MODE</Text>
            <Text style={styles.previewNoteText}>
              Native Android features (Accessibility blocker, Safe Browser, Device Admin) are
              wired but only execute in a production build. Server-synced timer is live.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Extend-Pass modal — bottom-sheet with the 3 day-pass SKUs. */}
      <Modal
        visible={extendOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setExtendOpen(false)}
      >
        <Pressable style={styles.extendBackdrop} onPress={() => setExtendOpen(false)}>
          <Pressable style={styles.extendSheet} onPress={(e) => (e as any).stopPropagation?.()}>
            <View style={styles.extendHandle} />
            <Text style={styles.extendTitle}>Extend your pass</Text>
            <Text style={styles.extendSubtitle}>
              Add more days on top of what&apos;s left. One tap · consumable · re-buy anytime.
            </Text>
            {dayPassPricing == null ? (
              <View style={styles.extendLoading}>
                <ActivityIndicator color={BLUE} />
                <Text style={styles.extendLoadingText}>Loading prices…</Text>
              </View>
            ) : (
              <View style={styles.extendRows}>
                {dayPassPricing.map((dp) => {
                  const isBusy = extendBusy === dp.tier;
                  return (
                    <Pressable
                      key={dp.tier}
                      onPress={() => doExtend(dp.tier)}
                      disabled={!!extendBusy}
                      style={({ pressed }) => [
                        styles.extendRow,
                        pressed && !extendBusy && styles.extendRowPressed,
                        !!extendBusy && !isBusy && { opacity: 0.4 },
                      ]}
                      testID={`day-pass-extend-${dp.tier}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.extendRowDuration}>
                          +{dp.duration_days}{" "}
                          <Text style={styles.extendRowUnit}>
                            {dp.duration_days === 1 ? "DAY" : "DAYS"}
                          </Text>
                        </Text>
                        <Text style={styles.extendRowSub}>Adds on top of your current pass</Text>
                      </View>
                      <View style={styles.extendRowRight}>
                        <Text style={styles.extendRowPrice}>{dp.amount_display}</Text>
                        <View style={styles.extendBuyChip}>
                          {isBusy ? (
                            <ActivityIndicator color="#FFFFFF" size="small" />
                          ) : (
                            <Text style={styles.extendBuyText}>BUY</Text>
                          )}
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
            <Pressable
              onPress={() => setExtendOpen(false)}
              style={styles.extendCancel}
              disabled={!!extendBusy}
              testID="day-pass-extend-cancel"
            >
              <Text style={styles.extendCancelText}>Not now</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// =====================================================================
// STYLES — mapped 1:1 from the user-supplied reference design code.
// =====================================================================
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  scrollView: { flex: 1, marginTop: -18 },
  scroll: { paddingHorizontal: 18, paddingTop: 0 },

  // ---- Navy header band ----
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 46,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  brandContainer: { flexDirection: "row", alignItems: "center", flex: 1 },
  shieldWrap: {
    width: 54,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  shieldLock: { position: "absolute", marginTop: -2 },
  brand: { fontSize: 24, fontWeight: "800", letterSpacing: 1.2, color: "#FFFFFF" },
  headerSubtitle: { fontSize: 14, color: "rgba(255,255,255,0.82)", marginTop: 3 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  proButton: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: "#2E77EE",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  proText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 1 },

  // ---- Status hero card ----
  statusCard: {
    backgroundColor: "#F1FDFB",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#C7EFDC",
    padding: 22,
    flexDirection: "row",
    overflow: "hidden",
    minHeight: 190,
  },
  statusGlow: {
    position: "absolute",
    width: 130,
    height: 130,
    borderRadius: 65,
    right: -40,
    top: -45,
    backgroundColor: "#DBFAF5",
  },
  statusIcon: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 18,
    shadowColor: GREEN,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  statusContent: { flex: 1 },
  unlockedBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#86E1BB",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  greenDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: GREEN },
  unlockedText: { color: "#0EA968", fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  statusTitle: { fontSize: 23, fontWeight: "800", color: DARK, marginTop: 12 },
  statusDescription: { color: TEXT, fontSize: 14, lineHeight: 20, marginTop: 5 },
  systemStatus: { flexDirection: "row", alignItems: "center", marginTop: 13, gap: 7 },
  systemDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: GREEN },
  systemText: { color: "#12A24A", fontWeight: "700", fontSize: 13 },

  // ---- Stats row ----
  statsRow: { flexDirection: "row", gap: 12, marginTop: 16 },
  statCard: {
    flex: 1,
    minHeight: 170,
    backgroundColor: CARD,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 17,
  },
  statIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  statTitle: { color: TEXT, fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  statValue: { color: DARK, fontSize: 39, fontWeight: "900", marginTop: 5 },
  statSubtitle: { color: MUTED, fontSize: 12, marginTop: 4 },

  // ---- Trial / Day-Pass banner ----
  trialCard: {
    backgroundColor: BLUE,
    borderRadius: 21,
    minHeight: 102,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 15,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  trialIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  trialContent: { flex: 1 },
  trialTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "900", letterSpacing: 1.2 },
  trialTime: { color: "#FFFFFF", fontSize: 17, fontWeight: "800", marginTop: 5 },
  upgradeButton: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 21,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  upgradeText: { color: BLUE, fontSize: 13, fontWeight: "800" },

  // ---- Quote card ----
  quoteCard: {
    backgroundColor: "#E8F1FD",
    borderWidth: 1,
    borderColor: "#D3E4FB",
    borderRadius: 19,
    marginTop: 16,
    paddingVertical: 19,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
  },
  quoteLine: { width: 4, height: 58, borderRadius: 2, backgroundColor: "#1571F3", marginRight: 14 },
  quoteIcon: { marginRight: 11 },
  quoteText: {
    color: DARK,
    fontSize: 16,
    fontStyle: "italic",
    lineHeight: 24,
    flex: 1,
    fontWeight: "700",
  },

  // ---- Streak card ----
  streakCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#FFFBEB",
    padding: 14,
    borderRadius: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.28)",
  },
  streakIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(245,158,11,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  streakBig: { color: DARK, fontWeight: "800", fontSize: 14 },
  streakSub: { color: TEXT, fontSize: 12, marginTop: 3 },

  // ---- Permissions ----
  permissionsCard: {
    marginTop: 16,
    backgroundColor: "#FEE8E9",
    borderWidth: 1,
    borderColor: "#FBC7CC",
    borderRadius: 21,
    padding: 16,
  },
  permissionsHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  alertIcon: {
    width: 37,
    height: 37,
    borderRadius: 19,
    backgroundColor: "#F1213A",
    alignItems: "center",
    justifyContent: "center",
  },
  permissionsTitle: { color: "#E12A38", fontSize: 14, fontWeight: "900", letterSpacing: 1.3 },
  permissionsDescription: { color: TEXT, fontSize: 12, lineHeight: 18, marginTop: 5 },
  permissionList: {
    backgroundColor: "rgba(255,255,255,0.72)",
    borderRadius: 16,
    marginTop: 16,
    paddingHorizontal: 10,
  },
  permissionRow: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#F0DADC",
  },
  permissionRowLast: { borderBottomWidth: 0 },
  permissionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#1857F3",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  permissionText: { flex: 1 },
  permissionTitle: { color: DARK, fontSize: 13, fontWeight: "800" },
  permissionSubtitle: { color: MUTED, fontSize: 10, marginTop: 3 },
  fixText: { color: "#1857F3", fontSize: 12, fontWeight: "900", marginRight: 1 },

  // ---- Section (Quick Nuclear Lock) ----
  section: {
    backgroundColor: CARD,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
    marginTop: 16,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", marginBottom: 17 },
  sectionIcon: { marginRight: 10 },
  sectionTitle: { color: DARK, fontSize: 15, fontWeight: "900", letterSpacing: 1.3 },
  sectionSubtitle: { color: MUTED, fontSize: 12, marginTop: 4 },
  lockGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  lockOption: {
    width: "48%",
    height: 103,
    marginBottom: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E1EAF6",
    backgroundColor: "#F2F6FD",
    padding: 15,
    justifyContent: "space-between",
  },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.85 },
  lockOptionIcon: { alignSelf: "flex-start", width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  lockIconShadow: { position: "absolute", top: 2.5, left: 1.5, opacity: 0.38 },
  lockOptionText: { color: DARK, fontSize: 17, fontWeight: "800" },
  lockOptionAdorn: { position: "absolute", top: 15, right: 15 },

  // ---- Market card ----
  marketCard: {
    marginTop: 16,
    minHeight: 125,
    borderRadius: 25,
    backgroundColor: BLUE,
    padding: 17,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  marketIcon: {
    width: 55,
    height: 55,
    borderRadius: 28,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
  },
  marketContent: { flex: 1 },
  marketTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "900", letterSpacing: 0.9 },
  marketSubtitle: { color: "#DCEAFF", fontSize: 12, marginTop: 5, lineHeight: 18 },

  // ---- Custom lock ----
  customLockButton: {
    marginTop: 16,
    height: 74,
    borderRadius: 37,
    backgroundColor: BLUE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  customLockText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900", letterSpacing: 2 },

  // ---- Features ----
  featuresCard: {
    backgroundColor: CARD,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 15,
    marginTop: 16,
  },
  featuresHeader: { flexDirection: "row", alignItems: "center", marginBottom: 11 },
  featuresHeaderIcon: {
    width: 28,
    height: 28,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 3,
    padding: 4,
    marginRight: 8,
  },
  gridDot: { width: 8, height: 8, backgroundColor: "#12315E", borderRadius: 2 },
  featuresTitle: { color: DARK, fontSize: 14, fontWeight: "900", letterSpacing: 1.2 },
  featureRow: {
    minHeight: 82,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#E2E9F3",
    backgroundColor: "#EFF3F9",
    marginTop: 9,
    padding: 11,
    flexDirection: "row",
    alignItems: "center",
  },
  featureIcon: {
    width: 45,
    height: 45,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },
  featureText: { flex: 1 },
  featureTitle: { color: DARK, fontSize: 14, fontWeight: "800" },
  featureSubtitle: { color: MUTED, fontSize: 11, marginTop: 4, lineHeight: 16 },

  // ---- Plain link row (non-trader market entry) ----
  plainLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 16,
    paddingHorizontal: 16,
    backgroundColor: CARD,
    borderRadius: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: BORDER,
  },
  plainLinkText: { flex: 1, color: DARK, fontSize: 14, fontWeight: "700" },

  // ---- Mountain footer ----
  mountainFooter: {
    marginTop: 16,
    minHeight: 160,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "flex-end",
  },
  mountainImg: { width: 230, height: 160, position: "absolute", left: -10, bottom: 0 },
  mountainCaptionWrap: { paddingBottom: 30, paddingRight: 20 },
  mountainCaption: { color: DARK, fontSize: 22, fontWeight: "800", letterSpacing: -0.3, textAlign: "right" },

  // ---- Preview-mode note ----
  previewNote: { backgroundColor: "#E5F0FD", padding: 16, borderRadius: 14, marginTop: 16 },
  previewNoteLabel: { color: BLUE, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 6 },
  previewNoteText: { color: TEXT, fontSize: 12, lineHeight: 18 },

  // ---- Extend-pass modal ----
  extendBackdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "flex-end" },
  extendSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    padding: space.lg,
    paddingBottom: space.xl,
  },
  extendHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: space.md,
  },
  extendTitle: { color: DARK, fontSize: 20, fontWeight: "800" },
  extendSubtitle: { color: TEXT, fontSize: 13, marginTop: 4, lineHeight: 19, marginBottom: space.md },
  extendLoading: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: space.lg },
  extendLoadingText: { color: TEXT, fontSize: 13 },
  extendRows: { gap: space.sm },
  extendRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: space.md,
    backgroundColor: "#F8FAFC",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  extendRowPressed: { opacity: 0.85 },
  extendRowDuration: { color: DARK, fontSize: 20, fontWeight: "800" },
  extendRowUnit: { color: TEXT, fontSize: 11, fontWeight: "700", letterSpacing: 1.2 },
  extendRowSub: { color: TEXT, fontSize: 12, marginTop: 3 },
  extendRowRight: { alignItems: "flex-end", gap: 6 },
  extendRowPrice: { color: DARK, fontSize: 15, fontWeight: "700" },
  extendBuyChip: {
    backgroundColor: BLUE,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
    minWidth: 60,
    alignItems: "center",
  },
  extendBuyText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  extendCancel: { alignSelf: "center", paddingVertical: 12, marginTop: space.sm },
  extendCancelText: { color: TEXT, fontSize: 13, fontWeight: "600" },
});
