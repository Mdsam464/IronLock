// Admin dashboard — one-tap force-update control panel.
//
// Access model:
//   * Only reachable via /admin route from the Settings screen
//   * Settings only renders the "Admin" row when /api/admin/whoami returns
//     is_admin=true (allowlist by email in ADMIN_EMAILS env var)
//   * The backend re-verifies every request — the frontend gate is UX only
//
// UX:
//   * Two blocks (Android + iOS). Each has min/latest version fields, an
//     optional custom message, and an optional custom update URL.
//   * "Save & broadcast" pushes the config. All devices pick it up within
//     30 min (or immediately on next foreground/cold-start).
//   * Quick actions at the bottom for the two most common flows:
//       - Force-update everyone on 1.0.x → 1.1.0
//       - Soft-nudge only
//       - Clear/reset the gate (deactivate)

import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  AppState,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { mixpanel } from "@/src/lib/mixpanel";
import { BroadcastSection } from "@/src/components/admin/BroadcastSection";

type PlatformConfig = {
  min_version: string;
  latest_version: string;
  update_url: string | null;
  message: string | null;
};

type FullConfig = {
  android: PlatformConfig;
  ios: PlatformConfig;
  updated_at?: string;
  updated_by?: string;
};

const EMPTY_CONFIG: FullConfig = {
  android: { min_version: "1.0.0", latest_version: "1.0.0", update_url: null, message: null },
  ios: { min_version: "1.0.0", latest_version: "1.0.0", update_url: null, message: null },
};

/** Format a "last updated" delta as "just now", "12s ago", "3m ago", etc. */
function formatFreshness(deltaMs: number): string {
  if (deltaMs < 3_000) return "just now";
  if (deltaMs < 60_000) return `${Math.floor(deltaMs / 1000)}s ago`;
  if (deltaMs < 3_600_000) return `${Math.floor(deltaMs / 60_000)}m ago`;
  return `${Math.floor(deltaMs / 3_600_000)}h ago`;
}

