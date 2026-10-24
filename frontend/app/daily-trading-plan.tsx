// /daily-trading-plan — Personal Trading Limits.
//
// Set your limits before the day begins (sessions, time budget, stop-time),
// see a clear daily status ("2 of 3 sessions used"), and get offered a
// lock-for-the-day when you reach any limit. Sessions are self-tracked;
// time-in-apps uses real broker-app usage on Android (with usage access),
// falling back to the in-app session timer elsewhere.
import { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Switch, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radii, space, typography } from "@/src/lib/theme";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import {
  loadSmartConfig,
  saveSmartConfig,
  getTradeCount,
  brokerDomains,
  secondsUntilLocalMidnight,
  clampSessions,
  TIME_BUDGET_OPTIONS,
  MIN_SESSIONS,
  MAX_SESSIONS,
  type SmartTradingConfig,
} from "@/src/lib/smart-trading";
import {
  loadDailyState,
  startSession as startSessionLib,
  endSession as endSessionLib,
  sessionMinutes,
  minutesUntilStop,
  formatClock,
  humanMinutes,
  type DailyState,
} from "@/src/lib/daily-plan";
import {
  loadRegion,
  getRegionInfo,
  computeMarketWindow,
  type MarketWindow,
} from "@/src/lib/market-hours";

const MIN_STEP = 15; // minute stepper granularity for stop-time

