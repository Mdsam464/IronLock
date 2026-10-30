// Broker Circuit Breaker — a Trader Pro Smart Feature.
//
// Connect a brokerage account and arm a tilt circuit breaker. When a daily
// loss % or round-trips/hour threshold is breached, IronLock puts the account
// into a server-authoritative REDUCE-ONLY regime (cancels any order that would
// open/increase a position, leaves closing orders alone) until today's market
// close. Alpaca is wired live; Zerodha / IBKR are listed as coming-soon
// connectors.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
  TextInput,
  Alert,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";

import { colors, radii, space, typography } from "@/src/lib/theme";
import { api, type BrokerStatus, type CircuitSnapshot } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { ensureSmartConfig, brokerDomains, BROKERS } from "@/src/lib/smart-trading";

type Tab = "loading" | "locked" | "connect" | "dashboard";

const BROKER_OPTIONS = [
  { id: "alpaca", name: "Alpaca", sub: "Stocks & crypto · live now", live: true },
  { id: "zerodha", name: "Zerodha Kite", sub: "NSE/BSE · login with Zerodha", live: true },
  { id: "ibkr", name: "Interactive Brokers", sub: "Coming soon", live: false },
];

function fmtMoney(n: number, cur = "USD") {
  const sym = cur === "INR" ? "₹" : "$";
  return `${sym}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}
function fmtCountdown(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function BrokerCircuit() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("loading");
  const [deviceId, setDeviceId] = useState<string>("");
  const [broker, setBroker] = useState<BrokerStatus | null>(null);
  const [snap, setSnap] = useState<CircuitSnapshot | null>(null);
  const [syncing, setSyncing] = useState(false);

  // connect form
  const [chosenBroker, setChosenBroker] = useState("alpaca");
  const [keyId, setKeyId] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [paper, setPaper] = useState(true);
  const [connecting, setConnecting] = useState(false);

  // config inputs (string for the text fields)
  const [enabled, setEnabled] = useState(false);
  const [ddStr, setDdStr] = useState("");
  const [rtStr, setRtStr] = useState("");

  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadAll = useCallback(async () => {
    const did = await getOrCreateDeviceId();
    setDeviceId(did);
    let prem: any = null;
    try {
      prem = await api.premiumStatus(did);
    } catch {
      /* treat as not-pro */
    }
    if (!prem || prem.tier !== "trader_pro" || !prem.active) {
      setTab("locked");
      return;
    }
    try {
      const st = await api.smartBrokerStatus(did);
      setBroker(st);
      if (st.connected) {
        const cfg = await api.smartCircuitConfigGet(did);
        setEnabled(!!cfg.config.enabled);
        setDdStr(cfg.config.max_daily_drawdown_pct != null ? String(cfg.config.max_daily_drawdown_pct) : "");
        setRtStr(cfg.config.max_round_trips_per_hour != null ? String(cfg.config.max_round_trips_per_hour) : "");
        setTab("dashboard");
      } else {
        setTab("connect");
      }
    } catch {
      setTab("connect");
    }
  }, []);

  const sync = useCallback(
    async (silent = true) => {
      if (!deviceId) return;
      if (!silent) setSyncing(true);
      try {
        const s = await api.smartCircuitSync(deviceId);
        setSnap(s);
      } catch (e: any) {
        if (!silent) {
          Alert.alert("Couldn't sync", e?.detail?.message || e?.message || "Try again in a moment.");
        }
      } finally {
        if (!silent) setSyncing(false);
      }
    },
    [deviceId],
  );

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        await loadAll();
        if (alive) {
          // first sync happens once we know the device is connected
        }
      })();
      return () => {
        alive = false;
      };
    }, [loadAll]),
  );

  // Auto-sync every 30s while on the dashboard.
  useEffect(() => {
    if (tab === "dashboard" && deviceId) {
      void sync(true);
      if (tickRef.current) clearInterval(tickRef.current);
      tickRef.current = setInterval(() => void sync(true), 30000);
    }
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [tab, deviceId, sync]);

  // Local 1s countdown for the cool-off chip.
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const refreshAfterConnect = useCallback(async () => {
    if (!deviceId) return;
    const st = await api.smartBrokerStatus(deviceId);
    setBroker(st);
    if (st.connected) {
      const cfg = await api.smartCircuitConfigGet(deviceId);
      setEnabled(!!cfg.config.enabled);
      setDdStr(cfg.config.max_daily_drawdown_pct != null ? String(cfg.config.max_daily_drawdown_pct) : "");
      setRtStr(cfg.config.max_round_trips_per_hour != null ? String(cfg.config.max_round_trips_per_hour) : "");
      setTab("dashboard");
    }
  }, [deviceId]);

  const doConnect = useCallback(async () => {
    if (!deviceId) return;
    const opt = BROKER_OPTIONS.find((b) => b.id === chosenBroker);
    if (!opt?.live) {
      Alert.alert("Coming soon", `${opt?.name} isn't available yet. Alpaca is fully supported today.`);
      return;
    }
    if (!keyId.trim() || !secretKey.trim()) {
      Alert.alert("Missing keys", "Enter both your API key and secret.");
      return;
    }
    setConnecting(true);
    try {
      const st = await api.smartBrokerConnect({
        device_id: deviceId,
        broker: chosenBroker,
        key_id: keyId.trim(),
        secret_key: secretKey.trim(),
        paper,
      });
      setBroker(st);
      setKeyId("");
      setSecretKey("");
      const cfg = await api.smartCircuitConfigGet(deviceId);
      setEnabled(!!cfg.config.enabled);
      setDdStr(cfg.config.max_daily_drawdown_pct != null ? String(cfg.config.max_daily_drawdown_pct) : "");
      setRtStr(cfg.config.max_round_trips_per_hour != null ? String(cfg.config.max_round_trips_per_hour) : "");
      setTab("dashboard");
    } catch (e: any) {
      Alert.alert("Connection failed", e?.detail?.message || e?.message || "Check your keys and try again.");
    } finally {
      setConnecting(false);
    }
  }, [deviceId, chosenBroker, keyId, secretKey, paper]);

  const doZerodhaLogin = useCallback(async () => {
    if (!deviceId) return;
    setConnecting(true);
    try {
      const returnUrl = Linking.createURL("zerodha-done");
      const { login_url } = await api.smartZerodhaLoginUrl(deviceId, returnUrl);
      const res = await WebBrowser.openAuthSessionAsync(login_url, returnUrl);
      if (res.type === "success" && res.url && res.url.includes("status=success")) {
        await refreshAfterConnect();
        if (tab !== "dashboard") {
          Alert.alert("Almost there", "Zerodha login finished. Tap Refresh if your account doesn't show yet.");
        }
      } else if (res.type === "success") {
        Alert.alert("Zerodha", "Login didn't complete. Please try again.");
      }
      // cancel/dismiss → do nothing
    } catch (e: any) {
      const msg = e?.detail?.message || e?.message || "Couldn't start Zerodha login.";
      Alert.alert(e?.detail?.reason === "kite_not_configured" ? "Zerodha not set up yet" : "Zerodha login", msg);
    } finally {
      setConnecting(false);
    }
  }, [deviceId, refreshAfterConnect, tab]);

  const saveConfig = useCallback(
    async (patch: { enabled?: boolean; max_daily_drawdown_pct?: number | null; max_round_trips_per_hour?: number | null }) => {
      if (!deviceId) return;
      try {
        const r = await api.smartCircuitConfigPut(deviceId, patch);
        setEnabled(!!r.config.enabled);
        setDdStr(r.config.max_daily_drawdown_pct != null ? String(r.config.max_daily_drawdown_pct) : "");
        setRtStr(r.config.max_round_trips_per_hour != null ? String(r.config.max_round_trips_per_hour) : "");
        void sync(true);
      } catch (e: any) {
        Alert.alert("Couldn't save", e?.detail?.message || e?.message || "Try again.");
      }
    },
    [deviceId, sync],
  );

  const commitThresholds = useCallback(() => {
    const dd = parseFloat(ddStr);
    const rt = parseInt(rtStr, 10);
    void saveConfig({
      max_daily_drawdown_pct: Number.isFinite(dd) && dd > 0 ? dd : null,
      max_round_trips_per_hour: Number.isFinite(rt) && rt > 0 ? rt : null,
    });
  }, [ddStr, rtStr, saveConfig]);

  const panic = useCallback(() => {
    Alert.alert(
      "Stop me now?",
      "This trips the circuit breaker immediately: new position-opening orders will be cancelled and your account stays reduce-only until today's close. You can't undo this.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Stop me",
          style: "destructive",
          onPress: async () => {
            try {
              const s = await api.smartCircuitPanic(deviceId);
              setSnap(s);
            } catch (e: any) {
              Alert.alert("Couldn't trip", e?.detail?.message || e?.message || "Try again.");
            }
          },
        },
      ],
    );
  }, [deviceId]);

  const sealBrokerApps = useCallback(async () => {
    const secs = snap?.breaker.seconds_until_close || 0;
    const cfg = await ensureSmartConfig();
    const apps = cfg.apps.length ? cfg.apps : BROKERS.map((b) => b.id);
    router.push({
      pathname: "/lock-setup" as any,
      params: {
        seconds: String(Math.max(60, secs || 3600)),
        preset: "smart_trading",
        packages: apps.join(","),
        domains: brokerDomains(apps).join(","),
        title: "COOL-OFF LOCK",
      },
    });
  }, [snap, router]);

  const disconnect = useCallback(() => {
    Alert.alert("Disconnect broker?", "This removes your stored API keys and disarms the breaker.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: async () => {
          try {
            await api.smartBrokerDisconnect(deviceId);
            setBroker(null);
            setSnap(null);
            setTab("connect");
          } catch (e: any) {
            Alert.alert("Couldn't disconnect", e?.message || "Try again.");
          }
        },
      },
    ]);
  }, [deviceId]);

  // ---- Header ----
  const Header = (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn} testID="circuit-back">
        <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
      </Pressable>
      <Text style={styles.headerTitle}>Circuit Breaker</Text>
      <View style={{ width: 36 }} />
    </View>
  );

  if (tab === "loading") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        {Header}
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand} />
        </View>
      </SafeAreaView>
    );
  }

  if (tab === "locked") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        {Header}
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.lockedHero}>
            <Ionicons name="flash" size={40} color={colors.brand} />
            <Text style={styles.lockedTitle}>Trader Pro Smart Feature</Text>
            <Text style={styles.lockedText}>
              The Broker Circuit Breaker connects directly to your brokerage and sits in your order-flow loop. When you tilt — past your daily loss limit or over-trading — it puts your account into reduce-only mode until the market closes.
            </Text>
          </View>
          <View style={styles.card}>
            <FeatureRow icon="git-branch" text="Connect Alpaca & Zerodha Kite (live) · IBKR coming" />
            <FeatureRow icon="trending-down" text="Daily drawdown kill switch" />
            <FeatureRow icon="repeat" text="Round-trips-per-hour limiter" />
            <FeatureRow icon="lock-closed" text="Reduce-only: only closing orders allowed" />
            <FeatureRow icon="time" text="Asymmetric cool-off until market close" />
          </View>
          <Pressable
            onPress={() => router.push("/paywall" as any)}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
            testID="circuit-upgrade"
          >
            <Text style={styles.primaryBtnText}>UNLOCK WITH TRADER PRO</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (tab === "connect") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        {Header}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.intro}>
              Connect a brokerage account so the circuit breaker can read your live P&amp;L and cancel tilt trades at the source.
            </Text>

            <Text style={styles.sectionLabel}>CHOOSE A BROKER</Text>
            <View style={styles.card}>
              {BROKER_OPTIONS.map((b, i) => {
                const on = chosenBroker === b.id;
                return (
                  <Pressable
                    key={b.id}
                    onPress={() => (b.live ? setChosenBroker(b.id) : Alert.alert("Coming soon", `${b.name} isn't available yet.`))}
                    style={({ pressed }) => [styles.brokerRow, i < BROKER_OPTIONS.length - 1 && styles.divider, pressed && { opacity: 0.7 }]}
                    testID={`circuit-broker-${b.id}`}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.brokerName, !b.live && { color: colors.textTertiary }]}>{b.name}</Text>
                      <Text style={styles.brokerSub}>{b.sub}</Text>
                    </View>
                    <Ionicons
                      name={on ? "radio-button-on" : b.live ? "radio-button-off" : "lock-closed"}
                      size={22}
                      color={on ? colors.brand : colors.textTertiary}
                    />
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>API KEYS</Text>
            {chosenBroker === "alpaca" ? (
            <View style={styles.card}>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1, paddingRight: space.md }}>
                  <Text style={styles.fieldLabel}>Paper trading</Text>
                  <Text style={styles.cardHint}>Use Alpaca paper keys to test safely. Turn off for a live account.</Text>
                </View>
                <Switch
                  value={paper}
                  onValueChange={setPaper}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  thumbColor="#FFFFFF"
                  testID="circuit-paper-switch"
                />
              </View>
              <Text style={styles.fieldLabel}>API key ID</Text>
              <TextInput
                value={keyId}
                onChangeText={setKeyId}
                placeholder="PK… / AK…"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="characters"
                autoCorrect={false}
                style={styles.input}
                testID="circuit-key-input"
              />
              <Text style={styles.fieldLabel}>API secret</Text>
              <TextInput
                value={secretKey}
                onChangeText={setSecretKey}
                placeholder="Your secret key"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                style={styles.input}
                testID="circuit-secret-input"
              />
              <Text style={styles.cardHint}>
                Keys are stored securely on your account and never shown again. We recommend a key scoped to trading only.
              </Text>
            </View>
            ) : (
            <View style={styles.card}>
              <View style={styles.featureRow}>
                <Ionicons name="shield-checkmark" size={18} color={colors.brand} />
                <Text style={styles.featureText}>Log in with your Zerodha account — no keys to copy</Text>
              </View>
              <View style={styles.featureRow}>
                <Ionicons name="lock-closed" size={18} color={colors.brand} />
                <Text style={styles.featureText}>IronLock never sees your password; access renews daily</Text>
              </View>
              <Text style={styles.cardHint}>
                You&apos;ll be sent to Zerodha&apos;s secure login, then brought back here. Zerodha sessions expire every morning, so you&apos;ll re-login once a day.
              </Text>
            </View>
            )}

            {chosenBroker === "zerodha" ? (
              <Pressable
                onPress={doZerodhaLogin}
                disabled={connecting}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }, connecting && { opacity: 0.6 }]}
                testID="circuit-zerodha-login"
              >
                {connecting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>LOGIN WITH ZERODHA</Text>}
              </Pressable>
            ) : (
              <Pressable
                onPress={doConnect}
                disabled={connecting}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }, connecting && { opacity: 0.6 }]}
                testID="circuit-connect-btn"
              >
                {connecting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>CONNECT BROKER</Text>}
              </Pressable>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // ---- dashboard ----
  const tripped = snap?.breaker.tripped;
  const pnl = snap?.metrics.daily_pnl_pct;
  const cooloffSec = snap?.breaker.cooloff_until
    ? Math.max(0, Math.floor((new Date(snap.breaker.cooloff_until).getTime() - nowMs) / 1000))
    : snap?.breaker.seconds_until_close || 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {Header}
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/* Breaker status banner */}
        {snap && (
          <View style={[styles.statusCard, tripped ? styles.statusTripped : styles.statusArmed]} testID="circuit-status">
            <View style={styles.statusTop}>
              <Ionicons
                name={tripped ? "alert-circle" : enabled ? "shield-checkmark" : "shield-outline"}
                size={22}
                color={tripped ? colors.nuclear : enabled ? colors.safe : colors.textTertiary}
              />
              <Text style={[styles.statusTitle, { color: tripped ? colors.nuclear : enabled ? colors.safe : colors.textSecondary }]}>
                {tripped ? "CIRCUIT TRIPPED" : enabled ? "ARMED" : "NOT ARMED"}
              </Text>
            </View>
            <Text style={styles.statusDetail}>
              {tripped
                ? snap.breaker.detail || "Reduce-only until market close."
                : enabled
                ? "Watching your P&L and trade frequency."
                : "Set your limits below and arm the breaker."}
            </Text>
            {tripped && (
              <>
                <View style={styles.tripMeta}>
                  <Ionicons name="time-outline" size={15} color={colors.nuclear} />
                  <Text style={styles.tripMetaText}>Cool-off: {fmtCountdown(cooloffSec)} to close</Text>
                </View>
                <Text style={styles.tripMetaText}>
                  {snap.breaker.canceled_orders_total} opening order(s) cancelled · reduce-only active
                </Text>
                <Pressable onPress={sealBrokerApps} style={({ pressed }) => [styles.sealBtn, pressed && { opacity: 0.85 }]} testID="circuit-seal-apps">
                  <Ionicons name="lock-closed" size={17} color="#FFFFFF" />
                  <Text style={styles.sealBtnText}>SEAL BROKER APPS UNTIL CLOSE</Text>
                </Pressable>
              </>
            )}
          </View>
        )}

        {/* Live metrics */}
        <Text style={styles.sectionLabel}>LIVE · {(broker?.broker || "").toUpperCase()}{broker?.paper ? " PAPER" : " LIVE"}</Text>
        <View style={styles.card}>
          {snap ? (
            <>
              <View style={styles.metricRow}>
                <Text style={styles.metricLabel}>Equity</Text>
                <Text style={styles.metricValue}>{fmtMoney(snap.account.equity, snap.account.currency)}</Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricLabel}>Today&apos;s P&amp;L</Text>
                <Text style={[styles.metricValue, { color: pnl == null ? colors.textPrimary : pnl < 0 ? colors.nuclear : colors.safe }]} testID="circuit-pnl">
                  {pnl == null ? "—" : `${pnl > 0 ? "+" : ""}${pnl.toFixed(2)}%`}
                </Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricLabel}>Round-trips (1h)</Text>
                <Text style={styles.metricValue} testID="circuit-roundtrips">{snap.metrics.round_trips_last_hour}</Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricLabel}>Open positions / orders</Text>
                <Text style={styles.metricValue}>{snap.metrics.open_positions} / {snap.metrics.open_orders}</Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricLabel}>Market</Text>
                <Text style={styles.metricValue}>{snap.market.is_open ? "Open" : "Closed"}</Text>
              </View>
            </>
          ) : (
            <ActivityIndicator color={colors.brand} />
          )}
          <Pressable onPress={() => void sync(false)} style={styles.syncRow} testID="circuit-sync">
            {syncing ? <ActivityIndicator color={colors.brand} size="small" /> : <Ionicons name="refresh" size={16} color={colors.brand} />}
            <Text style={styles.syncText}>Sync now</Text>
          </Pressable>
        </View>

        {/* Thresholds */}
        <Text style={styles.sectionLabel}>TILT LIMITS</Text>
        <View style={styles.card}>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, paddingRight: space.md }}>
              <Text style={styles.fieldLabel}>Arm the circuit breaker</Text>
              <Text style={styles.cardHint}>When on, breaching a limit trips reduce-only mode automatically.</Text>
            </View>
            <Switch
              value={enabled}
              onValueChange={(v) => void saveConfig({ enabled: v })}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor="#FFFFFF"
              testID="circuit-enable-switch"
            />
          </View>

          <View style={styles.thresholdRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Max daily loss</Text>
              <Text style={styles.cardHint}>Trips when today&apos;s P&amp;L drops to this loss %.</Text>
            </View>
            <View style={styles.inputWrap}>
              <Text style={styles.inputPrefix}>-</Text>
              <TextInput
                value={ddStr}
                onChangeText={setDdStr}
                onBlur={commitThresholds}
                placeholder="2"
                placeholderTextColor={colors.textTertiary}
                keyboardType="decimal-pad"
                style={styles.smallInput}
                testID="circuit-dd-input"
              />
              <Text style={styles.inputSuffix}>%</Text>
            </View>
          </View>

          <View style={styles.thresholdRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Max round-trips / hour</Text>
              <Text style={styles.cardHint}>Trips when you hit this many round-trips in an hour.</Text>
            </View>
            <View style={styles.inputWrap}>
              <TextInput
                value={rtStr}
                onChangeText={setRtStr}
                onBlur={commitThresholds}
                placeholder="5"
                placeholderTextColor={colors.textTertiary}
                keyboardType="number-pad"
                style={styles.smallInput}
                testID="circuit-rt-input"
              />
              <Text style={styles.inputSuffix}>/hr</Text>
            </View>
          </View>
          <Text style={styles.cardHint}>Leave a field blank to turn that limit off.</Text>
        </View>

        {/* Panic */}
        {!tripped && (
          <Pressable onPress={panic} style={({ pressed }) => [styles.panicBtn, pressed && { opacity: 0.85 }]} testID="circuit-panic">
            <Ionicons name="hand-left" size={18} color={colors.nuclear} />
            <Text style={styles.panicText}>STOP ME NOW (PANIC KILL SWITCH)</Text>
          </Pressable>
        )}

        {/* Broker row */}
        <View style={styles.card}>
          <View style={styles.metricRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>{(broker?.broker || "Broker").toUpperCase()} connected</Text>
              <Text style={styles.cardHint}>
                Acct {broker?.account_masked || "—"} · key {broker?.key_masked || "—"}
              </Text>
            </View>
            <Pressable onPress={disconnect} hitSlop={8} testID="circuit-disconnect">
              <Text style={styles.disconnectText}>Disconnect</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.footNote}>
          IronLock cancels any new position-opening order within seconds while tripped, but it isn&apos;t your order router — it can&apos;t block an order the instant you place it in the broker&apos;s own app.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function FeatureRow({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={styles.featureRow}>
      <Ionicons name={icon} size={18} color={colors.brand} />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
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

  // locked
  lockedHero: { alignItems: "center", paddingVertical: space.lg, gap: 10 },
  lockedTitle: { fontSize: 22, fontWeight: "800", color: colors.textPrimary, textAlign: "center" },
  lockedText: { ...typography.body, color: colors.textSecondary, textAlign: "center", lineHeight: 22 },
  featureRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  featureText: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: "600" },

  // connect
  brokerRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  brokerName: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  brokerSub: { color: colors.textTertiary, fontSize: 12, marginTop: 2 },
  fieldLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "700", marginTop: space.sm },
  input: {
    marginTop: 6,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
    color: colors.textPrimary,
    fontSize: 15,
  },

  primaryBtn: {
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
    paddingVertical: 16,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: space.sm,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", letterSpacing: 0.5 },

  // dashboard status
  statusCard: { borderRadius: radii.md, borderWidth: 1, padding: space.md, marginBottom: space.lg },
  statusArmed: { backgroundColor: colors.surface, borderColor: colors.border },
  statusTripped: { backgroundColor: colors.nuclearDim, borderColor: "rgba(239,68,68,0.35)" },
  statusTop: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  statusTitle: { fontSize: 15, fontWeight: "800", letterSpacing: 1 },
  statusDetail: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  tripMeta: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  tripMetaText: { color: colors.nuclear, fontSize: 12.5, fontWeight: "700", marginTop: 4 },
  sealBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.nuclear, borderRadius: radii.pill, paddingVertical: 14, minHeight: 50, marginTop: space.md,
  },
  sealBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },

  // metrics
  metricRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  metricLabel: { color: colors.textSecondary, fontSize: 14, fontWeight: "600" },
  metricValue: { color: colors.textPrimary, fontSize: 15, fontWeight: "800" },
  syncRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: space.sm, paddingVertical: 8 },
  syncText: { color: colors.brand, fontSize: 13, fontWeight: "700" },

  // thresholds
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  thresholdRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space.md, gap: space.md },
  inputWrap: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm,
    paddingHorizontal: 12, minHeight: 48,
  },
  inputPrefix: { color: colors.textSecondary, fontSize: 16, fontWeight: "700" },
  inputSuffix: { color: colors.textSecondary, fontSize: 14, fontWeight: "700", marginLeft: 2 },
  smallInput: { minWidth: 44, textAlign: "center", color: colors.textPrimary, fontSize: 16, fontWeight: "800", paddingVertical: 10 },

  panicBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    borderRadius: radii.pill, borderWidth: 1, borderColor: "rgba(239,68,68,0.4)", backgroundColor: colors.nuclearDim,
    paddingVertical: 14, minHeight: 50, marginBottom: space.lg,
  },
  panicText: { color: colors.nuclear, fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },

  disconnectText: { color: colors.nuclear, fontSize: 14, fontWeight: "700" },
  footNote: { ...typography.caption, color: colors.textTertiary, textAlign: "center", lineHeight: 18, marginTop: space.sm },
});
