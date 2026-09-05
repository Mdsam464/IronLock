// AdMob diagnostics — admin-only screen for QA to verify the ad pipeline
// on internal-testing builds. Shows live consent state, current ad-unit,
// registered test-device IDs, force-test-ads toggle, and a live ring
// buffer of recent ad events (load / error / earned / closed).
//
// Also lets QA fire a real "Show Test Rewarded Ad" tap to verify the
// full flow end-to-end without needing to earn a reward via the paywall.
import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Alert,
  Switch,
  Platform,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Application from "expo-application";
import Constants from "expo-constants";

import { colors, radii, space, typography } from "@/src/lib/theme";
import {
  addTestDeviceId,
  removeTestDeviceId,
  isForceTestAdsEnabled,
  setForceTestAdsEnabled,
  clearRecentEvents,
  getAdsSnapshot,
  type AdsSnapshot,
} from "@/src/ads/diagnostics";
import { initializeAds, resetAdsBootstrap } from "@/src/ads/bootstrap";
import { showPrivacyOptionsForm } from "@/src/ads/consent";
import { useRewardedAd } from "@/src/ads/useRewardedAd";
import { getOrCreateDeviceId } from "@/src/lib/device";

// Well-known consent status enum values from google-mobile-ads.
const CONSENT_STATUS_LABEL: Record<number, string> = {
  0: "UNKNOWN",
  1: "NOT_REQUIRED",
  2: "REQUIRED",
  3: "OBTAINED",
};
const PRIVACY_REQ_LABEL: Record<number, string> = {
  0: "UNKNOWN",
  1: "NOT_REQUIRED",
  2: "REQUIRED",
};

function formatTs(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString(undefined, { hour12: false }) + "." +
    String(d.getMilliseconds()).padStart(3, "0");
}