export default function DailyTradingPlan() {
  const router = useRouter();
  const [cfg, setCfg] = useState<SmartTradingConfig | null>(null);
  const [day, setDay] = useState<DailyState>({ sessionsUsed: 0, activeStart: 0, accumMs: 0 });
  const [trades, setTrades] = useState(0);
  const [window, setWindow] = useState<MarketWindow | null>(null);
  const [usageMin, setUsageMin] = useState<number | null>(null); // native minutes, or null
  const [hasUsage, setHasUsage] = useState(false);
  const [, setTick] = useState(0);
  const prompted = useRef<Set<string>>(new Set());
  const regionRef = useRef<Awaited<ReturnType<typeof getRegionInfo>> | null>(null);

  const refreshUsage = useCallback(async (c: SmartTradingConfig) => {
    if (!NATIVE_AVAILABLE) { setUsageMin(null); return; }
    try {
      const granted = await native.isUsageStatsGranted();
      setHasUsage(granted);
      if (granted && c.apps.length) {
        const ms = await native.getTradingAppUsageMs(c.apps);
        setUsageMin(Math.floor(ms / 60000));
      } else {
        setUsageMin(null);
      }
    } catch { setUsageMin(null); }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [c, d, t] = await Promise.all([loadSmartConfig(), loadDailyState(), getTradeCount()]);
        if (!alive) return;
        setCfg(c); setDay(d); setTrades(t);
        try {
          const info = await getRegionInfo(await loadRegion());
          regionRef.current = info;
          setWindow(computeMarketWindow(info));
        } catch { /* optional */ }
        await refreshUsage(c);
      })();
      // live clock (session timer, stop-time countdown) + periodic usage poll
      const tick = setInterval(() => {
        setTick((x) => x + 1);
        if (regionRef.current) setWindow(computeMarketWindow(regionRef.current));
      }, 1000);
      const poll = setInterval(() => { void (async () => {
        const c = await loadSmartConfig();
        await refreshUsage(c);
      })(); }, 20000);
      return () => { alive = false; clearInterval(tick); clearInterval(poll); };
    }, [refreshUsage]),
  );

  const persist = useCallback((next: SmartTradingConfig) => {
    setCfg(next);
    void saveSmartConfig(next);
  }, []);

  // ---- derived daily status ----
  const timeUsed = usageMin != null ? usageMin : sessionMinutes(day);
  const timeSource = usageMin != null ? "real app usage" : "session timer";
  const stopLeft = cfg ? minutesUntilStop(cfg.stopTime) : null;
  const passedStop = cfg?.stopTime != null && stopLeft != null && stopLeft <= 0;

  const sessionsExceeded = !!cfg && day.sessionsUsed >= cfg.plannedSessions;
  const timeExceeded = !!cfg && cfg.timeBudgetMin > 0 && timeUsed >= cfg.timeBudgetMin;
  const tradesExceeded = !!cfg && trades >= cfg.dailyTradeLimit;
  const anyExceeded = sessionsExceeded || timeExceeded || tradesExceeded || passedStop;

  const lockForDay = useCallback(() => {
    if (!cfg) return;
    if (cfg.apps.length === 0) {
      Alert.alert("Pick your brokers", "Select at least one trading app in the Smart Trading Lock first.");
      return;
    }
    const packages = cfg.apps.join(",");
    const domains = cfg.blockSites ? brokerDomains(cfg.apps).join(",") : "";
    router.push({
      pathname: "/lock-setup" as any,
      params: {
        seconds: String(secondsUntilLocalMidnight()),
        preset: "smart_trading",
        packages,
        domains,
        title: "DAILY LIMIT LOCK",
      },
    });
  }, [cfg, router]);

  const offerLock = useCallback((key: string, message: string) => {
    if (prompted.current.has(key)) return;
    prompted.current.add(key);
    Alert.alert("You've reached your plan", message, [
      { text: "Not now", style: "cancel" },
      { text: "Lock for the day", style: "destructive", onPress: () => lockForDay() },
    ]);
  }, [lockForDay]);

  // Passively offer the lock when the time budget or stop-time is crossed
  // (sessions are handled on Start; trades are handled where they're logged).
  // offerLock de-dupes via a ref so this fires at most once per limit per day.
  useEffect(() => {
    if (!cfg) return;
    if (timeExceeded) {
      offerLock("time", `You've used ${humanMinutes(timeUsed)} of your ${humanMinutes(cfg.timeBudgetMin)} time budget. Lock trading apps for the rest of the day?`);
    }
  }, [timeExceeded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cfg) return;
    if (passedStop) {
      offerLock("stop", `It's past your stop-trading time (${formatClock(cfg.stopTime)}). Lock trading apps for the rest of the day?`);
    }
  }, [passedStop]); // eslint-disable-line react-hooks/exhaustive-deps

  const onStartSession = useCallback(async () => {
    if (!cfg) return;
    const next = await startSessionLib();
    setDay(next);
    if (next.sessionsUsed >= cfg.plannedSessions) {
      offerLock("sessions", `That's ${next.sessionsUsed} of ${cfg.plannedSessions} planned sessions. Lock your trading apps for the rest of the day?`);
    }
  }, [cfg, offerLock]);

  const onEndSession = useCallback(async () => {
    const next = await endSessionLib();
    setDay(next);
  }, []);

  // ---- stop-time editing ----
  const setStop = useCallback((hhmm: string | null) => {
    if (!cfg) return;
    persist({ ...cfg, stopTime: hhmm });
  }, [cfg, persist]);

  const bumpStop = useCallback((field: "h" | "m", delta: number) => {
    if (!cfg) return;
    const base = cfg.stopTime ?? "14:00";
    const [h, m] = base.split(":").map(Number);
    let total = h * 60 + Math.round(m / MIN_STEP) * MIN_STEP;
    total += field === "h" ? delta * 60 : delta * MIN_STEP;
    total = ((total % 1440) + 1440) % 1440; // wrap within a day, carry hour/min
    const nh = Math.floor(total / 60);
    const nm = total % 60;
    setStop(`${nh.toString().padStart(2, "0")}:${nm.toString().padStart(2, "0")}`);
  }, [cfg, setStop]);

  if (!cfg) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <Header onBack={() => router.back()} />
      </SafeAreaView>
    );
  }

  const active = day.activeStart > 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Header onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>Set your limits while you&apos;re calm. Your status updates through the day.</Text>

        {/* ===== DAILY STATUS ===== */}
        {anyExceeded && (
          <View style={styles.reachedBox} testID="plan-reached-box">
            <View style={styles.reachedHeader}>
              <Ionicons name="warning" size={18} color={colors.nuclear} />
              <Text style={styles.reachedTitle}>You&apos;ve reached your plan</Text>
            </View>
            <Text style={styles.reachedText}>
              {[tradesExceeded && "trade limit", sessionsExceeded && "planned sessions", timeExceeded && "time budget", passedStop && "stop-trading time"].filter(Boolean).join(" · ")} reached.
            </Text>
            <Pressable onPress={lockForDay} style={({ pressed }) => [styles.reachedBtn, pressed && { opacity: 0.85 }]} testID="plan-lock-day">
              <Ionicons name="lock-closed" size={18} color="#FFFFFF" />
              <Text style={styles.reachedBtnText}>LOCK TRADING APPS FOR THE DAY</Text>
            </Pressable>
          </View>
        )}

        <Text style={styles.sectionLabel}>TODAY&apos;S STATUS</Text>
        <StatusRow icon="layers-outline" label="Trading sessions" value={`${day.sessionsUsed} of ${cfg.plannedSessions} used`} ratio={day.sessionsUsed / cfg.plannedSessions} testID="status-sessions" />
        <StatusRow icon="swap-horizontal" label="Trades" value={`${trades} of ${cfg.dailyTradeLimit}`} ratio={trades / cfg.dailyTradeLimit} testID="status-trades" />
        {cfg.timeBudgetMin > 0 && (
          <StatusRow icon="hourglass-outline" label={`Time in apps · ${timeSource}`} value={`${humanMinutes(timeUsed)} of ${humanMinutes(cfg.timeBudgetMin)}`} ratio={timeUsed / cfg.timeBudgetMin} testID="status-time" />
        )}
        {window && (
          <StatusRow icon="time-outline" label="Trading hours" value={window.status === "open" ? "Market open" : "Closed"} ratio={window.status === "open" ? 1 : 0} ok={true} testID="status-hours" />
        )}
        {cfg.stopTime && (
          <StatusRow icon="stop-circle-outline" label="Stop-trading time" value={passedStop ? `Past ${formatClock(cfg.stopTime)}` : `${formatClock(cfg.stopTime)} · ${humanMinutes(Math.max(0, stopLeft ?? 0))} left`} ratio={passedStop ? 1 : 0} ok={!passedStop} testID="status-stop" />
        )}

        {/* ===== SESSION CONTROL ===== */}
        <View style={[styles.card, { marginTop: space.lg }]}>
          <View style={styles.sessionTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{active ? "Session in progress" : "Not trading right now"}</Text>
              <Text style={styles.cardHint}>
                {active ? `Running ${humanMinutes(sessionMinutes(day))} · tap to end` : "Start a session when you sit down to trade"}
              </Text>
            </View>
            <Pressable
              onPress={active ? onEndSession : onStartSession}
              style={({ pressed }) => [active ? styles.endBtn : styles.startBtn, pressed && { opacity: 0.85 }]}
              testID="session-toggle"
            >
              <Ionicons name={active ? "stop" : "play"} size={16} color={active ? colors.nuclear : "#FFFFFF"} />
              <Text style={[styles.sessionBtnText, active && { color: colors.nuclear }]}>{active ? "End" : "Start"}</Text>
            </Pressable>
          </View>
        </View>

        {NATIVE_AVAILABLE && cfg.timeBudgetMin > 0 && !hasUsage && (
          <Pressable onPress={() => native.openUsageAccessSettings()} style={styles.usageRow} testID="grant-usage-access">
            <Ionicons name="stats-chart" size={18} color={colors.brand} />
            <Text style={styles.usageText}>Grant usage access to measure your real broker-app time</Text>
          </Pressable>
        )}

        {/* ===== LIMITS (set before the day) ===== */}
        <Text style={styles.sectionLabel}>YOUR LIMITS</Text>
        <View style={styles.card}>
          {/* Planned sessions */}
          <View style={styles.limitRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Planned sessions / day</Text>
              <Text style={styles.cardHint}>How many times you plan to sit down to trade</Text>
            </View>
            <Stepper
              value={cfg.plannedSessions}
              min={MIN_SESSIONS}
              max={MAX_SESSIONS}
              onChange={(v) => persist({ ...cfg, plannedSessions: clampSessions(v) })}
              testIDBase="sessions"
            />
          </View>

          {/* Time budget */}
          <View style={styles.divider} />
          <Text style={styles.cardTitle}>Max time in trading apps</Text>
          <View style={styles.chipRow}>
            {TIME_BUDGET_OPTIONS.map((opt) => {
              const on = cfg.timeBudgetMin === opt;
              return (
                <Pressable key={opt} onPress={() => persist({ ...cfg, timeBudgetMin: opt })} style={[styles.chip, on && styles.chipOn]} testID={`budget-${opt}`}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{opt === 0 ? "Off" : humanMinutes(opt)}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Stop-trading time */}
          <View style={styles.divider} />
          <View style={styles.limitRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Personal stop-trading time</Text>
              <Text style={styles.cardHint}>{cfg.stopTime ? `No trading after ${formatClock(cfg.stopTime)}` : "Off"}</Text>
            </View>
            <Switch
              value={cfg.stopTime != null}
              onValueChange={(v) => setStop(v ? "14:00" : null)}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="stop-time-switch"
            />
          </View>
          {cfg.stopTime && (
            <View style={styles.clockRow}>
              <ClockStepper label="Hour" onMinus={() => bumpStop("h", -1)} onPlus={() => bumpStop("h", 1)} testIDBase="stop-h" />
              <Text style={styles.clockValue}>{formatClock(cfg.stopTime)}</Text>
              <ClockStepper label="Min" onMinus={() => bumpStop("m", -1)} onPlus={() => bumpStop("m", 1)} testIDBase="stop-m" />
            </View>
          )}
        </View>

        {/* ===== LINKS ===== */}
        <Pressable onPress={() => router.push("/smart-trading-lock" as any)} style={styles.linkRow} testID="link-smart-lock">
          <Ionicons name="options-outline" size={16} color={colors.brand} />
          <Text style={styles.linkText}>Edit trade limit, brokers & strict mode</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/market-lock" as any)} style={styles.linkRow} testID="link-market">
          <Ionicons name="time-outline" size={16} color={colors.brand} />
          <Text style={styles.linkText}>Change trading hours / market</Text>
        </Pressable>

        <Text style={styles.footNote}>
          Sessions and time come from app usage and what you log. Real trade-count or loss limits need a broker connection we don&apos;t have yet.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack} hitSlop={12} style={styles.backBtn} testID="plan-back">
        <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
      </Pressable>
      <Text style={styles.headerTitle}>Daily Trading Plan</Text>
      <View style={{ width: 36 }} />
    </View>
  );
}

function StatusRow({ icon, label, value, ratio, ok, testID }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; ratio: number; ok?: boolean; testID: string }) {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const danger = ok === undefined ? r >= 1 : !ok;
  return (
    <View style={styles.statusRow} testID={testID}>
      <Ionicons name={icon} size={20} color={danger ? colors.nuclear : colors.brand} />
      <View style={{ flex: 1 }}>
        <View style={styles.statusTopLine}>
          <Text style={styles.statusLabel}>{label}</Text>
          <Text style={[styles.statusValue, danger && { color: colors.nuclear }]}>{value}</Text>
        </View>
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: `${r * 100}%` }, danger && { backgroundColor: colors.nuclear }]} />
        </View>
      </View>
    </View>
  );
}