export default function AdminScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [config, setConfig] = useState<FullConfig>(EMPTY_CONFIG);
  // Business metrics (Option B — subscription analytics)
  type Metrics = Awaited<ReturnType<typeof api.adminBusinessMetrics>>;
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsBusy, setMetricsBusy] = useState(false);
  const [metricsCurrency, setMetricsCurrency] = useState<"usd" | "inr">("usd");
  // Track last successful refresh so we can show a "Updated Xs ago" label
  // and so we can throttle focus-refreshes (avoid hammering the backend if
  // the user rapidly toggles tabs).
  const [lastRefreshed, setLastRefreshed] = useState<number | null>(null);
  const lastRefreshedRef = useRef<number>(0);
  // Bump this to force `load()` to skip its throttle (used by manual
  // pull-to-refresh and post-broadcast refresh).
  const forceReloadRef = useRef<boolean>(false);

  // Live "· 5s ago" label — ticks every 5s so the freshness indicator
  // clearly advances even when the underlying numbers don't change.
  // Prevents the "did the refresh even do anything?" confusion.
  const [freshnessTick, setFreshnessTick] = useState(0);
  useEffect(() => {
    if (!lastRefreshed) return;
    const id = setInterval(() => setFreshnessTick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [lastRefreshed]);

  // ---- Load current config + verify admin -------------------------------
  const load = useCallback(async (opts?: { silent?: boolean; force?: boolean }) => {
    const silent = !!opts?.silent;
    const force = !!opts?.force || forceReloadRef.current;
    forceReloadRef.current = false;

    // Focus-refresh throttle: don't re-fetch if we successfully loaded
    // less than 10 seconds ago (prevents thrash when the user quickly
    // switches tabs). Manual pull-to-refresh bypasses via `force: true`.
    if (!force && lastRefreshedRef.current && Date.now() - lastRefreshedRef.current < 10_000) {
      return;
    }

    if (!silent) setLoading(true);
    try {
      const who = await api.adminWhoami();
      setAuthorized(who.is_admin);
      setAdminEmail(who.email);
      if (!who.is_admin) return;
      const [cfg, m] = await Promise.all([
        api.adminGetVersionGate(),
        api.adminBusinessMetrics(metricsCurrency).catch(() => null),
      ]);
      setConfig(cfg);
      setMetrics(m);
      const now = Date.now();
      lastRefreshedRef.current = now;
      setLastRefreshed(now);
    } catch (e: any) {
      // Only surface an alert on the initial mount — silent refreshes
      // (focus / pull-to-refresh) should fail quietly so the UI doesn't
      // spam the admin every time they open the tab on flaky wifi.
      if (!silent) {
        setAuthorized(false);
        Alert.alert("Not authorized", e?.message || "Only admins can access this screen.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [metricsCurrency]);

  useEffect(() => { void load(); }, [load]);

  // Re-fetch every time the screen regains focus (returning from another
  // tab, deep-link, back navigation). This is the fix for "data is stale
  // after reopening the dashboard".
  useFocusEffect(
    useCallback(() => {
      void load({ silent: true });
    }, [load]),
  );

  // Also re-fetch when the app comes back to the foreground — covers the
  // case where the admin puts the phone down for 20 minutes and then
  // returns. Uses the same throttle so rapid background/foreground swaps
  // (e.g. notification tray) don't hammer the backend.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void load({ silent: true });
    });
    return () => sub.remove();
  }, [load]);

  // Pull-to-refresh handler. Always forces a fetch (bypasses the 10s
  // throttle) since the user is explicitly asking for fresh data.
  const onPullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load({ silent: true, force: true });
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // Refresh just the metrics without re-loading the whole screen.
  const refreshMetrics = useCallback(async () => {
    setMetricsBusy(true);
    try {
      const m = await api.adminBusinessMetrics(metricsCurrency);
      setMetrics(m);
      // Update the freshness ticker so the "· just now" label re-arms.
      // Without this the label stayed frozen at the initial load time and
      // users thought the refresh button was doing nothing.
      const now = Date.now();
      lastRefreshedRef.current = now;
      setLastRefreshed(now);
    } catch (e: any) {
      Alert.alert("Couldn't refresh metrics", e?.message || "Please try again.");
    } finally {
      setMetricsBusy(false);
    }
  }, [metricsCurrency]);

  // ---- Field updater helpers -------------------------------------------
  const updateField = (
    platform: "android" | "ios",
    key: keyof PlatformConfig,
    value: string | null,
  ) => {
    setConfig((c) => ({
      ...c,
      [platform]: { ...c[platform], [key]: value },
    }));
  };

  // ---- Save -------------------------------------------------------------
  const save = useCallback(async () => {
    setSaving(true);
    try {
      const payload = {
        android_min_version: config.android.min_version,
        android_latest_version: config.android.latest_version,
        android_update_url: config.android.update_url,
        android_message: config.android.message,
        ios_min_version: config.ios.min_version,
        ios_latest_version: config.ios.latest_version,
        ios_update_url: config.ios.update_url,
        ios_message: config.ios.message,
      };
      const res = await api.adminSetVersionGate(payload);
      mixpanel.track("admin_version_gate_saved", {
        android_min: config.android.min_version,
        android_latest: config.android.latest_version,
      });
      Alert.alert(
        "Broadcast sent",
        `Config saved by ${res.updated_by}.\n\nAll devices will pick it up within 30 minutes, or immediately on their next foreground / cold-start.`,
      );
    } catch (e: any) {
      Alert.alert("Save failed", e?.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  }, [config]);

  // ---- Quick actions ----------------------------------------------------
  const confirmDestructive = (title: string, msg: string, action: () => void) => {
    Alert.alert(title, msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", style: "destructive", onPress: action },
    ]);
  };

  const quickBlockBelow = () => {
    const target = config.android.latest_version || "1.0.0";
    confirmDestructive(
      "Force update everyone below latest",
      `All devices running below v${target} will be HARD BLOCKED. They must update or close the app.\n\nProceed?`,
      () => {
        setConfig((c) => ({
          ...c,
          android: { ...c.android, min_version: target },
          ios: { ...c.ios, min_version: target },
        }));
      },
    );
  };

  const quickSoftNudge = () => {
    const latest = config.android.latest_version || "1.0.0";
    setConfig((c) => ({
      ...c,
      android: { ...c.android, min_version: "1.0.0", latest_version: latest },
      ios: { ...c.ios, min_version: "1.0.0", latest_version: latest },
    }));
  };

  const quickReset = () => {
    confirmDestructive(
      "Reset gate",
      "This will set both platforms back to a no-op (min & latest = 1.0.0). All popups disappear.\n\nProceed?",
      () => {
        setConfig((c) => ({
          android: { ...c.android, min_version: "1.0.0", latest_version: "1.0.0", message: null },
          ios: { ...c.ios, min_version: "1.0.0", latest_version: "1.0.0", message: null },
        }));
      },
    );
  };

  // ---- UI ---------------------------------------------------------------
  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <ActivityIndicator color={colors.brand} style={{ flex: 1 }} />
      </SafeAreaView>
    );
  }

  if (authorized === false) {
    return (
      <SafeAreaView style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.deniedWrap}>
          <Ionicons name="lock-closed" size={40} color={colors.textTertiary} />
          <Text style={styles.deniedTitle}>Admin only</Text>
          <Text style={styles.deniedMsg}>
            You need to be signed in with an admin account to see this page.
          </Text>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <Text style={styles.backBtnText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={16}>
            <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Admin · Force Update</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onPullRefresh}
              tintColor={colors.brand}
              colors={[colors.brand]}
              title="Refreshing metrics…"
              titleColor={colors.textSecondary}
            />
          }
        >
          <View style={styles.banner}>
            <Ionicons name="shield-checkmark" size={16} color={colors.brand} />
            <Text style={styles.bannerText}>
              Signed in as {adminEmail || "admin"}
            </Text>
          </View>

          {/* ==== BUSINESS METRICS (Option B) ==== */}
          <View style={styles.metricsHeader}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flex: 1 }}>
              <Text style={styles.sectionLabel}>BUSINESS METRICS</Text>
              {lastRefreshed ? (
                <Text style={styles.freshnessLabel} key={freshnessTick}>
                  · {formatFreshness(Date.now() - lastRefreshed)}
                </Text>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <Pressable
                onPress={() => setMetricsCurrency("usd")}
                style={[styles.currencyPill, metricsCurrency === "usd" && styles.currencyPillActive]}
              >
                <Text style={[styles.currencyPillText, metricsCurrency === "usd" && styles.currencyPillTextActive]}>USD</Text>
              </Pressable>
              <Pressable
                onPress={() => setMetricsCurrency("inr")}
                style={[styles.currencyPill, metricsCurrency === "inr" && styles.currencyPillActive]}
              >
                <Text style={[styles.currencyPillText, metricsCurrency === "inr" && styles.currencyPillTextActive]}>INR</Text>
              </Pressable>
              <Pressable
                onPress={refreshMetrics}
                disabled={metricsBusy}
                testID="admin-metrics-refresh"
                hitSlop={8}
              >
                {metricsBusy ? (
                  <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                  <Ionicons name="refresh" size={20} color={colors.brand} />
                )}
              </Pressable>
            </View>
          </View>

          {metrics ? (
            <View style={styles.card}>
              {/* Top row — the 4 numbers you look at daily */}
              <View style={styles.metricsGrid}>
                <MetricBox
                  label="Trials active"
                  value={String(metrics.totals.trials_active)}
                  accent={colors.brand}
                  icon="hourglass"
                />
                <MetricBox
                  label="Trials ending in 7 days"
                  value={String(metrics.totals.trials_expiring_7d)}
                  accent={colors.warn}
                  icon="alert-circle"
                />
                <MetricBox
                  label="Active paid"
                  value={String(metrics.totals.active_paid)}
                  accent={colors.safe}
                  icon="checkmark-circle"
                />
                <MetricBox
                  label="Lifetime"
                  value={String(metrics.totals.lifetime)}
                  accent={colors.gold}
                  icon="infinite"
                />
              </View>

              <View style={styles.divider} />

              {/* Revenue */}
              <View style={styles.metricRow}>
                <Text style={styles.metricRowLabel}>MRR (est.)</Text>
                <Text style={styles.metricRowValue}>{metrics.revenue.mrr_display}</Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricRowLabel}>ARR (est.)</Text>
                <Text style={styles.metricRowValue}>{metrics.revenue.arr_display}</Text>
              </View>

              <View style={styles.divider} />

              {/* Conversion + churn */}
              <View style={styles.metricRow}>
                <Text style={styles.metricRowLabel}>Trial → paid (30d)</Text>
                <Text style={styles.metricRowValue}>
                  {metrics.conversion.trial_to_paid_30d_pct == null
                    ? "—"
                    : `${metrics.conversion.trial_to_paid_30d_pct}% (${metrics.conversion.trials_converted_30d}/${metrics.conversion.trials_started_30d})`}
                </Text>
              </View>
              <View style={styles.metricRow}>
                <Text style={styles.metricRowLabel}>Churn (30d)</Text>
                <Text style={styles.metricRowValue}>
                  {metrics.churn.churn_30d_pct == null
                    ? "—"
                    : `${metrics.churn.churn_30d_pct}%`}
                </Text>
              </View>

              <View style={styles.divider} />

              {/* Sub-state breakdown */}
              <Text style={styles.subheader}>Sub-state breakdown</Text>
              <View style={styles.stateGrid}>
                <StatePill label="Grace" v={metrics.totals.grace} c={colors.warn} />
                <StatePill label="On hold" v={metrics.totals.on_hold} c={colors.nuclear} />
                <StatePill label="Paused" v={metrics.totals.paused} c={colors.textSecondary} />
                <StatePill label="Canceled·active" v={metrics.totals.canceled_active} c={colors.textSecondary} />
                <StatePill label="Expired" v={metrics.totals.expired} c={colors.textTertiary} />
                <StatePill label="Revoked" v={metrics.totals.revoked} c={colors.nuclear} />
              </View>

              <Text style={styles.footerNote}>
                {metrics.revenue.note}
              </Text>
              <Text style={styles.footerNote}>
                As of {new Date(metrics.generated_at).toLocaleString()} · {metrics.totals.premium_users} total premium docs
              </Text>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.footerNote}>
                {metricsBusy ? "Loading metrics…" : "No metrics available yet."}
              </Text>
            </View>
          )}

          {/* ==== FORCE UPDATE (existing) ==== */}
          <Text style={styles.sectionLabel}>FORCE UPDATE</Text>
          {config.updated_by ? (
            <Text style={styles.metaLine} testID="admin-force-update-updated-line">
              Config last saved by {config.updated_by}
              {config.updated_at ? ` · ${new Date(config.updated_at).toLocaleString()}` : ""}
            </Text>
          ) : (
            <Text style={styles.metaLine}>
              No version-gate config saved yet.
            </Text>
          )}

          <PlatformBlock
            title="Android"
            icon="logo-android"
            data={config.android}
            onChange={(key, value) => updateField("android", key, value)}
          />
          <PlatformBlock
            title="iOS"
            icon="logo-apple"
            data={config.ios}
            onChange={(key, value) => updateField("ios", key, value)}
          />

          <Text style={styles.sectionLabel}>QUICK ACTIONS</Text>
          <View style={styles.quickRow}>
            <Pressable style={styles.quickBtn} onPress={quickSoftNudge}>
              <Ionicons name="notifications" size={18} color={colors.brand} />
              <Text style={styles.quickBtnText}>Soft nudge only</Text>
            </Pressable>
            <Pressable style={styles.quickBtn} onPress={quickBlockBelow}>
              <Ionicons name="warning" size={18} color={colors.nuclear} />
              <Text style={[styles.quickBtnText, { color: colors.nuclear }]}>Hard block below latest</Text>
            </Pressable>
            <Pressable style={styles.quickBtn} onPress={quickReset}>
              <Ionicons name="refresh" size={18} color={colors.textSecondary} />
              <Text style={styles.quickBtnText}>Reset gate</Text>
            </Pressable>
          </View>

          <Text style={styles.hint}>
            {"Devices pick up the new config within 30 min or on next foreground / cold-start.\n\nRule: current_version < min_version → BLOCKED. current_version < latest_version → soft nudge. Otherwise → no popup."}
          </Text>

          <Pressable
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={save}
            disabled={saving}
            testID="admin-save-broadcast"
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveBtnText}>Save & broadcast</Text>
            )}
          </Pressable>

          {/* Broadcast push notification widget — separate concern from
              the version-gate config above. Self-contained component
              handles audience preview, form validation, two-step confirm,
              and recent-broadcasts history. */}
          <BroadcastSection />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}


