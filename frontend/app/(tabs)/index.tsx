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
  Platform,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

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

// ---- Preset "Quick Nuclear Lock" tiles ----
// Each tile carries its icon + tint so the 2x2 grid stays scannable at a
// glance. Tapping any preset prefills /lock-setup with that duration so
// the user still gets one confirmation tap before we ship them into the
// blackout screen (matches the "prefill for one more tap" spec).
const QUICK_LOCKS: {
  label: string;
  seconds: number;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  tintBg: string;
}[] = [
  { label: "1 Hour",  seconds: 3600,   icon: "time-outline",     tint: "#2E7CF6", tintBg: "rgba(46,124,246,0.12)" },
  { label: "4 Hours", seconds: 14400,  icon: "time-outline",     tint: "#2E7CF6", tintBg: "rgba(46,124,246,0.12)" },
  { label: "1 Day",   seconds: 86400,  icon: "calendar-outline", tint: "#2E7CF6", tintBg: "rgba(46,124,246,0.12)" },
  { label: "7 Days",  seconds: 604800, icon: "calendar-outline", tint: "#8B5CF6", tintBg: "rgba(139,92,246,0.14)" },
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
      <SafeAreaView style={styles.root}>
        <ActivityIndicator color={colors.brand} style={{ marginTop: 80 }} />
      </SafeAreaView>
    );
  }

  // Trader mode drives the Market-Hours CTA (traders always see the
  // gradient card; other intents see it as a plain feature link).
  const traderMode = intent === "trading" || intent === "both";

  return (
    <View style={styles.root}>
      {/* ================== DARK BLUE HEADER ==================
          Sticky-ish top band. Includes brand mark on the left, PRO
          pill + kebab on the right. Uses SafeAreaView-style padding
          so the status bar plays nicely on notched devices. */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerLeft}>
          <View style={styles.shieldWrap}>
            <Ionicons name="shield-checkmark" size={20} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.brand}>IRONLOCK</Text>
            <Text style={styles.subtitle}>The Vault Is Open</Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          {premium?.active && (
            <View style={styles.proPill} testID="premium-badge">
              <Ionicons name="diamond" size={11} color="#FFFFFF" />
              <Text style={styles.proPillText}>
                {premium.tier === "lifetime" ? "LIFETIME" : "PRO"}
              </Text>
            </View>
          )}
          <Pressable
            hitSlop={12}
            onPress={() => router.push("/settings" as any)}
            testID="header-settings-button"
            style={styles.kebabWrap}
          >
            <Ionicons name="ellipsis-horizontal" size={22} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + space.xxl }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      >
        {/* ================== STATUS HERO CARD (green when unlocked) ==================
            The green tint communicates "safe/idle" at a glance. If a lock
            is active the user is auto-routed to /lock-active before this
            renders (see load() above) — so this card always renders in
            the unlocked state on the Vault tab. */}
        <View style={styles.statusCard} testID="dashboard-status-card">
          <View style={styles.statusIconWrap}>
            <Ionicons name="lock-open" size={30} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>UNLOCKED</Text>
            </View>
            <Text style={styles.statusBig} testID="dashboard-status-label">No active lock.</Text>
            <Text style={styles.statusSub}>Your discipline is yours to choose.</Text>
            <View style={styles.statusFooter}>
              <Ionicons name="ellipse" size={8} color={colors.safe} />
              <Text style={styles.statusFooterText}>All systems calm</Text>
            </View>
          </View>
        </View>

        {/* ================== STATS ROW ==================
            FOCUS TIME SAVED + LONGEST side-by-side. Icons on top-left in
            round tinted circles; big monospace numbers below. */}
        <View style={styles.statsRow}>
          <View style={styles.statCard} testID="total-time-saved-metric">
            <View style={[styles.statIconWrap, { backgroundColor: "rgba(46,124,246,0.12)" }]}>
              <Ionicons name="time-outline" size={18} color={colors.brand} />
            </View>
            <Text style={styles.statLabel}>FOCUS TIME SAVED</Text>
            <Text style={styles.statBig}>
              {formatFocusTime(stats?.total_focus_seconds || 0)}
            </Text>
            <Text style={styles.statCaption}>
              {stats?.sessions_completed || 0} sessions completed
            </Text>
          </View>
          <View style={styles.statCard}>
            <View style={[styles.statIconWrap, { backgroundColor: "rgba(139,92,246,0.14)" }]}>
              <Ionicons name="calendar-outline" size={18} color="#8B5CF6" />
            </View>
            <Text style={styles.statLabel}>LONGEST</Text>
            <Text style={styles.statBig}>
              {formatDuration(stats?.longest_session_seconds || 0)}
            </Text>
          </View>
        </View>

        {/* ================== TRIAL COUNTDOWN BANNER (blue gradient) ==================
            Only while the 30-day trial is active. Renders a live "N days ·
            Hh · Mm left" and an Upgrade pill. Warn variant fires under
            24h remaining. */}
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
          const runningLow = remainMs < 24 * 60 * 60 * 1000;
          const startMs = premium.trial_started_at ? Date.parse(premium.trial_started_at) : NaN;
          const trialLenDays = isFinite(startMs) && isFinite(endMs)
            ? Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)))
            : 30;
          return (
            <LinearGradient
              colors={runningLow ? ["#F87171", "#DC2626"] : ["#3B82F6", "#1D4ED8"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.trialCard}
              testID="free-trial-chip"
            >
              <View style={styles.trialIconWrap}>
                <Ionicons
                  name={runningLow ? "hourglass-outline" : "rocket-outline"}
                  size={24}
                  color="#FFFFFF"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.trialLabel}>
                  {runningLow ? "TRIAL ENDING SOON" : `${trialLenDays}-DAY FREE TRIAL`}
                </Text>
                <Text style={styles.trialRemaining} testID="trial-remaining">
                  {chunks.join(" · ")} left
                </Text>
              </View>
              <Pressable
                onPress={() => router.push("/paywall" as any)}
                style={styles.trialUpgradeBtn}
                testID="trial-upgrade"
              >
                <Text style={styles.trialUpgradeText}>Upgrade</Text>
                <Ionicons name="arrow-forward" size={14} color={colors.brand} />
              </Pressable>
            </LinearGradient>
          );
        })()}

        {/* ================== DAY-PASS COUNTDOWN ==================
            Same visual language as trial banner. Only for active
            day-pass tiers. */}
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
              colors={runningLow ? ["#F87171", "#DC2626"] : ["#3B82F6", "#1D4ED8"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.trialCard}
              testID="day-pass-countdown"
            >
              <View style={styles.trialIconWrap}>
                <Ionicons name={runningLow ? "hourglass-outline" : "flash-outline"} size={24} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.trialLabel}>{passLabel}</Text>
                <Text style={styles.trialRemaining} testID="day-pass-remaining">
                  {chunks.join(" · ")} left
                </Text>
              </View>
              <Pressable
                onPress={openExtend}
                style={styles.trialUpgradeBtn}
                testID="day-pass-extend"
              >
                <Text style={styles.trialUpgradeText}>Extend</Text>
                <Ionicons name="arrow-forward" size={14} color={colors.brand} />
              </Pressable>
            </LinearGradient>
          );
        })()}

        {/* ================== QUOTE CARD ==================
            Motivational quote in a soft-blue tinted card with a target
            icon accent bar. Hidden if the backend returned no quote. */}
        {!!quote && (
          <View style={styles.quoteCard} testID="dashboard-quote">
            <View style={styles.quoteAccent} />
            <View style={styles.quoteIconWrap}>
              <Ionicons name="locate-outline" size={16} color={colors.brand} />
            </View>
            <Text style={styles.quoteText}>{quote}</Text>
          </View>
        )}

        {/* ================== STREAK CARD (kept, styled) ==================
            Positive-reinforcement chip. Only appears after the user has
            at least one clean session this week. */}
        {streak && streak.clean_sessions_week > 0 && (
          <View style={styles.streakCard} testID="trading-streak-widget">
            <View style={styles.streakIconWrap}>
              <Ionicons name="flame" size={20} color={colors.brand} />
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

        {/* ================== PERMISSIONS NEEDED (only if missing) ==================
            Red-tinted card. Each row: icon-in-circle + label + hint text
            + Fix → link. Tapping a row opens the corresponding Settings
            page and re-checks after 2.5s. */}
        {NATIVE_AVAILABLE && perms && (() => {
          const items: {
            key: keyof typeof perms;
            label: string;
            hint: string;
            icon: keyof typeof Ionicons.glyphMap;
            fix: () => void;
          }[] = [
            {
              key: "accessibility",
              label: "Accessibility Service",
              hint: "Installed apps > IronLock > Toggle ON",
              icon: "accessibility",
              fix: () => native.openAccessibilitySettings(),
            },
            {
              key: "deviceAdmin",
              label: "Device Administrator",
              hint: "Enable device administrator",
              icon: "phone-portrait-outline",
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
              icon: "phone-portrait-outline",
              fix: () => native.requestOverlayPermission(),
            },
            {
              key: "battery",
              label: "Battery Optimization Off",
              hint: "Keep it off for stable blocking",
              icon: "battery-half-outline",
              fix: () => native.requestBatteryOptimizationExemption(),
            },
          ];
          const missing = items.filter((i) => !perms[i.key]);
          if (missing.length === 0) return null;
          return (
            <View style={styles.permCard} testID="permission-status-card">
              <View style={styles.permHeaderRow}>
                <View style={styles.permBangWrap}>
                  <Ionicons name="alert-circle" size={18} color="#FFFFFF" />
                </View>
                <Text style={styles.permTitle}>PERMISSIONS NEEDED</Text>
              </View>
              <Text style={styles.permSubtitle}>
                Tap each missing item below to grant. The lock works best with all 4.
              </Text>
              {missing.map((it) => (
                <Pressable
                  key={it.key}
                  style={styles.permRow}
                  onPress={async () => {
                    try { await it.fix(); } catch {}
                    setTimeout(checkPerms, 2500);
                  }}
                  testID={`perm-row-${it.key}`}
                >
                  <View style={styles.permIconWrap}>
                    <Ionicons name={it.icon} size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.permLabel}>{it.label}</Text>
                    <Text style={styles.permHint} testID={`perm-hint-${it.key}`}>{it.hint}</Text>
                  </View>
                  <View style={styles.permFixWrap}>
                    <Text style={styles.permFix}>Fix</Text>
                    <Ionicons name="arrow-forward" size={13} color={colors.brand} />
                  </View>
                </Pressable>
              ))}
            </View>
          );
        })()}

        {/* ================== QUICK NUCLEAR LOCK CARD ==================
            White card. Lightning icon header, subtitle, then 2x2 grid of
            preset tiles (1H / 4H / 1D / 7D). Tapping a preset prefills
            /lock-setup with that duration for one confirmation tap. */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Ionicons name="flash" size={20} color={colors.brand} />
            <Text style={styles.sectionHeader}>QUICK NUCLEAR LOCK</Text>
          </View>
          <Text style={styles.sectionSub}>Lock everything. Stay focused.</Text>
          <View style={styles.quickGrid}>
            {QUICK_LOCKS.map((q) => (
              <Pressable
                key={q.label}
                style={({ pressed }) => [styles.quickTile, pressed && { opacity: 0.9 }]}
                onPress={() =>
                  router.push({
                    pathname: "/lock-setup" as any,
                    params: { seconds: String(q.seconds), preset: `quick_${q.seconds}` },
                  })
                }
                testID={`quick-lock-button-${q.seconds}`}
              >
                <View style={[styles.quickIconWrap, { backgroundColor: q.tintBg }]}>
                  <Ionicons name={q.icon} size={20} color={q.tint} />
                </View>
                <Text style={styles.quickLabel}>{q.label}</Text>
                <Ionicons
                  name="lock-closed"
                  size={14}
                  color={colors.textTertiary}
                  style={styles.quickLockAdorn}
                />
              </Pressable>
            ))}
          </View>
        </View>

        {/* ================== SEAL FOR MARKET HOURS (traders only) ==================
            Blue gradient CTA. For non-trader intents we render the plain
            grey link variant lower in the flow. */}
        {traderMode && (
          <Pressable
            onPress={() => {
              analytics.logEvent("market_lock_cta_tapped", { trader_mode: true });
              router.push("/market-lock" as any);
            }}
            testID="market-lock-button"
            style={({ pressed }) => [pressed && { opacity: 0.94 }]}
          >
            <LinearGradient
              colors={["#3B82F6", "#1D4ED8"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.marketCard}
            >
              <View style={styles.marketIconWrap}>
                <Ionicons name="time-outline" size={30} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.marketTitle}>SEAL FOR MARKET HOURS</Text>
                <Text style={styles.marketSub}>One tap · lock all brokers until close</Text>
              </View>
              <Ionicons name="chevron-forward" size={22} color="#FFFFFF" />
            </LinearGradient>
          </Pressable>
        )}

        {/* ================== CUSTOM LOCK CTA (big blue gradient pill) ================== */}
        <Pressable
          onPress={() => router.push("/lock-setup" as any)}
          testID="custom-lock-button"
          style={({ pressed }) => [pressed && { opacity: 0.94 }]}
        >
          <LinearGradient
            colors={["#3B82F6", "#1D4ED8"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.customLockBtn}
          >
            <Ionicons name="lock-closed" size={20} color="#FFFFFF" />
            <Text style={styles.customLockText}>CUSTOM LOCK</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>

        {/* ================== FEATURES CARD ==================
            White card containing 3 tap-through rows: Blocklist, Whitelist,
            and Preview. Replaces the old horizontal manager row so users
            get a clearer information hierarchy + description per row. */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Ionicons name="grid" size={18} color={colors.brand} />
            <Text style={styles.sectionHeader}>FEATURES</Text>
          </View>
          <View style={styles.featureList}>
            <Pressable
              style={({ pressed }) => [styles.featureRow, pressed && { opacity: 0.92 }]}
              onPress={() => router.push("/blocklist" as any)}
              testID="open-blocklist"
            >
              <View style={[styles.featureIconWrap, { backgroundColor: "rgba(239,68,68,0.12)" }]}>
                <Ionicons name="ban-outline" size={22} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>Blocklist</Text>
                <Text style={styles.featureHint}>Manage apps and websites to block.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.featureRow, pressed && { opacity: 0.92 }]}
              onPress={() => router.push("/whitelist" as any)}
              testID="open-whitelist"
            >
              <View style={[styles.featureIconWrap, { backgroundColor: "rgba(34,197,94,0.14)" }]}>
                <Ionicons name="checkmark-circle" size={24} color="#22C55E" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>Whitelist</Text>
                <Text style={styles.featureHint}>Allow only what you need.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.featureRow, pressed && { opacity: 0.92 }]}
              onPress={() => router.push("/lock-preview" as any)}
              testID="preview-lock-screen"
            >
              <View style={[styles.featureIconWrap, { backgroundColor: "rgba(139,92,246,0.14)" }]}>
                <Ionicons name="eye" size={22} color="#8B5CF6" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>Preview</Text>
                <Text style={styles.featureHint}>See what gets blocked before you lock.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </Pressable>
          </View>
        </View>

        {/* ================== NON-TRADER MARKET-HOURS LINK ==================
            Users with productivity-only intent still get access to the
            market-hours lock, just not front-and-center. Small link row
            keeps the surface discoverable without hijacking the screen. */}
        {!traderMode && (
          <Pressable
            onPress={() => {
              analytics.logEvent("market_lock_cta_tapped", { trader_mode: false });
              router.push("/market-lock" as any);
            }}
            style={styles.plainLinkRow}
            testID="market-lock-button-plain"
          >
            <Ionicons name="trending-up-outline" size={20} color={colors.brand} />
            <Text style={styles.plainLinkText}>Lock during market hours (9:30 – 4)</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
          </Pressable>
        )}

        {/* ================== JIT WATCH-AD CARD (free-tier only) ==================
            Keeps the AdMob rewarded-ad surface exactly as before. Hidden
            for premium + trial users so ads never show for paying users. */}
        {deviceId && !premium?.active && (
          <SilentBoundary label="WatchAdCard">
            <WatchAdCard deviceId={deviceId} isPremium={false} />
          </SilentBoundary>
        )}

        {/* ================== MOUNTAIN FOOTER ==================
            AI-generated mountain art + "Small steps. Big focus." tagline.
            Bottom-anchored motivational nudge. */}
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

      {/* Extend-Pass modal — unchanged bottom-sheet with the 3 day-pass SKUs. */}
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
                <ActivityIndicator color={colors.brand} />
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
                        <Text style={styles.extendRowSub}>
                          Adds on top of your current pass
                        </Text>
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
// STYLES
// The redesign brief: sleek fintech, premium & minimal, matching the
// user-supplied screenshots exactly. Every card is white with soft
// shadow, generous padding, and rounded corners. Colour accents are
// pulled from the theme where possible so light/dark auto-swap works.
// =====================================================================
const HEADER_BG = "#0F1E4B"; // deep navy from screenshot
const HEADER_BG_LIGHT = "#1E3A8A";

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F1F5F9" }, // soft blue-grey backdrop
  scroll: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxl },

  // ---- Dark navy header band ----
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    backgroundColor: HEADER_BG,
    borderBottomLeftRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
    ...Platform.select({
      ios: { shadowColor: "#0F1E4B", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8 },
      android: { elevation: 4 },
    }),
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  shieldWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  brand: { color: "#FFFFFF", fontWeight: "800", fontSize: 22, letterSpacing: 1.5 },
  subtitle: { color: "rgba(255,255,255,0.72)", fontSize: 12, marginTop: 2 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  proPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEADER_BG_LIGHT,
    borderColor: "rgba(255,255,255,0.25)",
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  proPillText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  kebabWrap: { padding: 4 },

  // ---- Status hero card (green tint = unlocked) ----
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: "#DCFCE7",
    padding: space.lg,
    borderRadius: radii.lg,
    marginTop: space.lg,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: "rgba(34,197,94,0.25)",
  },
  statusIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 999,
    backgroundColor: "#22C55E",
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: { shadowColor: "#22C55E", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 8 },
      android: { elevation: 3 },
    }),
  },
  statusPill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(34,197,94,0.20)",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.pill,
    marginBottom: 6,
  },
  statusPillText: { color: "#166534", fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  statusBig: { fontSize: 26, fontWeight: "800", color: colors.textPrimary, letterSpacing: -0.5 },
  statusSub: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  statusFooter: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  statusFooterText: { color: "#166534", fontSize: 12, fontWeight: "600" },

  // ---- Stats row ----
  statsRow: { flexDirection: "row", gap: space.sm, marginBottom: space.md },
  statCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    padding: space.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...Platform.select({
      ios: { shadowColor: "#0F172A", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4 },
      android: { elevation: 1 },
    }),
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  statLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  statBig: { fontSize: 26, fontWeight: "800", color: colors.textPrimary, marginTop: 6, letterSpacing: -0.5 },
  statCaption: { color: colors.textTertiary, fontSize: 11, marginTop: 4 },

  // ---- Trial / Day-Pass gradient banner ----
  trialCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    ...Platform.select({
      ios: { shadowColor: "#2E7CF6", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 8 },
      android: { elevation: 3 },
    }),
  },
  trialIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  trialLabel: { color: "#FFFFFF", fontSize: 12, fontWeight: "800", letterSpacing: 1.2 },
  trialRemaining: { color: "#FFFFFF", fontSize: 17, fontWeight: "700", marginTop: 4 },
  trialUpgradeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
  },
  trialUpgradeText: { color: colors.brand, fontSize: 13, fontWeight: "700" },

  // ---- Quote card ----
  quoteCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: "#EFF6FF",
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: "rgba(46,124,246,0.20)",
  },
  quoteAccent: {
    width: 4,
    alignSelf: "stretch",
    backgroundColor: colors.brand,
    borderRadius: 2,
    marginRight: -8,
  },
  quoteIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: "rgba(46,124,246,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  quoteText: { flex: 1, color: colors.textPrimary, fontSize: 14, fontStyle: "italic", fontWeight: "600", lineHeight: 20 },

  // ---- Streak card ----
  streakCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: "#FFFBEB",
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.28)",
  },
  streakIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: "rgba(245,158,11,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  streakBig: { color: colors.textPrimary, fontWeight: "800", fontSize: 14 },
  streakSub: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },

  // ---- Permissions card ----
  permCard: {
    backgroundColor: "#FEF2F2",
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.28)",
  },
  permHeaderRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  permBangWrap: {
    width: 30,
    height: 30,
    borderRadius: 999,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
  },
  permTitle: { color: "#B91C1C", fontSize: 13, fontWeight: "800", letterSpacing: 1.2 },
  permSubtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 10, marginBottom: 4, lineHeight: 18 },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(239,68,68,0.10)",
    marginTop: 8,
  },
  permIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  permLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  permHint: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  permFixWrap: { flexDirection: "row", alignItems: "center", gap: 4 },
  permFix: { color: colors.brand, fontSize: 13, fontWeight: "700" },

  // ---- Sections (white cards for Quick Nuclear Lock + Features) ----
  section: {
    backgroundColor: "#FFFFFF",
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...Platform.select({
      ios: { shadowColor: "#0F172A", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4 },
      android: { elevation: 1 },
    }),
  },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  sectionHeader: { color: colors.textPrimary, fontSize: 15, fontWeight: "800", letterSpacing: 1.2 },
  sectionSub: { color: colors.textSecondary, fontSize: 13, marginBottom: space.md },

  // ---- Quick locks 2x2 grid ----
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: 6 },
  quickTile: {
    flexBasis: "48%",
    flexGrow: 1,
    backgroundColor: "#F1F5F9",
    padding: space.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 88,
    position: "relative",
  },
  quickIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  quickLabel: { color: colors.textPrimary, fontSize: 18, fontWeight: "800", letterSpacing: -0.3 },
  quickLockAdorn: { position: "absolute", top: 12, right: 12 },

  // ---- Market-hours gradient card ----
  marketCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
    ...Platform.select({
      ios: { shadowColor: "#2E7CF6", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 8 },
      android: { elevation: 3 },
    }),
  },
  marketIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  marketTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", letterSpacing: 0.5 },
  marketSub: { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 4 },

  // ---- Custom Lock big pill button ----
  customLockBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingVertical: 18,
    borderRadius: radii.pill,
    marginBottom: space.md,
    ...Platform.select({
      ios: { shadowColor: "#2E7CF6", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10 },
      android: { elevation: 4 },
    }),
  },
  customLockText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", letterSpacing: 2 },

  // ---- Features list ----
  featureList: { gap: 10 },
  featureRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: space.md,
    backgroundColor: "#F8FAFC",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  featureIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  featureTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: "800" },
  featureHint: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 17 },

  // ---- Plain link row (non-trader market-hours entry) ----
  plainLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    backgroundColor: "#FFFFFF",
    borderRadius: radii.md,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  plainLinkText: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: "600" },

  // ---- Mountain footer ----
  mountainFooter: {
    marginTop: space.lg,
    alignItems: "center",
    justifyContent: "flex-end",
    flexDirection: "row",
    minHeight: 120,
    paddingHorizontal: space.md,
  },
  mountainImg: { width: 170, height: 110, position: "absolute", left: 0, bottom: 0 },
  mountainCaptionWrap: {
    flex: 1,
    alignItems: "flex-end",
    paddingRight: space.sm,
    paddingBottom: space.sm,
  },
  mountainCaption: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", letterSpacing: -0.3 },

  // ---- Preview-mode note (web preview / Expo Go only) ----
  previewNote: {
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.lg,
  },
  previewNoteLabel: { color: colors.brand, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 6 },
  previewNoteText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },

  // ---- Extend-pass modal (unchanged from prior implementation) ----
  extendBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    justifyContent: "flex-end",
  },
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
  extendTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: "800" },
  extendSubtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4, lineHeight: 19, marginBottom: space.md },
  extendLoading: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: space.lg },
  extendLoadingText: { color: colors.textSecondary, fontSize: 13 },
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
  extendRowDuration: { color: colors.textPrimary, fontSize: 20, fontWeight: "800" },
  extendRowUnit: { color: colors.textSecondary, fontSize: 11, fontWeight: "700", letterSpacing: 1.2 },
  extendRowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  extendRowRight: { alignItems: "flex-end", gap: 6 },
  extendRowPrice: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  extendBuyChip: {
    backgroundColor: colors.brand,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
    minWidth: 60,
    alignItems: "center",
  },
  extendBuyText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  extendCancel: { alignSelf: "center", paddingVertical: 12, marginTop: space.sm },
  extendCancelText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
});