export default function AdDiagnosticsScreen() {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<AdsSnapshot | null>(null);
  const [newDeviceId, setNewDeviceId] = useState("");
  const [forceTest, setForceTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showingAd, setShowingAd] = useState(false);
  const rewarded = useRewardedAd();

  const refresh = useCallback(async () => {
    try {
      const [snap, force] = await Promise.all([
        getAdsSnapshot(),
        isForceTestAdsEnabled(),
      ]);
      setSnapshot(snap);
      setForceTest(force);
    } catch { /* noop */ }
  }, []);

  useEffect(() => {
    void refresh();
    const iv = setInterval(refresh, 3000); // live event log
    return () => clearInterval(iv);
  }, [refresh]);

  const onAdd = useCallback(async () => {
    const trimmed = newDeviceId.trim().toUpperCase();
    if (!trimmed) return;
    // AdMob device IDs are 32-hex chars on Android and IDFA-shaped on iOS.
    if (trimmed.length < 8 || trimmed.length > 64) {
      Alert.alert("Invalid ID", "Test device IDs are usually 32 hex characters (Android) or an IDFA UUID.");
      return;
    }
    await addTestDeviceId(trimmed);
    setNewDeviceId("");
    resetAdsBootstrap();  // re-init so the new ID applies
    Alert.alert(
      "Added",
      "Reopen the app or tap 'Re-init SDK' below to apply. New test-device IDs are picked up on the next Ads init.",
    );
    void refresh();
  }, [newDeviceId, refresh]);

  const onRemove = useCallback(async (id: string) => {
    await removeTestDeviceId(id);
    resetAdsBootstrap();
    void refresh();
  }, [refresh]);

  const onToggleForce = useCallback(async (v: boolean) => {
    await setForceTestAdsEnabled(v);
    setForceTest(v);
    // Ad-unit choice is picked at show() time, but a re-init makes the
    // state transition consistent (esp. if a preload was already in flight).
    resetAdsBootstrap();
  }, []);

  const onReinit = useCallback(async () => {
    setBusy(true);
    try {
      resetAdsBootstrap();
      const ok = await initializeAds();
      Alert.alert(ok ? "SDK ready" : "Init failed",
        ok
          ? "Ads SDK re-initialized. Test-device IDs applied."
          : "Consent not granted or SDK unavailable. Check the event log below for details.");
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const onShowTestAd = useCallback(async () => {
    setShowingAd(true);
    try {
      const deviceId = await getOrCreateDeviceId();
      const earned = await rewarded.show({ nonce: "diag-" + Date.now(), deviceId });
      Alert.alert(
        earned ? "Reward earned ✅" : "Ad closed (no reward)",
        earned
          ? "The full show → earn flow works. Check the event log for timing."
          : "The ad either failed to load, showed but was dismissed early, or errored. See the event log for details.",
      );
      await refresh();
    } catch (e: any) {
      Alert.alert("Show failed", e?.message || String(e));
    } finally {
      setShowingAd(false);
    }
  }, [rewarded, refresh]);

  const onShowConsentForm = useCallback(async () => {
    try {
      await showPrivacyOptionsForm();
      resetAdsBootstrap();
      await initializeAds();
      Alert.alert("Consent updated", "Re-gathered UMP consent. Ads init reset.");
      await refresh();
    } catch (e: any) {
      Alert.alert("Failed", e?.message || String(e));
    }
  }, [refresh]);

  const onCopyPackage = useCallback(async () => {
    const pkg = Application.applicationId || "";
    try { await Clipboard.setStringAsync(pkg); Alert.alert("Copied", pkg); }
    catch { /* noop */ }
  }, []);

  const onClearEvents = useCallback(() => {
    clearRecentEvents();
    void refresh();
  }, [refresh]);

  const consent = snapshot?.consent;
  const consentLabel = consent?.status != null ? (CONSENT_STATUS_LABEL[consent.status] || String(consent.status)) : "—";
  const privacyLabel = consent?.privacyOptionsRequirementStatus != null
    ? (PRIVACY_REQ_LABEL[consent.privacyOptionsRequirementStatus] || String(consent.privacyOptionsRequirementStatus))
    : "—";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          testID="ads-diag-back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>AdMob Diagnostics</Text>
        <Pressable onPress={refresh} hitSlop={12} style={styles.refreshBtn}>
          <Ionicons name="refresh" size={20} color={colors.brand} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.intro}>
          Live view of the AdMob pipeline. Add your device&apos;s AdMob test ID below to see real ads on internal-testing builds without violating Google&apos;s policy.
        </Text>

        {/* ==== SDK / CONSENT STATE ==== */}
        <SectionHeader label="SDK STATE" />
        <View style={styles.card}>
          <Row label="Platform" value={snapshot?.platform ?? "—"} />
          <Row label="Dev build" value={snapshot?.isDev ? "yes" : "no"} />
          <Row label="SDK version" value={snapshot?.sdkVersion ?? "unknown"} />
          <Row label="App version" value={Constants.expoConfig?.version ?? "—"} />
          <Row label="Package" value={Application.applicationId ?? "—"} onPress={onCopyPackage} />
        </View>

        <SectionHeader label="UMP CONSENT" />
        <View style={styles.card}>
          <Row label="canRequestAds" value={consent?.canRequestAds == null ? "—" : (consent.canRequestAds ? "true" : "false")} />
          <Row label="status" value={consentLabel} />
          <Row label="privacyOptionsRequirement" value={privacyLabel} />
          <Pressable
            style={[styles.action, { marginTop: space.sm }]}
            onPress={onShowConsentForm}
          >
            <Ionicons name="options-outline" size={16} color={colors.brand} />
            <Text style={styles.actionText}>Show privacy options form</Text>
          </Pressable>
        </View>

        {/* ==== TEST DEVICE IDs ==== */}
        <SectionHeader label="TEST DEVICE IDS" />
        <Text style={styles.hint}>
          Watch logcat for a line like: {"\n"}
          <Text style={styles.mono}>{"Use RequestConfiguration.Builder().setTestDeviceIds(...\"33BE2250B43518CCDA7DE426D04EE231\"...)"}</Text>
          {"\n\n"}
          Paste that hex string here. On iOS use the IDFA UUID printed by AdMob at cold-start.
        </Text>
        <View style={styles.card}>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <TextInput
              value={newDeviceId}
              onChangeText={setNewDeviceId}
              placeholder="e.g. 33BE2250B43518CCDA7DE426D04EE231"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="characters"
              autoCorrect={false}
              style={styles.input}
              testID="ads-diag-newid"
            />
            <Pressable
              onPress={onAdd}
              style={({ pressed }) => [styles.addBtn, pressed && { opacity: 0.7 }]}
              testID="ads-diag-add"
            >
              <Ionicons name="add" size={22} color="#FFFFFF" />
            </Pressable>
          </View>

          {snapshot?.testDeviceIds.length === 0 && (
            <Text style={[styles.emptyRow, { marginTop: space.md }]}>
              No test devices registered — emulators/simulators still receive test ads by default.
            </Text>
          )}

          {snapshot?.testDeviceIds.map((id) => (
            <View key={id} style={styles.idRow}>
              <Text style={styles.monoSmall} numberOfLines={1}>{id}</Text>
              <Pressable onPress={() => onRemove(id)} hitSlop={8}>
                <Ionicons name="trash-outline" size={18} color={colors.nuclear} />
              </Pressable>
            </View>
          ))}
        </View>

        {/* ==== FORCE TEST ADS ==== */}
        <SectionHeader label="FORCE TEST ADS" />
        <View style={styles.card}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Use Google&apos;s test ad unit</Text>
              <Text style={styles.rowSub}>
                Overrides the production ad unit even in signed / internal-testing builds. Handy while your ad unit is still under Google review.
              </Text>
            </View>
            <Switch
              value={forceTest}
              onValueChange={onToggleForce}
              trackColor={{ false: colors.border, true: colors.brand }}
              thumbColor={"#FFFFFF"}
              testID="ads-diag-force-test"
            />
          </View>
        </View>

        {/* ==== ACTIONS ==== */}
        <SectionHeader label="ACTIONS" />
        <View style={{ gap: space.sm }}>
          <Pressable
            onPress={onReinit}
            disabled={busy}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }, busy && { opacity: 0.5 }]}
            testID="ads-diag-reinit"
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : (
              <>
                <Ionicons name="reload" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Re-init Ads SDK</Text>
              </>
            )}
          </Pressable>
          <Pressable
            onPress={onShowTestAd}
            disabled={showingAd || Platform.OS === "web"}
            style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.7 }, (showingAd || Platform.OS === "web") && { opacity: 0.4 }]}
            testID="ads-diag-showtest"
          >
            <Ionicons name="play-circle-outline" size={18} color={colors.brand} />
            <Text style={styles.secondaryBtnText}>
              {showingAd ? "Loading ad…" : "Show test rewarded ad"}
            </Text>
          </Pressable>
          {Platform.OS === "web" && (
            <Text style={styles.footNote}>Test ads only render inside a real Android/iOS build.</Text>
          )}
        </View>

        {/* ==== EVENT LOG ==== */}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: space.lg }}>
          <SectionHeader label={`EVENT LOG (${snapshot?.events.length ?? 0})`} inline />
          <Pressable onPress={onClearEvents} hitSlop={8} testID="ads-diag-clear">
            <Text style={styles.linkText}>Clear</Text>
          </Pressable>
        </View>
        <View style={styles.card}>
          {snapshot?.events.length === 0 && (
            <Text style={styles.emptyRow}>No events recorded this session.</Text>
          )}
          {snapshot?.events.map((e, i) => (
            <View key={`${e.ts}-${i}`} style={styles.eventRow}>
              <Text style={styles.eventTs}>{formatTs(e.ts)}</Text>
              <Text style={styles.eventKind}>{e.kind}</Text>
              {e.detail ? (
                <Text style={styles.eventDetail} numberOfLines={2}>{e.detail}</Text>
              ) : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionHeader({ label, inline }: { label: string; inline?: boolean }) {
  return (
    <Text
      style={[styles.sectionLabel, inline ? { marginTop: 0 } : null]}
    >
      {label}
    </Text>
  );
}

function Row({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.kvRow} disabled={!onPress}>
      <Text style={styles.kvKey}>{label}</Text>
      <Text style={styles.kvValue} numberOfLines={1}>{value}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: space.md, paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  backBtn: { width: 36, height: 36, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.textPrimary, letterSpacing: -0.2 },
  refreshBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
  intro: { ...typography.body, color: colors.textSecondary, marginTop: space.md, marginBottom: space.md },
  sectionLabel: { ...typography.label, color: colors.textSecondary, marginTop: space.lg, marginBottom: space.sm },
  hint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 4,
    marginBottom: space.sm,
    lineHeight: 18,
  },
  mono: { fontFamily: typography.mono as unknown as string, fontSize: 11, color: colors.textSecondary },
  monoSmall: { fontFamily: typography.mono as unknown as string, fontSize: 12, color: colors.textPrimary, flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: 6,
  },
  kvRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 },
  kvKey: { fontSize: 13, color: colors.textSecondary },
  kvValue: {
    fontSize: 13,
    color: colors.textPrimary,
    fontFamily: typography.mono as unknown as string,
    maxWidth: "60%",
  },
  input: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.sm,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: typography.mono as unknown as string,
    color: colors.textPrimary,
    minHeight: 44,
  },
  addBtn: {
    width: 44, height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  idRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  switchTitle: { fontSize: 14, fontWeight: "600", color: colors.textPrimary, marginBottom: 2 },
  rowSub: { ...typography.caption, color: colors.textTertiary, lineHeight: 16 },
  action: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingVertical: 8,
  },
  actionText: { color: colors.brand, fontSize: 14, fontWeight: "600" },
  primaryBtn: {
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 48,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: "#FFFFFF",
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.brand,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 48,
  },
  secondaryBtnText: { color: colors.brand, fontSize: 15, fontWeight: "700" },
  linkText: { color: colors.brand, fontSize: 13, fontWeight: "600" },
  emptyRow: { ...typography.caption, color: colors.textTertiary, textAlign: "center", paddingVertical: 8 },
  eventRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  eventTs: { fontFamily: typography.mono as unknown as string, fontSize: 11, color: colors.textTertiary, minWidth: 78 },
  eventKind: { fontSize: 12, fontWeight: "700", color: colors.textPrimary },
  eventDetail: {
    flex: 1,
    fontFamily: typography.mono as unknown as string,
    fontSize: 11,
    color: colors.textSecondary,
  },
  footNote: { ...typography.caption, color: colors.textTertiary, textAlign: "center", marginTop: 4 },
});
