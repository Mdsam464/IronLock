// Smart Trading Lock — one hub where a trader sets their rules while calm:
//   • which broker apps / sites to seal
//   • a self-tracked daily trade limit that locks the apps for the rest of
//     the day once reached
//   • a one-tap "seal until the market closes" during their trading window
//   • a Strict Mode that prevents casual overrides
//
// The actual blocking is performed by the existing server-authoritative
// Nuclear lock engine (we route into /lock-setup with the chosen brokers),
// so everything here is honest about what real enforcement requires the
// installed Android build.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radii, space, typography } from "@/src/lib/theme";
import {
  BROKERS,
  brokerDomains,
  ensureSmartConfig,
  saveSmartConfig,
  getTradeCount,
  setTradeCount,
  clampLimit,
  secondsUntilLocalMidnight,
  impulseLabel,
  IMPULSE_DURATIONS,
  MIN_TRADE_LIMIT,
  MAX_TRADE_LIMIT,
  type SmartTradingConfig,
} from "@/src/lib/smart-trading";
import {
  loadRegion,
  getRegionInfo,
  computeMarketWindow,
  formatHms,
  humanTime,
  humanDay,
  type MarketWindow,
  type RegionInfo,
} from "@/src/lib/market-hours";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { loadOnboarding } from "@/src/lib/onboarding-store";

const STRICT_HOLD_MS = 2500; // deliberate press-and-hold to turn Strict Mode off

