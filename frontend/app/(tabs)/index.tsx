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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatFocusTime, formatDuration } from "@/src/lib/time";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { WatchAdCard } from "@/src/components/WatchAdCard";
import { SilentBoundary } from "@/src/components/SilentBoundary";
import { analytics } from "@/src/lib/analytics";
import { loadOnboarding, type UserIntent } from "@/src/lib/onboarding-store";
import { buyDayPass, type DayPassTier } from "@/src/lib/day-pass";

const QUICK_LOCKS = [
  { label: "1 Hour", seconds: 3600 },
  { label: "4 Hours", seconds: 14400 },
  { label: "1 Day", seconds: 86400 },
  { label: "7 Days", seconds: 604800 },
];

export default function Dashboard() {
  const router = useRouter();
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
  } | null>(null);
  const [quote, setQuote] = useState("");
  const [streak, setStreak] = useState<{
    clean_sessions_week: number;
    clean_sessions_today: number;
    current_streak_days: number;
  } | null>(null);
  const [intent, setIntent] = useState<UserIntent | null>(null);
  // Live tick — drives the day-pass countdown chip. 30s cadence is plenty
  // for a "days left" display and won't drain battery.
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // ---- Extend-pass modal ----
  // Tapping "EXTEND" on the countdown chip opens a bottom-sheet with the
  // 3 day-pass SKUs so the trader can add more days in ONE tap without
  // leaving the Vault. Pricing is fetched lazily on first open so the
  // Vault first-paint isn't slowed down for users who never see the modal.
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
      // Currency guess — INR if the device is an Indian locale, else USD.
      // Matches the paywall heuristic so both surfaces show the same price.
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
      // Refresh the countdown chip immediately — reuses the standard
      // Vault load pipeline so the new `current_period_end` shows up.
      await load();
      setExtendOpen(false);
    } finally {
      setExtendBusy(null);
    }
  // NOTE: load() is defined below, so we use a lazy accessor via ref-in-closure.
  // Safe because doExtend is only invoked from a user tap AFTER Vault has
  // mounted (load is stable by then).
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
      // JS `getTimezoneOffset` returns MINUTES-WEST-of-UTC (i.e. IST is
      // -330). The backend expects minutes-EAST, so we invert the sign.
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
      // Trial-consumed hard gate: the moment a user's free trial has
      // been consumed AND they haven't upgraded, route them to the
      // paywall on their next Vault visit. The paywall's skip button
      // downgrades them to the free tier (soft locks, ads, 1h cap).
      // We only fire this once per Vault mount — the AsyncStorage flag
      // `ironlock.trial_paywall_acknowledged` marks a user who has
      // already skipped the post-trial paywall so we don't nag them
      // every single Vault focus.
      if (p && !p.active && p.trial_consumed) {
        try {
          const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
          const ack = await AsyncStorage.getItem("ironlock.trial_paywall_acknowledged");
          if (!ack) {
            router.replace("/paywall" as any);
            return;
          }
        } catch { /* fall through — showing the Vault is safer than crashing */ }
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

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>IRONLOCK</Text>
            <Text style={styles.subtitle}>The Vault Is Open</Text>
          </View>
          <View style={styles.headerRight}>
            {premium?.active && (
              <View style={styles.premiumBadge} testID="premium-badge">
                <Ionicons name="diamond" size={10} color={colors.brand} />
                <Text style={styles.premiumBadgeText}>
                  {premium.tier === "lifetime" ? "LIFETIME" : "PRO"}
                </Text>
              </View>
            )}
            <Pressable
              hitSlop={12}
              onPress={() => router.push("/settings" as any)}
              testID="header-settings-button"
            >
              <Ionicons name="ellipsis-horizontal" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>

        {/* Status Hero */}
        <View style={styles.heroCard} testID="dashboard-status-card">
          <Text style={styles.statusLabel} testID="dashboard-status-label">
            CURRENT STATUS
          </Text>
          <Text style={styles.statusValue}>UNLOCKED</Text>
          <Text style={styles.statusSubtitle}>
            No active lock. Your discipline is yours to choose.
          </Text>
          <View style={styles.statusFooter}>
            <Ionicons name="ellipse" size={8} color={colors.safe} />
            <Text style={styles.statusFooterText}>All systems calm</Text>
          </View>
        </View>

        {/* Stats Bento */}
        <View style={styles.bentoRow}>
          <View style={[styles.bentoCard, { flex: 2 }]} testID="total-time-saved-metric">
            <Text style={styles.bentoLabel}>FOCUS TIME SAVED</Text>
            <Text style={styles.bentoBig}>
              {formatFocusTime(stats?.total_focus_seconds || 0)}
            </Text>
            <Text style={styles.bentoCaption}>
              {stats?.sessions_completed || 0} sessions completed
            </Text>
          </View>
          <View style={styles.bentoCard}>
            <Text style={styles.bentoLabel}>LONGEST</Text>
            <Text style={styles.bentoMid}>
              {formatDuration(stats?.longest_session_seconds || 0)}
            </Text>
          </View>
        </View>

        {/* Free-Trial Chip — while the 30-day first-timer trial is
            active, show a live "N days · Xh · Ym left" countdown.
            Warn variant (red border, hourglass) fires under 24h. The
            label shows the ORIGINAL trial length (computed from
            trial_started_at → current_period_end), so a user upgraded
            from the legacy 7-day trial sees "30-DAY" once the backend
            has auto-extended their expiry. */}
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
          // Show the original trial length in the label — compute from
          // trial_started_at → current_period_end and round to whole days.
          const startMs = premium.trial_started_at ? Date.parse(premium.trial_started_at) : NaN;
          const trialLenDays = isFinite(startMs) && isFinite(endMs)
            ? Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)))
            : 30;
          return (
            <View
              style={[styles.trialCard, runningLow && styles.trialCardWarn]}
              testID="free-trial-chip"
            >
              <View style={[styles.trialIconWrap, runningLow && styles.trialIconWrapWarn]}>
                <Ionicons
                  name={runningLow ? "hourglass-outline" : "rocket-outline"}
                  size={20}
                  color={runningLow ? colors.nuclear : colors.brand}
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
                style={[styles.passExtendBtn, runningLow && { backgroundColor: colors.nuclear }]}
                testID="trial-upgrade"
              >
                <Text style={styles.passExtendText}>UPGRADE</Text>
              </Pressable>
            </View>
          );
        })()}

        {/* Day-Pass Countdown — visible only while a short-duration pass
            (day1/day3/day7) is active. Shows the user exactly what they
            paid for with a live "X days · Yh Zm left" ticker so they can
            plan the next re-buy. Hidden for lifetime and long-term subs. */}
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
          const passLabel = tier === "day1" ? "1-Day Pass"
            : tier === "day3" ? "3-Day Pass"
            : "7-Day Pass";
          const runningLow = remainMs < 24 * 60 * 60 * 1000; // < 24h
          return (
            <View
              style={[styles.passCard, runningLow && styles.passCardWarn]}
              testID="day-pass-countdown"
            >
              <View style={[styles.passIconWrap, runningLow && styles.passIconWrapWarn]}>
                <Ionicons
                  name={runningLow ? "hourglass-outline" : "flash-outline"}
                  size={20}
                  color={runningLow ? colors.nuclear : colors.brand}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.passLabelText}>{passLabel.toUpperCase()}</Text>
                <Text style={styles.passRemaining} testID="day-pass-remaining">
                  {chunks.join(" · ")} left
                </Text>
              </View>
              <Pressable
                onPress={openExtend}
                style={styles.passExtendBtn}
                testID="day-pass-extend"
              >
                <Text style={styles.passExtendText}>EXTEND</Text>
              </Pressable>
            </View>
          );
        })()}

        {/* Trading Streak Widget — a positive-reinforcement chip that
            surfaces two disciplined-behavior signals at a glance:
              1. Clean sessions completed this week (the "5 sessions" the
                 product spec asked for).
              2. A day-count streak that grows each consecutive day the
                 user completes at least one lock. Resets on any day with
                 zero completions — mirroring the psychology of Duolingo
                 / Habitica style loops.
            The whole card is hidden until the user has at least one
            week-window completion so we never render an empty "0"
            de-motivator on Day 1. */}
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

        {/* Quote */}
        {!!quote && (
          <View style={styles.quoteCard} testID="dashboard-quote">
            <View style={styles.quoteAccent} />
            <Text style={styles.quoteText}>{quote}</Text>
          </View>
        )}

        {/* Permission Status — only on native builds */}
        {NATIVE_AVAILABLE && perms && (() => {
          const items: { key: keyof typeof perms; label: string; hint?: string; fix: () => void; required: boolean }[] = [
            {
              key: "accessibility",
              label: "Accessibility Service",
              required: true,
              // Exact tap-path — matches the same hint on the onboarding
              // permissions screen so users see identical instructions
              // wherever the permission is requested.
              hint: "Accessibility services > Installed apps > IronLock > Toggle ON",
              fix: () => native.openAccessibilitySettings(),
            },
            { key: "deviceAdmin", label: "Device Administrator", required: true, fix: async () => {
              // First try the standard activation Intent.
              try { await native.requestDeviceAdmin(); } catch {}
              // Samsung Knox / Android 14+ frequently block ADD_DEVICE_ADMIN.
              // Give the user a manual route too — opening Security Settings,
              // where they can navigate to "Device admin apps" and toggle
              // IronLock on.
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
            } },
            { key: "overlay", label: "Display Over Other Apps", required: true, fix: () => native.requestOverlayPermission() },
            { key: "battery", label: "Battery Optimization Off", required: false, fix: () => native.requestBatteryOptimizationExemption() },
          ];
          const missing = items.filter((i) => !perms[i.key]);
          const allGranted = missing.length === 0;
          return (
            <View
              style={[
                styles.permCard,
                allGranted ? styles.permCardOk : styles.permCardWarn,
              ]}
              testID="permission-status-card"
            >
              <View style={styles.permHeader}>
                <Ionicons
                  name={allGranted ? "shield-checkmark" : "alert-circle"}
                  size={16}
                  color={allGranted ? colors.safe : colors.nuclear}
                />
                <Text style={styles.permTitle}>
                  {allGranted ? "ALL DEFENSES ARMED" : "PERMISSIONS NEEDED"}
                </Text>
              </View>
              <Text style={styles.permSubtitle}>
                {allGranted
                  ? "IronLock can fully enforce locks on this device."
                  : "Tap each missing item below to grant. The lock works best with all 4."}
              </Text>
              {items.map((it) => {
                const ok = perms[it.key];
                return (
                  <View key={it.key}>
                    <Pressable
                      style={styles.permRow}
                      onPress={async () => {
                        try {
                          await it.fix();
                        } catch {}
                        // give Settings time to update, then re-check
                        setTimeout(checkPerms, 2500);
                      }}
                      testID={`perm-row-${it.key}`}
                    >
                      <View
                        style={[
                          styles.permDot,
                          { backgroundColor: ok ? colors.safe : colors.nuclear },
                        ]}
                      />
                      <Text style={[styles.permLabel, ok && styles.permLabelOk]}>
                        {it.label}
                      </Text>
                      {!ok && (
                        <Text style={styles.permFix}>FIX →</Text>
                      )}
                    </Pressable>
                    {!!it.hint && !ok && (
                      <View style={styles.permHintChip} testID={`perm-hint-${it.key}`}>
                        <Ionicons name="information-circle-outline" size={12} color={colors.brand} />
                        <Text style={styles.permHintText}>{it.hint}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          );
        })()}

        {/* Quick locks */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>QUICK NUCLEAR LOCK</Text>
          <View style={styles.quickGrid}>
            {QUICK_LOCKS.map((q) => (
              <Pressable
                key={q.label}
                style={({ pressed }) => [
                  styles.quickBtn,
                  pressed && styles.quickBtnPressed,
                ]}
                onPress={() =>
                  router.push({
                    pathname: "/lock-setup" as any,
                    params: { seconds: String(q.seconds) },
                  })
                }
                testID={`quick-lock-button-${q.seconds}`}
              >
                <Text style={styles.quickLabel}>{q.label}</Text>
                <Ionicons name="lock-closed" size={14} color={colors.textSecondary} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* Primary CTAs — order depends on the user's onboarding intent.
            For traders, the Market-Hours seal is THE feature — put it
            first with a brand-accented treatment so their session-seal
            shortcut is the first thing on the Vault. For everyone else,
            the classic CUSTOM LOCK stays primary. */}
        {(() => {
          const traderMode = intent === "trading";

          const marketHoursCTA = (
            <Pressable
              key="market-hours"
              style={traderMode ? styles.marketLockBtnPrimary : styles.marketLockBtn}
              onPress={() => {
                analytics.logEvent("market_lock_cta_tapped", { trader_mode: traderMode });
                router.push("/market-lock" as any);
              }}
              testID="market-lock-button"
            >
              <View style={traderMode ? styles.marketLockIconWrapPrimary : styles.marketLockIconWrap}>
                <Ionicons
                  name="trending-up-outline"
                  size={22}
                  color={traderMode ? "#FFFFFF" : colors.textPrimary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={traderMode ? styles.marketLockTitlePrimary : styles.marketLockTitle}>
                  {traderMode ? "SEAL FOR MARKET HOURS" : "MARKET HOURS LOCK"}
                </Text>
                <Text style={traderMode ? styles.marketLockSubPrimary : styles.marketLockSub}>
                  {traderMode
                    ? "One tap · lock all brokers until close"
                    : "Seal trading apps 9:30 – 4 · beat FOMO"}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={20}
                color={traderMode ? "#FFFFFF" : colors.textSecondary}
              />
            </Pressable>
          );

          const customLockCTA = (
            <Pressable
              key="custom-lock"
              style={styles.bigBtn}
              onPress={() => router.push("/lock-setup" as any)}
              testID="custom-lock-button"
            >
              <Text style={styles.bigBtnText}>CUSTOM LOCK</Text>
              <Ionicons name="arrow-forward" size={18} color={colors.bg} />
            </Pressable>
          );

          // JIT card — free-tier only. Kept below regardless of intent,
          // since traders who go premium won't see it anyway.
          const jitCTA = !premium?.active ? (
            <Pressable
              key="jit-lock"
              style={styles.jitLockBtn}
              onPress={() => {
                analytics.logEvent("jit_lock_cta_tapped");
                router.push({ pathname: "/lock-setup" as any, params: { seconds: "3600", jit: "1" } });
              }}
              testID="jit-lock-1hr-button"
            >
              <View style={styles.jitLockIconWrap}>
                <Ionicons name="play-circle" size={20} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.jitLockTitle}>LOCK 1 HOUR NOW</Text>
                <Text style={styles.jitLockSub}>Watch a short ad · repeat any time</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.brand} />
            </Pressable>
          ) : null;

          const order = traderMode
            ? [marketHoursCTA, customLockCTA, jitCTA]
            : [customLockCTA, marketHoursCTA, jitCTA];

          return <>{order.filter(Boolean)}</>;
        })()}

        {/* Free-tier: watch ad to unlock Hard Lock trial time.
            Gated at BOTH levels — parent skips instantiation entirely for
            premium users (avoids initializing the AdMob SDK for no reason)
            and the component also self-guards via its own isPremium prop
            as a defense-in-depth. */}
        {deviceId && !premium?.active && (
          <SilentBoundary label="WatchAdCard">
            <WatchAdCard
              deviceId={deviceId}
              isPremium={false}
            />
          </SilentBoundary>
        )}

        {/* Manager row */}
        <View style={styles.managerRow}>
          <Pressable
            style={styles.managerBtn}
            onPress={() => router.push("/blocklist" as any)}
            testID="open-blocklist"
          >
            <Ionicons name="ban" size={18} color={colors.brand} />
            <Text style={styles.managerLabel}>Blocklist</Text>
          </Pressable>
          <Pressable
            style={styles.managerBtn}
            onPress={() => router.push("/whitelist" as any)}
            testID="open-whitelist"
          >
            <Ionicons name="checkmark-circle" size={18} color={colors.brand} />
            <Text style={styles.managerLabel}>Whitelist</Text>
          </Pressable>
          <Pressable
            style={styles.managerBtn}
            onPress={() => router.push("/lock-preview" as any)}
            testID="preview-lock-screen"
          >
            <Ionicons name="eye" size={18} color={colors.brand} />
            <Text style={styles.managerLabel}>Preview</Text>
          </Pressable>
        </View>

        {!premium?.active && (
          <Pressable
            style={styles.premiumCta}
            onPress={() => router.push("/premium" as any)}
            testID="open-premium"
          >
            <View style={styles.premiumGlow} />
            <View>
              <Text style={styles.premiumCtaTitle}>UNLOCK IRONLOCK PRO</Text>
              <Text style={styles.premiumCtaSubtitle}>
                Unlimited categories, custom apps, sync across devices
              </Text>
            </View>
            <Ionicons name="diamond" size={22} color={colors.brand} />
          </Pressable>
        )}

        {!NATIVE_AVAILABLE && (
          <View style={styles.previewNote} testID="native-preview-note">
            <Text style={styles.previewNoteLabel}>PREVIEW MODE</Text>
            <Text style={styles.previewNoteText}>
              Native Android features (Accessibility blocker, Safe Browser, Device Admin) are
              wired but only execute in a production build. Server-synced timer is live.
            </Text>
          </View>
        )}

        <Text style={styles.deviceIdLabel}>
          DEVICE · {deviceId?.slice(0, 8)}…
        </Text>
      </ScrollView>

      {/* Extend-Pass modal — bottom-sheet with the 3 day-pass SKUs.
          Opened from the countdown chip's "EXTEND" button. Each button
          is its own single-tap buy: no scrolling, no plan comparison,
          no paywall detour. Matches the repeat-customer intent — the
          user already knows what a day pass is; just show the SKUs
          and let them commit. */}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginBottom: space.lg,
  },
  brand: { ...typography.label, color: colors.textPrimary, fontSize: 13, letterSpacing: 3 },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  premiumBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandSoft,
    borderColor: colors.borderActive,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  premiumBadgeText: { color: colors.brand, fontSize: 9, fontWeight: "800", letterSpacing: 1.5 },
  heroCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  statusLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm },
  statusValue: {
    fontSize: 44,
    fontWeight: "800",
    color: colors.safe,
    letterSpacing: -1.5,
    marginBottom: 6,
  },
  statusSubtitle: { ...typography.body, color: colors.textSecondary, marginBottom: space.md },
  statusFooter: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusFooterText: { ...typography.caption, color: colors.safe },
  bentoRow: { flexDirection: "row", gap: space.sm, marginBottom: space.md },
  bentoCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
  },
  bentoLabel: { ...typography.label, color: colors.textSecondary, fontSize: 10, marginBottom: 8 },
  bentoBig: { fontSize: 28, fontWeight: "800", color: colors.textPrimary, letterSpacing: -0.5 },
  bentoMid: { fontSize: 20, fontWeight: "700", color: colors.textPrimary },
  bentoCaption: { ...typography.caption, color: colors.textTertiary, marginTop: 6 },
  streakCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  // Day-pass live-countdown chip. Uses the same visual language as the
  // streak card but gets an urgent warn variant when < 24h remain.
  passCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  // Free-trial chip — visually related to the day-pass card so users
  // immediately understand "this is temporary premium".
  trialCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  trialCardWarn: {
    backgroundColor: colors.nuclearDim,
    borderColor: "rgba(255,51,51,0.4)",
  },
  trialIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  trialIconWrapWarn: {
    borderColor: "rgba(255,51,51,0.4)",
  },
  trialLabel: {
    ...typography.label,
    color: colors.brand,
    fontSize: 10,
    letterSpacing: 1.4,
    fontWeight: "800",
  },
  trialRemaining: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
    marginTop: 2,
  },
  trialSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  passCardWarn: {
    backgroundColor: colors.nuclearDim,
    borderColor: "rgba(255,51,51,0.4)",
  },
  passIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  passIconWrapWarn: {
    borderColor: "rgba(255,51,51,0.4)",
  },
  passLabelText: {
    ...typography.label,
    color: colors.textSecondary,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  passRemaining: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
    marginTop: 2,
  },
  passExtendBtn: {
    backgroundColor: colors.brand,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
  },
  passExtendText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  // ---- Extend-pass bottom-sheet ------------------------------------
  extendBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  extendSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: space.md,
    paddingBottom: space.xl,
    paddingTop: 8,
  },
  extendHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginBottom: space.sm,
  },
  extendTitle: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "800",
    marginBottom: 4,
  },
  extendSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: space.lg,
    lineHeight: 18,
  },
  extendLoading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 24,
    justifyContent: "center",
  },
  extendLoadingText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  extendRows: { gap: 8 },
  extendRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 14,
    paddingHorizontal: space.md,
    minHeight: 64,
  },
  extendRowPressed: {
    borderColor: colors.brand,
    backgroundColor: colors.brandDim,
  },
  extendRowDuration: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  extendRowUnit: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textSecondary,
    letterSpacing: 1.2,
  },
  extendRowSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  extendRowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  extendRowPrice: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  extendBuyChip: {
    backgroundColor: colors.brand,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    minWidth: 60,
    alignItems: "center",
    justifyContent: "center",
  },
  extendBuyText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
  },
  extendCancel: {
    alignSelf: "center",
    paddingVertical: space.md,
    marginTop: space.sm,
  },
  extendCancelText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  streakIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  streakBig: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  streakSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  quoteCard: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.lg,
    gap: space.md,
  },
  quoteAccent: { width: 3, backgroundColor: colors.brand },
  quoteText: {
    flex: 1,
    color: colors.textPrimary,
    fontStyle: "italic",
    fontSize: 14,
    lineHeight: 22,
  },
  permCard: {
    borderWidth: 1,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.lg,
  },
  permCardOk: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  permCardWarn: {
    backgroundColor: colors.nuclearDim,
    borderColor: "rgba(255,51,51,0.4)",
  },
  permHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  permTitle: {
    ...typography.label,
    color: colors.textPrimary,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  permSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: space.md,
    lineHeight: 18,
  },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  permDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  permLabel: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  permLabelOk: {
    color: colors.textSecondary,
    fontWeight: "400",
  },
  permFix: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  // Blue tap-path chip under a missing-permission row. Uses the same
  // visual language as the onboarding permissions screen so users see
  // consistent instructions across both surfaces.
  permHintChip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 6,
    marginBottom: 4,
    marginLeft: 18,   // aligns with the label text (past the status dot)
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.brandDim,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  permHintText: {
    flex: 1,
    color: colors.brand,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 15,
  },
  section: { marginBottom: space.md },
  sectionLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.md },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  quickBtn: {
    flexBasis: "48%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.pill,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  quickBtnPressed: { borderColor: colors.borderActive, backgroundColor: colors.brandSoft },
  quickLabel: { color: colors.textPrimary, fontWeight: "700", fontSize: 15 },
  bigBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 18,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    borderRadius: radii.pill,
    marginVertical: space.md,
  },
  bigBtnText: {
    color: colors.bg,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 2,
  },
  // JIT lock button — secondary CTA below CUSTOM LOCK. Brand-blue outline
  // so it reads as "companion action", not competing for attention.
  jitLockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brandDim,
    borderColor: colors.brand,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    marginBottom: space.md,
  },
  jitLockIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  jitLockTitle: {
    color: colors.brand,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  jitLockSub: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  // Market-Hours Lock button — one-tap "seal for the trading session".
  // Sits between CUSTOM LOCK and the free-tier JIT card. Uses a neutral
  // dark chip (like a "pro" action, not the loud brand-blue of JIT) so
  // both CTAs read together, not compete.
  marketLockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    marginBottom: space.sm,
  },
  marketLockIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  marketLockTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  marketLockSub: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  // Trader-mode variant — brand-blue filled treatment so the seal
  // shortcut reads as the primary CTA when intent = "trading".
  marketLockBtnPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brand,
    borderColor: colors.brand,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: space.md,
    paddingVertical: 16,
    marginVertical: space.md,
    minHeight: 68,
  },
  marketLockIconWrapPrimary: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  marketLockTitlePrimary: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  marketLockSubPrimary: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 11,
    marginTop: 2,
  },
  managerRow: { flexDirection: "row", gap: space.sm, marginBottom: space.lg },
  managerBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: space.md,
    alignItems: "center",
    gap: 6,
    borderRadius: radii.pill,
  },
  managerLabel: { color: colors.textPrimary, fontSize: 12, fontWeight: "600" },
  premiumCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#0A0A0A",
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.lg,
    overflow: "hidden",
  },
  premiumGlow: {
    position: "absolute",
    width: 200,
    height: 200,
    backgroundColor: colors.brandDim,
    borderRadius: 100,
    top: -100,
    right: -80,
    opacity: 0.5,
  },
  premiumCtaTitle: { color: colors.textPrimary, fontWeight: "800", letterSpacing: 1.5, fontSize: 13 },
  premiumCtaSubtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 4, maxWidth: 240 },
  previewNote: {
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.lg,
  },
  previewNoteLabel: { ...typography.label, color: colors.brand, fontSize: 10, marginBottom: 6 },
  previewNoteText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  deviceIdLabel: {
    ...typography.label,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: space.md,
    fontSize: 9,
  },
});
