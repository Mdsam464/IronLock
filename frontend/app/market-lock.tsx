// Market-Hours Lock — one-tap "seal my trading apps until close" for
// day traders / crypto swingers. Auto-detects the user's market region
// (US / India / UK / EU) from device timezone, then shows a live
// status card ("OPEN · closes in 3h 24m" / "CLOSED · opens Monday").
//
// Pressing SEAL FOR MARKET HOURS routes into the standard lock-setup
// screen with the trading category pre-selected and the duration
// pre-computed. Free-tier users hit the ad flow (JIT) if the requested
// window exceeds their soft-lock allowance.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radii, space, typography } from "@/src/lib/theme";
import {
  REGIONS,
  loadRegion,
  saveRegion,
  computeMarketWindow,
  formatHms,
  humanTime,
  humanDay,
  loadCustomHours,
  saveCustomHours,
  makeCustomRegion,
  type CustomHours,
  type MarketRegion,
  type MarketWindow,
  type RegionInfo,
} from "@/src/lib/market-hours";
import { mixpanel } from "@/src/lib/mixpanel";

export default function MarketLockScreen() {
  const router = useRouter();
  const [region, setRegion] = useState<MarketRegion>("us");
  const [customHours, setCustomHours] = useState<CustomHours | null>(null);
  const [window, setWindow] = useState<MarketWindow | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Effective info depends on whether "custom" is selected. Recomputed
  // on every render so the status card stays in sync with edits.
  const info: RegionInfo = useMemo(() => {
    if (region === "custom" && customHours) return makeCustomRegion(customHours);
    return REGIONS[region];
  }, [region, customHours]);

  const refresh = useCallback((r: MarketRegion, ch: CustomHours | null) => {
    const inf: RegionInfo = r === "custom" && ch ? makeCustomRegion(ch) : REGIONS[r];
    setWindow(computeMarketWindow(inf));
  }, []);

  useEffect(() => {
    (async () => {
      const [r, ch] = await Promise.all([loadRegion(), loadCustomHours()]);
      setRegion(r);
      setCustomHours(ch);
      refresh(r, ch);
      mixpanel.track("market_lock_screen_view", { region: r });
    })();
  }, [refresh]);

  // Tick the countdown every second so the "closes in Xh Ym" label
  // stays live without needing pull-to-refresh.
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => refresh(region, customHours), 1000);
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [region, customHours, refresh]);

  const pickRegion = useCallback(async (r: MarketRegion) => {
    setRegion(r);
    await saveRegion(r);
    refresh(r, customHours);
    mixpanel.track("market_lock_region_changed", { region: r });
  }, [refresh, customHours]);

  const updateCustom = useCallback(async (patch: Partial<CustomHours>) => {
    const next: CustomHours = { ...(customHours || {
      openHour: 9, openMinute: 0, closeHour: 17, closeMinute: 0, includeWeekends: false,
    }), ...patch };
    setCustomHours(next);
    await saveCustomHours(next);
    if (region === "custom") refresh("custom", next);
  }, [customHours, region, refresh]);

  const seal = useCallback(() => {
    if (!window) return;
    // Cap the lock at the recommended window. For OPEN status → until
    // today's close. For anything else → until nextClose (covers pre-open
    // + full session — a solid "no touch till close tomorrow" commitment).
    const seconds = Math.max(60, window.recommendedLockSeconds);
    mixpanel.track("market_lock_seal_tapped", {
      region,
      status: window.status,
      seconds,
      custom: region === "custom",
    });
    router.push({
      pathname: "/lock-setup" as any,
      params: {
        seconds: String(seconds),
        preset: "market_hours",
      },
    });
  }, [region, router, window]);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          testID="market-lock-back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Market Hours Lock</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.intro}>
          Beat FOMO and revenge-trading. One tap seals your trading apps for the entire session — no back-doors.
        </Text>

        {/* ==== REGION PICKER ==== */}
        <Text style={styles.sectionLabel}>MARKET</Text>
        <View style={styles.regionRow}>
          {(Object.values(REGIONS)).map((r) => {
            const active = r.id === region;
            return (
              <Pressable
                key={r.id}
                onPress={() => pickRegion(r.id)}
                style={({ pressed }) => [
                  styles.regionChip,
                  active && styles.regionChipActive,
                  pressed && { opacity: 0.85 },
                ]}
                testID={`market-region-${r.id}`}
              >
                <Text style={styles.regionFlag}>{r.flag}</Text>
                <Text style={[styles.regionText, active && styles.regionTextActive]}>
                  {r.id === "custom" ? "CUSTOM" : r.id.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {info.label} · {String(info.openHour).padStart(2, "0")}:{String(info.openMinute).padStart(2, "0")}
          {" – "}
          {String(info.closeHour).padStart(2, "0")}:{String(info.closeMinute).padStart(2, "0")}
          {info.includeWeekends ? " · 7 days" : ""}
        </Text>

        {/* ==== CUSTOM HOURS EDITOR ==== */}
        {region === "custom" && customHours && (
          <View style={styles.customCard} testID="market-custom-editor">
            <Text style={styles.customTitle}>YOUR SCHEDULE</Text>
            <Text style={styles.customHelp}>
              Enter times in 24-hour format (e.g. 09:30 → 16:00). Times are in your phone&apos;s local clock.
            </Text>
            <View style={styles.timeRow}>
              <TimeField
                label="OPEN"
                hour={customHours.openHour}
                minute={customHours.openMinute}
                onChange={(h, m) => updateCustom({ openHour: h, openMinute: m })}
                testID="custom-open"
              />
              <Text style={styles.timeSep}>→</Text>
              <TimeField
                label="CLOSE"
                hour={customHours.closeHour}
                minute={customHours.closeMinute}
                onChange={(h, m) => updateCustom({ closeHour: h, closeMinute: m })}
                testID="custom-close"
              />
            </View>
            <View style={styles.weekendRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.weekendLabel}>Include weekends</Text>
                <Text style={styles.weekendHint}>
                  Turn on for 24/7 markets like crypto or forex.
                </Text>
              </View>
              <Switch
                value={!!customHours.includeWeekends}
                onValueChange={(v) => updateCustom({ includeWeekends: v })}
                trackColor={{ false: colors.border, true: colors.brand }}
                thumbColor="#FFFFFF"
                testID="custom-weekends-switch"
              />
            </View>
          </View>
        )}

        {/* ==== STATUS CARD ==== */}
        <View style={styles.statusCard} testID="market-status-card">
          {window && (
            <>
              <View style={styles.statusDotRow}>
                <View
                  style={[
                    styles.statusDot,
                    window.status === "open" ? styles.dotOpen : styles.dotClosed,
                  ]}
                />
                <Text style={styles.statusText}>
                  {window.status === "open" && "MARKET OPEN"}
                  {window.status === "pre_open" && "PRE-OPEN"}
                  {window.status === "post_close" && "MARKET CLOSED"}
                  {window.status === "weekend" && "WEEKEND · CLOSED"}
                </Text>
              </View>
              {window.status === "open" && (
                <>
                  <Text style={styles.statusHuge} testID="market-countdown">
                    {formatHms(window.secondsUntilNextClose)}
                  </Text>
                  <Text style={styles.statusSubHuge}>until close at {humanTime(window.todayClose)}</Text>
                </>
              )}
              {window.status !== "open" && (
                <>
                  <Text style={styles.statusHuge}>
                    Opens {humanDay(window.nextOpen)}
                  </Text>
                  <Text style={styles.statusSubHuge}>
                    at {humanTime(window.nextOpen)} · closes {humanTime(window.nextClose)}
                  </Text>
                </>
              )}
            </>
          )}
        </View>

        {/* ==== PRIMARY CTA ==== */}
        <View style={styles.durationRow}>
          <Ionicons name="lock-closed-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.durationText}>
            Lock duration: <Text style={{ fontWeight: "700", color: colors.textPrimary }}>
              {window ? formatHms(window.recommendedLockSeconds) : "—"}
            </Text>
          </Text>
        </View>

        <Pressable
          onPress={seal}
          disabled={!window}
          style={({ pressed }) => [styles.sealBtn, pressed && { opacity: 0.85 }, !window && { opacity: 0.4 }]}
          testID="market-lock-seal"
        >
          <Ionicons name="shield-checkmark" size={20} color="#FFFFFF" />
          <Text style={styles.sealBtnText}>
            {window?.status === "open" ? "SEAL UNTIL CLOSE" : "SEAL UNTIL NEXT CLOSE"}
          </Text>
        </Pressable>

        {/* ==== WHAT GETS BLOCKED ==== */}
        <Text style={[styles.sectionLabel, { marginTop: space.lg }]}>WHAT&apos;S BLOCKED</Text>
        <View style={styles.blockedCard}>
          <BlockedRow icon="trending-up-outline" title="Trading Apps" desc="Robinhood, Coinbase, Zerodha, TradingView & 70+ more" />
          <View style={styles.blockedDivider} />
          <BlockedRow icon="globe-outline" title="Browser bypass" desc="Every browser + app store — no sneaky web-logins" />
          <View style={styles.blockedDivider} />
          <BlockedRow icon="options-outline" title="Add more on the next screen" desc="You can layer on social media, gambling, or your custom apps" />
        </View>

        <Text style={styles.footNote}>
          IronLock cannot be uninstalled or bypassed mid-lock. If you tap SEAL, you&apos;re committing until close. That&apos;s the whole point.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function BlockedRow({ icon, title, desc }: {
  icon: keyof typeof Ionicons.glyphMap; title: string; desc: string;
}) {
  return (
    <View style={styles.blockedRow}>
      <Ionicons name={icon} size={20} color={colors.brand} />
      <View style={{ flex: 1 }}>
        <Text style={styles.blockedTitle}>{title}</Text>
        <Text style={styles.blockedDesc}>{desc}</Text>
      </View>
    </View>
  );
}

// Simple 24h time picker built from two numeric TextInputs. We
// intentionally avoid @react-native-community/datetimepicker so this
// screen works identically on Android, iOS, and the web preview
// without a native dependency. Values are clamped on blur.
function TimeField({ label, hour, minute, onChange, testID }: {
  label: string;
  hour: number;
  minute: number;
  onChange: (h: number, m: number) => void;
  testID?: string;
}) {
  const [hStr, setHStr] = useState(String(hour).padStart(2, "0"));
  const [mStr, setMStr] = useState(String(minute).padStart(2, "0"));

  // Keep local strings in sync when parent hours change externally
  // (e.g. after loadCustomHours resolves).
  useEffect(() => { setHStr(String(hour).padStart(2, "0")); }, [hour]);
  useEffect(() => { setMStr(String(minute).padStart(2, "0")); }, [minute]);

  const commit = useCallback(() => {
    const h = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
    setHStr(String(h).padStart(2, "0"));
    setMStr(String(m).padStart(2, "0"));
    onChange(h, m);
  }, [hStr, mStr, onChange]);

  return (
    <View style={styles.timeField} testID={testID}>
      <Text style={styles.timeLabel}>{label}</Text>
      <View style={styles.timeInputRow}>
        <TextInput
          style={styles.timeInput}
          value={hStr}
          onChangeText={(t) => setHStr(t.replace(/[^0-9]/g, "").slice(0, 2))}
          onBlur={commit}
          onSubmitEditing={commit}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus
          returnKeyType="done"
          placeholder="00"
          placeholderTextColor={colors.textTertiary}
          testID={`${testID}-hour`}
        />
        <Text style={styles.timeColon}>:</Text>
        <TextInput
          style={styles.timeInput}
          value={mStr}
          onChangeText={(t) => setMStr(t.replace(/[^0-9]/g, "").slice(0, 2))}
          onBlur={commit}
          onSubmitEditing={commit}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus
          returnKeyType="done"
          placeholder="00"
          placeholderTextColor={colors.textTertiary}
          testID={`${testID}-minute`}
        />
      </View>
    </View>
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
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.textPrimary, letterSpacing: -0.2 },
  body: {
    paddingHorizontal: space.lg,
    paddingBottom: space.xxl,
    paddingTop: space.md,
  },
  intro: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: space.lg,
    lineHeight: 22,
  },
  sectionLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginBottom: space.sm,
  },
  regionRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    marginBottom: space.xs,
  },
  regionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 40,
  },
  regionChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  regionFlag: { fontSize: 16 },
  regionText: { fontSize: 12, fontWeight: "700", color: colors.textSecondary, letterSpacing: 0.5 },
  regionTextActive: { color: "#FFFFFF" },
  hint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 6,
    marginBottom: space.lg,
  },
  customCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    marginTop: -space.sm,
    marginBottom: space.md,
  },
  customTitle: {
    ...typography.label,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  customHelp: {
    ...typography.caption,
    color: colors.textTertiary,
    lineHeight: 16,
    marginBottom: space.sm,
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    marginBottom: space.sm,
  },
  timeField: { flex: 1 },
  timeLabel: {
    ...typography.label,
    color: colors.textTertiary,
    fontSize: 10,
    marginBottom: 4,
  },
  timeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
    justifyContent: "center",
  },
  timeInput: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 1,
    minWidth: 34,
    paddingVertical: 4,
    textAlign: "center",
  },
  timeColon: {
    color: colors.textSecondary,
    fontSize: 22,
    fontWeight: "700",
    marginHorizontal: 4,
  },
  timeSep: {
    color: colors.textSecondary,
    fontSize: 18,
    marginTop: 18,
  },
  weekendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: 4,
  },
  weekendLabel: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  weekendHint: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  statusCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    alignItems: "center",
    marginBottom: space.md,
  },
  statusDotRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: space.sm },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  dotOpen: { backgroundColor: "#22C55E" },
  dotClosed: { backgroundColor: "#94A3B8" },
  statusText: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4, color: colors.textPrimary },
  statusHuge: {
    fontSize: 32,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: -0.5,
    marginTop: 4,
    textAlign: "center",
  },
  statusSubHuge: { fontSize: 13, color: colors.textSecondary, marginTop: 4, textAlign: "center" },
  durationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: space.sm,
    justifyContent: "center",
  },
  durationText: { fontSize: 13, color: colors.textSecondary },
  sealBtn: {
    backgroundColor: colors.brand,
    borderRadius: radii.md,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 56,
  },
  sealBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", letterSpacing: 1.2 },
  blockedCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
  },
  blockedRow: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: 4 },
  blockedTitle: { fontSize: 14, fontWeight: "700", color: colors.textPrimary },
  blockedDesc: { ...typography.caption, color: colors.textSecondary, marginTop: 2, lineHeight: 16 },
  blockedDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6 },
  footNote: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: space.lg,
    lineHeight: 18,
  },
});