function Stepper({ value, min, max, onChange, testIDBase }: { value: number; min: number; max: number; onChange: (v: number) => void; testIDBase: string }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={() => onChange(value - 1)} disabled={value <= min} style={[styles.stepBtn, value <= min && styles.stepOff]} testID={`${testIDBase}-minus`}>
        <Ionicons name="remove" size={20} color={colors.textPrimary} />
      </Pressable>
      <Text style={styles.stepValue}>{value}</Text>
      <Pressable onPress={() => onChange(value + 1)} disabled={value >= max} style={[styles.stepBtn, value >= max && styles.stepOff]} testID={`${testIDBase}-plus`}>
        <Ionicons name="add" size={20} color={colors.textPrimary} />
      </Pressable>
    </View>
  );
}

function ClockStepper({ label, onMinus, onPlus, testIDBase }: { label: string; onMinus: () => void; onPlus: () => void; testIDBase: string }) {
  return (
    <View style={styles.clockStepper}>
      <Text style={styles.clockLabel}>{label}</Text>
      <View style={styles.stepper}>
        <Pressable onPress={onMinus} style={styles.stepBtn} testID={`${testIDBase}-minus`}>
          <Ionicons name="chevron-down" size={18} color={colors.textPrimary} />
        </Pressable>
        <Pressable onPress={onPlus} style={styles.stepBtn} testID={`${testIDBase}-plus`}>
          <Ionicons name="chevron-up" size={18} color={colors.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  backBtn: { width: 36, height: 36, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.textPrimary, letterSpacing: -0.2 },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl, paddingTop: space.md },
  intro: { ...typography.body, color: colors.textSecondary, marginBottom: space.lg, lineHeight: 22 },

  sectionLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm, marginTop: space.sm },
  card: { backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.lg },
  cardTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  cardHint: { ...typography.caption, color: colors.textTertiary, marginTop: 3, lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: space.md },

  // status
  statusRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: space.md, marginBottom: 10 },
  statusTopLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 7 },
  statusLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: "600", flex: 1 },
  statusValue: { color: colors.textPrimary, fontSize: 13, fontWeight: "800" },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: colors.bg, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.brand },

  // session
  sessionTop: { flexDirection: "row", alignItems: "center" },
  startBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.brand, borderRadius: radii.pill, paddingHorizontal: 20, paddingVertical: 11, minHeight: 44 },
  endBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.nuclearDim, borderWidth: 1, borderColor: colors.nuclear, borderRadius: radii.pill, paddingHorizontal: 20, paddingVertical: 11, minHeight: 44 },
  sessionBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },

  usageRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.brandSoft, borderRadius: radii.md, padding: space.md, marginBottom: space.lg },
  usageText: { flex: 1, color: colors.brand, fontSize: 13, fontWeight: "700", lineHeight: 18 },

  // limits
  limitRow: { flexDirection: "row", alignItems: "center" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: { width: 40, height: 40, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  stepOff: { opacity: 0.35 },
  stepValue: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", minWidth: 24, textAlign: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: space.sm },
  chip: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: "center", borderRadius: radii.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.brandDim, borderColor: colors.brand },
  chipText: { color: colors.textSecondary, fontSize: 14, fontWeight: "700" },
  chipTextOn: { color: colors.brand },
  clockRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space.md },
  clockStepper: { alignItems: "center", gap: 6 },
  clockLabel: { color: colors.textTertiary, fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  clockValue: { color: colors.textPrimary, fontSize: 28, fontWeight: "800", fontVariant: ["tabular-nums"] },

  // reached
  reachedBox: { backgroundColor: colors.nuclearDim, borderRadius: radii.md, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)", padding: space.md, marginBottom: space.lg },
  reachedHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  reachedTitle: { color: colors.nuclear, fontSize: 14, fontWeight: "800" },
  reachedText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: space.md, textTransform: "capitalize" },
  reachedBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.nuclear, borderRadius: radii.pill, paddingVertical: 14, minHeight: 50 },
  reachedBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },

  linkRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 13, minHeight: 44 },
  linkText: { color: colors.brand, fontSize: 14, fontWeight: "700" },
  footNote: { ...typography.caption, color: colors.textTertiary, lineHeight: 18, marginTop: space.md },
});