// ---- Small building blocks for the metrics card ------------------------
function MetricBox({
  label, value, accent, icon,
}: {
  label: string;
  value: string;
  accent: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}) {
  return (
    <View style={styles.metricBox}>
      <View style={[styles.metricBoxIcon, { backgroundColor: accent + "22" }]}>
        <Ionicons name={icon} size={16} color={accent} />
      </View>
      <Text style={styles.metricBoxValue}>{value}</Text>
      <Text style={styles.metricBoxLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function StatePill({ label, v, c }: { label: string; v: number; c: string }) {
  return (
    <View style={[styles.statePill, { borderColor: c + "55" }]}>
      <Text style={[styles.statePillNum, { color: c }]}>{v}</Text>
      <Text style={styles.statePillLabel}>{label}</Text>
    </View>
  );
}


// ---- One platform block (Android / iOS) --------------------------------
function PlatformBlock({
  title,
  icon,
  data,
  onChange,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  data: PlatformConfig;
  onChange: (key: keyof PlatformConfig, value: string | null) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Ionicons name={icon} size={20} color={colors.brand} />
        <Text style={styles.cardTitle}>{title}</Text>
      </View>

      <Text style={styles.fieldLabel}>Min version (BLOCK below)</Text>
      <TextInput
        style={styles.input}
        value={data.min_version}
        onChangeText={(t) => onChange("min_version", t)}
        placeholder="1.0.0"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <Text style={styles.fieldLabel}>Latest version (NUDGE below)</Text>
      <TextInput
        style={styles.input}
        value={data.latest_version}
        onChangeText={(t) => onChange("latest_version", t)}
        placeholder="1.0.0"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <Text style={styles.fieldLabel}>Custom message (optional)</Text>
      <TextInput
        style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
        value={data.message || ""}
        onChangeText={(t) => onChange("message", t.length ? t : null)}
        placeholder="Shown inside the update popup."
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <Text style={styles.fieldLabel}>Custom update URL (optional)</Text>
      <TextInput
        style={styles.input}
        value={data.update_url || ""}
        onChangeText={(t) => onChange("update_url", t.length ? t : null)}
        placeholder="Leave empty for default store link"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: { ...typography.h2, color: colors.textPrimary, fontSize: 18 },
  body: { padding: space.lg, paddingBottom: space.xxl },

  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: space.md,
    backgroundColor: colors.brandSoft,
    borderRadius: radii.md,
    marginBottom: space.md,
  },
  bannerText: { color: colors.textSecondary, fontSize: 13 },
  metaLine: {
    color: colors.textTertiary,
    fontSize: 12,
    marginBottom: space.md,
    fontFamily: "monospace",
  },

  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: space.md,
    marginBottom: space.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: space.md,
  },
  cardTitle: { ...typography.h2, color: colors.textPrimary, fontSize: 18 },

  fieldLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.sm,
    marginBottom: space.xs,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 15,
  },

  sectionLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.md,
    marginBottom: space.sm,
  },
  quickRow: { gap: space.sm },
  quickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },

  hint: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: space.md,
    marginBottom: space.lg,
  },

  saveBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 16,
    borderRadius: radii.pill,
    alignItems: "center",
  },
  saveBtnText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
  },

  deniedWrap: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: space.xl,
  },
  deniedTitle: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  deniedMsg: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: space.sm,
  },
  backBtn: {
    marginTop: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },

  // ---- Business metrics card ----
  metricsHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: space.md,
    marginBottom: space.sm,
  },
  freshnessLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: "500",
  },
  currencyPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  currencyPillActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  currencyPillText: { color: colors.textSecondary, fontSize: 11, fontWeight: "700" },
  currencyPillTextActive: { color: "#fff" },

  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
    marginBottom: space.md,
  },
  metricBox: {
    flexBasis: "47%",
    flexGrow: 1,
    padding: space.md,
    borderRadius: radii.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricBoxIcon: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
    marginBottom: 8,
  },
  metricBoxValue: {
    fontSize: 24,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  metricBoxLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
    lineHeight: 15,
  },

  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: space.md,
  },

  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
  },
  metricRowLabel: { color: colors.textSecondary, fontSize: 13 },
  metricRowValue: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: "monospace",
  },

  subheader: {
    ...typography.label,
    color: colors.textSecondary,
    marginBottom: space.sm,
  },
  stateGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  statePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statePillNum: {
    fontSize: 13,
    fontWeight: "800",
    fontFamily: "monospace",
  },
  statePillLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },

  footerNote: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: space.sm,
  },
});