export default function SmartTradingLock() {
  const router = useRouter();
  const [cfg, setCfg] = useState<SmartTradingConfig | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [window, setWindow] = useState<MarketWindow | null>(null);
  const [regionInfo, setRegionInfo] = useState<RegionInfo | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---- Strict-mode hold-to-disable ----
  const [holdProgress, setHoldProgress] = useState(0);
  const holdRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const reloadWindow = useCallback(async () => {
    const r = await loadRegion();
    const info = await getRegionInfo(r);
    setRegionInfo(info);
    setWindow(computeMarketWindow(info));
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const ob = await loadOnboarding().catch(() => null);
        const [c, n] = await Promise.all([
          ensureSmartConfig({ apps: ob?.setup?.tradingApps, dailyTradeLimit: ob?.setup?.dailyTradeLimit }),
          getTradeCount(),
        ]);
        if (!alive) return;
        setCfg(c);
        setCount(n);
        void native.setImpulseApps(c.impulseGuardApps ? c.apps : []);
        await reloadWindow();
      })();
      return () => {
        alive = false;
      };
    }, [reloadWindow]),
  );

  // Live market countdown.
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (regionInfo) {
      tickRef.current = setInterval(() => setWindow(computeMarketWindow(regionInfo)), 1000);
    }
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [regionInfo]);

  const persist = useCallback((next: SmartTradingConfig) => {
    setCfg(next);
    void saveSmartConfig(next);
    // Keep the native per-app impulse gate in sync with the config.
    void native.setImpulseApps(next.impulseGuardApps ? next.apps : []);
  }, []);

  const limitReached = !!cfg && count >= cfg.dailyTradeLimit;

  // Route the user into the Nuclear lock-setup pre-loaded with their chosen
  // brokers. lock-setup owns the commitment + permission + tier checks.
  const lockBrokers = useCallback(
    (seconds: number, title: string) => {
      if (!cfg) return;
      const packages = cfg.apps.join(",");
      const domains = cfg.blockSites ? brokerDomains(cfg.apps).join(",") : "";
      router.push({
        pathname: "/lock-setup" as any,
        params: {
          seconds: String(Math.max(60, Math.floor(seconds))),
          preset: "smart_trading",
          packages,
          domains,
          title,
        },
      });
    },
    [cfg, router],
  );

  const lockRestOfDay = useCallback(() => {
    if (!cfg) return;
    if (cfg.apps.length === 0) {
      Alert.alert("Pick your brokers", "Select at least one trading app to seal first.");
      return;
    }
    lockBrokers(secondsUntilLocalMidnight(), "TRADE LIMIT LOCK");
  }, [cfg, lockBrokers]);

  const toggleApp = useCallback(
    (id: string) => {
      if (!cfg) return;
      const has = cfg.apps.includes(id);
      // Strict Mode: you can ADD brokers but not remove them — no casual
      // override of a rule you set while calm.
      if (has && cfg.strictMode) {
        Alert.alert("Strict Mode is on", "You can't remove a broker while Strict Mode is active. Turn Strict Mode off first (needs a deliberate hold).");
        return;
      }
      persist({ ...cfg, apps: has ? cfg.apps.filter((a) => a !== id) : [...cfg.apps, id] });
    },
    [cfg, persist],
  );

  const changeLimit = useCallback(
    (delta: number) => {
      if (!cfg) return;
      const next = clampLimit(cfg.dailyTradeLimit + delta);
      // Strict Mode: limit can only go DOWN (stricter), never up.
      if (delta > 0 && cfg.strictMode) {
        Alert.alert("Strict Mode is on", "You can't raise your daily trade limit while Strict Mode is active. Lower it any time, or turn Strict Mode off first.");
        return;
      }
      persist({ ...cfg, dailyTradeLimit: next });
    },
    [cfg, persist],
  );

  const logTrade = useCallback(
    async (delta: number) => {
      if (!cfg || busy) return;
      // Strict Mode: undoing a trade to drop back under the limit is a
      // casual override — block it while strict is on.
      if (delta < 0 && cfg.strictMode) {
        Alert.alert("Strict Mode is on", "You can't undo a trade while Strict Mode is active.");
        return;
      }
      setBusy(true);
      try {
        const cur = await getTradeCount();
        const next = Math.max(0, cur + delta);
        await setTradeCount(next);
        setCount(next);
        // Crossing the limit for the first time → offer the rest-of-day lock.
        if (delta > 0 && cur < cfg.dailyTradeLimit && next >= cfg.dailyTradeLimit) {
          Alert.alert(
            "Daily trade limit reached",
            `You've logged ${next} of ${cfg.dailyTradeLimit} trades. Lock your trading apps for the rest of the day so you don't over-trade?`,
            [
              { text: "Not now", style: "cancel" },
              { text: "Lock for the day", style: "destructive", onPress: () => lockRestOfDay() },
            ],
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [cfg, busy, lockRestOfDay],
  );

  // ---- Strict mode ----
  const enableStrict = useCallback(() => {
    if (!cfg) return;
    persist({ ...cfg, strictMode: true });
  }, [cfg, persist]);

  const startStrictDisableHold = useCallback(() => {
    if (!cfg || !cfg.strictMode) return;
    const start = Date.now();
    if (holdRef.current) clearInterval(holdRef.current);
    holdRef.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / STRICT_HOLD_MS);
      setHoldProgress(p);
      if (p >= 1) {
        if (holdRef.current) clearInterval(holdRef.current);
        setHoldProgress(0);
        persist({ ...cfg, strictMode: false });
      }
    }, 50);
  }, [cfg, persist]);

  const cancelStrictDisableHold = useCallback(() => {
    if (holdRef.current) clearInterval(holdRef.current);
    setHoldProgress(0);
  }, []);

  useEffect(() => () => { if (holdRef.current) clearInterval(holdRef.current); }, []);

  if (!cfg) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn} testID="smart-trading-back">
            <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Smart Trading Lock</Text>
          <View style={{ width: 36 }} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn} testID="smart-trading-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Smart Trading Lock</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Decide your rules now, while you&apos;re calm — before FOMO or revenge-trading takes over.
        </Text>

        {/* ===== STRICT MODE BANNER ===== */}
        {cfg.strictMode && (
          <View style={styles.strictBanner} testID="strict-mode-active">
            <Ionicons name="shield-checkmark" size={18} color={colors.brand} />
            <Text style={styles.strictBannerText}>
              Strict Mode is ON — brokers can&apos;t be removed and your limit can&apos;t be raised.
            </Text>
          </View>
        )}

        {/* ===== TRADE LIMIT ===== */}
        <Pressable onPress={() => router.push("/daily-trading-plan" as any)} style={styles.planLink} testID="open-daily-plan">
          <Ionicons name="calendar-outline" size={18} color={colors.brand} />
          <Text style={styles.planLinkText}>Daily Trading Plan — sessions, time & stop-time</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.brand} />
        </Pressable>

        <Pressable onPress={() => router.push("/broker-circuit" as any)} style={styles.planLink} testID="open-broker-circuit">
          <Ionicons name="flash-outline" size={18} color={colors.brand} />
          <Text style={styles.planLinkText}>Broker Circuit Breaker — kill switch · Trader Pro</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.brand} />
        </Pressable>

        <Text style={styles.sectionLabel}>DAILY TRADE LIMIT</Text>
        <View style={styles.card}>
          <View style={styles.limitTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.limitCount} testID="trade-count">
                {count} <Text style={styles.limitOf}>/ {cfg.dailyTradeLimit} trades today</Text>
              </Text>
              <Text style={styles.cardHint}>Self-tracked · resets at midnight</Text>
            </View>
            <View style={styles.stepper}>
              <Pressable
                onPress={() => changeLimit(-1)}
                disabled={cfg.dailyTradeLimit <= MIN_TRADE_LIMIT}
                style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }, cfg.dailyTradeLimit <= MIN_TRADE_LIMIT && styles.stepBtnOff]}
                testID="limit-minus"
              >
                <Ionicons name="remove" size={20} color={colors.textPrimary} />
              </Pressable>
              <Text style={styles.stepValue}>{cfg.dailyTradeLimit}</Text>
              <Pressable
                onPress={() => changeLimit(1)}
                disabled={cfg.dailyTradeLimit >= MAX_TRADE_LIMIT || cfg.strictMode}
                style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }, (cfg.dailyTradeLimit >= MAX_TRADE_LIMIT || cfg.strictMode) && styles.stepBtnOff]}
                testID="limit-plus"
              >
                <Ionicons name="add" size={20} color={colors.textPrimary} />
              </Pressable>
            </View>
          </View>

          <View style={styles.logRow}>
            <Pressable
              onPress={() => void logTrade(1)}
              disabled={busy}
              style={({ pressed }) => [styles.logBtn, pressed && { opacity: 0.85 }]}
              testID="log-trade"
            >
              <Ionicons name="add-circle" size={18} color="#FFFFFF" />
              <Text style={styles.logBtnText}>Log a trade</Text>
            </Pressable>
            <Pressable
              onPress={() => void logTrade(-1)}
              disabled={busy || count === 0 || cfg.strictMode}
              style={({ pressed }) => [styles.undoBtn, pressed && { opacity: 0.6 }, (busy || count === 0 || cfg.strictMode) && { opacity: 0.4 }]}
              testID="undo-trade"
            >
              <Text style={styles.undoBtnText}>Undo</Text>
            </Pressable>
          </View>

          {limitReached && (
            <View style={styles.reachedBox} testID="limit-reached-box">
              <View style={styles.reachedHeader}>
                <Ionicons name="warning" size={18} color={colors.nuclear} />
                <Text style={styles.reachedTitle}>Limit reached</Text>
              </View>
              <Text style={styles.reachedText}>
                You&apos;ve hit your trades for today. Seal your brokers until midnight so you don&apos;t over-trade.
              </Text>
              <Pressable
                onPress={lockRestOfDay}
                style={({ pressed }) => [styles.reachedBtn, pressed && { opacity: 0.85 }]}
                testID="lock-rest-of-day"
              >
                <Ionicons name="lock-closed" size={18} color="#FFFFFF" />
                <Text style={styles.reachedBtnText}>LOCK TRADING APPS FOR THE DAY</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* ===== TRADING WINDOW ===== */}
        <Text style={styles.sectionLabel}>TRADING WINDOW</Text>
        <View style={styles.card}>
          {window && regionInfo && (
            <>
              <View style={styles.windowTop}>
                <View style={[styles.statusDot, window.status === "open" ? styles.dotOpen : styles.dotClosed]} />
                <Text style={styles.windowStatus}>
                  {window.status === "open" && "MARKET OPEN"}
                  {window.status === "pre_open" && "PRE-OPEN"}
                  {window.status === "post_close" && "MARKET CLOSED"}
                  {window.status === "weekend" && "WEEKEND · CLOSED"}
                </Text>
              </View>
              {window.status === "open" ? (
                <Text style={styles.windowBig} testID="window-countdown">
                  {formatHms(window.secondsUntilNextClose)}{" "}
                  <Text style={styles.windowSub}>until close</Text>
                </Text>
              ) : (
                <Text style={styles.windowBig}>
                  Opens {humanDay(window.nextOpen, new Date(), regionInfo.timezone)}{" "}
                  <Text style={styles.windowSub}>at {humanTime(window.nextOpen, regionInfo.timezone)}</Text>
                </Text>
              )}
              <Text style={styles.cardHint}>{regionInfo.label}</Text>

              <Pressable
                onPress={() => lockBrokers(Math.max(60, window.recommendedLockSeconds), "MARKET HOURS LOCK")}
                style={({ pressed }) => [styles.sealBtn, pressed && { opacity: 0.85 }]}
                testID="seal-until-close"
              >
                <Ionicons name="shield-checkmark" size={18} color="#FFFFFF" />
                <Text style={styles.sealBtnText}>
                  {window.status === "open" ? "SEAL UNTIL CLOSE" : "SEAL UNTIL NEXT CLOSE"}
                  {"  ·  "}
                  {formatHms(window.recommendedLockSeconds)}
                </Text>
              </Pressable>
              <Pressable onPress={() => router.push("/market-lock" as any)} style={styles.linkRow} testID="change-market-hours">
                <Ionicons name="options-outline" size={16} color={colors.brand} />
                <Text style={styles.linkText}>Change market / custom hours</Text>
              </Pressable>
            </>
          )}
        </View>

        {/* ===== BROKERS ===== */}
        <Text style={styles.sectionLabel}>TRADING APPS TO SEAL</Text>
        <View style={styles.card}>
          {BROKERS.map((b, i) => {
            const on = cfg.apps.includes(b.id);
            return (
              <Pressable
                key={b.id}
                onPress={() => toggleApp(b.id)}
                style={({ pressed }) => [styles.brokerRow, i < BROKERS.length - 1 && styles.brokerDivider, pressed && { opacity: 0.7 }]}
                testID={`broker-${b.id}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.brokerName}>{b.name}</Text>
                  <Text style={styles.brokerDomain}>{b.domains[0]}</Text>
                </View>
                <Ionicons
                  name={on ? "checkmark-circle" : "ellipse-outline"}
                  size={24}
                  color={on ? colors.brand : colors.textTertiary}
                />
              </Pressable>
            );
          })}
          <View style={styles.sitesRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sitesTitle}>Also block broker websites</Text>
              <Text style={styles.cardHint}>Seals browser logins to {brokerDomains(cfg.apps).length} sites during a lock.</Text>
            </View>
            <Switch
              value={cfg.blockSites}
              onValueChange={(v) => {
                if (!v && cfg.strictMode) {
                  Alert.alert("Strict Mode is on", "You can't turn off website blocking while Strict Mode is active.");
                  return;
                }
                persist({ ...cfg, blockSites: v });
              }}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="block-sites-switch"
            />
          </View>
        </View>

        {/* ===== STRICT MODE ===== */}
        <Text style={styles.sectionLabel}>STRICT MODE</Text>
        <View style={styles.card}>
          <View style={styles.strictRow}>
            <View style={{ flex: 1, paddingRight: space.md }}>
              <Text style={styles.strictTitle}>No casual overrides</Text>
              <Text style={styles.cardHint}>
                When on, you can&apos;t remove brokers, raise your limit, or disable website blocking. Active trading locks can never be ended early. Turning it off needs a deliberate hold.
              </Text>
            </View>
            {!cfg.strictMode ? (
              <Switch
                value={false}
                onValueChange={() => enableStrict()}
                trackColor={{ false: colors.border, true: colors.brand }}
                thumbColor="#FFFFFF"
                testID="strict-mode-switch"
              />
            ) : (
              <View style={styles.strictOnPill}>
                <Ionicons name="lock-closed" size={13} color={colors.brand} />
                <Text style={styles.strictOnText}>ON</Text>
              </View>
            )}
          </View>

          {cfg.strictMode && (
            <Pressable
              onPressIn={startStrictDisableHold}
              onPressOut={cancelStrictDisableHold}
              style={styles.holdBtn}
              testID="strict-hold-disable"
            >
              <View style={[styles.holdFill, { width: `${Math.round(holdProgress * 100)}%` }]} />
              <Text style={styles.holdText}>
                {holdProgress > 0 ? "KEEP HOLDING…" : "HOLD TO TURN OFF STRICT MODE"}
              </Text>
            </Pressable>
          )}
        </View>

        {/* ===== IMPULSE BREAK ===== */}
        <Text style={styles.sectionLabel}>IMPULSE BREAK</Text>
        <View style={styles.card}>
          <Text style={styles.strictTitle}>Pause before you trade</Text>
          <Text style={styles.cardHint}>
            A breathing pause with your rules, shown when you hit a sealed trading app. A moment to think — not a guarantee against losses.
          </Text>

          <Text style={styles.miniLabel}>DEFAULT LENGTH</Text>
          <View style={styles.chipRow}>
            {IMPULSE_DURATIONS.map((d) => {
              const on = cfg.impulseSeconds === d;
              return (
                <Pressable
                  key={d}
                  onPress={() => persist({ ...cfg, impulseSeconds: d })}
                  style={[styles.chip, on && styles.chipOn]}
                  testID={`impulse-dur-${d}`}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{impulseLabel(d)}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Breathing animation</Text>
            <Switch
              value={cfg.impulseBreathing}
              onValueChange={(v) => persist({ ...cfg, impulseBreathing: v })}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="impulse-breathing-switch"
            />
          </View>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Grounding prompts</Text>
            <Switch
              value={cfg.impulsePrompts}
              onValueChange={(v) => persist({ ...cfg, impulsePrompts: v })}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="impulse-prompts-switch"
            />
          </View>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, paddingRight: space.md }}>
              <Text style={styles.toggleLabel}>Pause when I open a broker app</Text>
              <Text style={styles.cardHint}>Shows this break automatically when you open a sealed broker app{NATIVE_AVAILABLE ? "" : " (works in the installed Android app)"}.</Text>
            </View>
            <Switch
              value={cfg.impulseGuardApps}
              onValueChange={(v) => persist({ ...cfg, impulseGuardApps: v })}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="impulse-guard-switch"
            />
          </View>

          <Pressable
            onPress={() => router.push({ pathname: "/impulse-break" as any, params: { seconds: String(cfg.impulseSeconds), source: "ondemand" } })}
            style={({ pressed }) => [styles.breakBtn, pressed && { opacity: 0.85 }]}
            testID="take-impulse-break"
          >
            <Ionicons name="pause-circle" size={18} color={colors.brand} />
            <Text style={styles.breakBtnText}>Take an impulse break now</Text>
          </Pressable>
        </View>

        {!NATIVE_AVAILABLE && (
          <View style={styles.previewNote} testID="smart-preview-note">
            <Text style={styles.previewLabel}>PREVIEW MODE</Text>
            <Text style={styles.previewText}>
              Rules and the server-timed lock are live. Actually blocking your broker apps runs only in the installed Android build.
            </Text>
          </View>
        )}

        <Text style={styles.footNote}>
          Locks can&apos;t be paused, shortened, or uninstalled mid-session — that&apos;s the whole point.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: { width: 36, height: 36, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.textPrimary, letterSpacing: -0.2 },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl, paddingTop: space.md },
  intro: { ...typography.body, color: colors.textSecondary, marginBottom: space.lg, lineHeight: 22 },

  planLink: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.brandDim, borderWidth: 1, borderColor: colors.borderActive, borderRadius: radii.md, paddingHorizontal: space.md, paddingVertical: 14, marginBottom: space.lg },
  planLinkText: { flex: 1, color: colors.brand, fontSize: 14, fontWeight: "800" },

  strictBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.brandDim,
    borderWidth: 1,
    borderColor: colors.borderActive,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.lg,
  },
  strictBannerText: { flex: 1, color: colors.textPrimary, fontSize: 12.5, fontWeight: "600", lineHeight: 18 },

  sectionLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm, marginTop: space.xs },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    marginBottom: space.lg,
  },
  cardHint: { ...typography.caption, color: colors.textTertiary, marginTop: 4, lineHeight: 16 },

  // Trade limit
  limitTopRow: { flexDirection: "row", alignItems: "center" },
  limitCount: { color: colors.textPrimary, fontSize: 24, fontWeight: "800" },
  limitOf: { color: colors.textSecondary, fontSize: 14, fontWeight: "600" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: {
    width: 40, height: 40, borderRadius: radii.sm,
    alignItems: "center", justifyContent: "center",
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
  },
  stepBtnOff: { opacity: 0.35 },
  stepValue: { color: colors.textPrimary, fontSize: 20, fontWeight: "800", minWidth: 24, textAlign: "center" },
  logRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: space.md },
  logBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.brand, borderRadius: radii.pill, paddingVertical: 13, minHeight: 48,
  },
  logBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  undoBtn: { paddingHorizontal: 16, paddingVertical: 13, minHeight: 48, justifyContent: "center" },
  undoBtnText: { color: colors.textSecondary, fontSize: 14, fontWeight: "700" },

  reachedBox: {
    marginTop: space.md, backgroundColor: colors.nuclearDim,
    borderRadius: radii.md, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)", padding: space.md,
  },
  reachedHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  reachedTitle: { color: colors.nuclear, fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },
  reachedText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: space.md },
  reachedBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.nuclear, borderRadius: radii.pill, paddingVertical: 14, minHeight: 50,
  },
  reachedBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },

  // Window
  windowTop: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  dotOpen: { backgroundColor: colors.safe },
  dotClosed: { backgroundColor: colors.textTertiary },
  windowStatus: { fontSize: 12, fontWeight: "800", letterSpacing: 1.2, color: colors.textPrimary },
  windowBig: { color: colors.textPrimary, fontSize: 22, fontWeight: "800", marginTop: 2 },
  windowSub: { color: colors.textSecondary, fontSize: 14, fontWeight: "600" },
  sealBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.brand, borderRadius: radii.pill, paddingVertical: 14, minHeight: 50, marginTop: space.md,
  },
  sealBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "center", marginTop: space.md, paddingVertical: 6 },
  linkText: { color: colors.brand, fontSize: 13, fontWeight: "700" },

  // Brokers
  brokerRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  brokerDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  brokerName: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  brokerDomain: { color: colors.textTertiary, fontSize: 12, marginTop: 2 },
  sitesRow: {
    flexDirection: "row", alignItems: "center", gap: space.sm,
    marginTop: space.sm, paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  sitesTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" },

  // Strict
  strictRow: { flexDirection: "row", alignItems: "center" },
  strictTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  strictOnPill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: colors.brandDim, borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 7,
  },
  strictOnText: { color: colors.brand, fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  holdBtn: {
    marginTop: space.md, minHeight: 50, borderRadius: radii.pill,
    borderWidth: 1, borderColor: colors.borderActive, backgroundColor: colors.bg,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
  },
  holdFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.brandDim },
  holdText: { color: colors.brand, fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },

  // Impulse break
  miniLabel: { color: colors.textTertiary, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginTop: space.md, marginBottom: space.sm },
  chipRow: { flexDirection: "row", gap: 10 },
  chip: {
    flex: 1, paddingVertical: 13, minHeight: 44, justifyContent: "center", borderRadius: radii.sm, alignItems: "center",
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.brandDim, borderColor: colors.brand },
  chipText: { color: colors.textSecondary, fontSize: 14, fontWeight: "700" },
  chipTextOn: { color: colors.brand },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space.md },
  toggleLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  breakBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    marginTop: space.md, minHeight: 48, borderRadius: radii.pill,
    borderWidth: 1, borderColor: colors.borderActive, backgroundColor: colors.brandDim,
  },
  breakBtnText: { color: colors.brand, fontSize: 14, fontWeight: "800" },

  previewNote: { backgroundColor: colors.brandSoft, padding: space.md, borderRadius: radii.md, marginBottom: space.md },
  previewLabel: { color: colors.brand, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 6 },
  previewText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },

  footNote: { ...typography.caption, color: colors.textTertiary, textAlign: "center", lineHeight: 18 },
});
