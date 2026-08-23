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
  Alert,
  Platform,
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
  loadCustomPresets,
  createCustomPreset,
  renameCustomPreset,
  deleteCustomPreset,
  setActiveCustomPreset,
  presetToRegionInfo,
  MAX_CUSTOM_PRESETS,
  type CustomPreset,
  type MarketRegion,
  type MarketWindow,
  type RegionInfo,
} from "@/src/lib/market-hours";
import { mixpanel } from "@/src/lib/mixpanel";

export default function MarketLockScreen() {
  const router = useRouter();
  const [region, setRegion] = useState<MarketRegion>("us");
  // Named custom presets — a trader can save multiple schedules and
  // switch between them from the horizontal chip row.
  const [presets, setPresets] = useState<CustomPreset[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [window, setWindow] = useState<MarketWindow | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activeId) || presets[0] || null,
    [presets, activeId],
  );

  // Effective info depends on whether "custom" is selected. Recomputed
  // on every render so the status card stays in sync with edits.
  const info: RegionInfo = useMemo(() => {
    if (region === "custom" && activePreset) return presetToRegionInfo(activePreset);
    return REGIONS[region];
  }, [region, activePreset]);

  const refresh = useCallback((r: MarketRegion, ap: CustomPreset | null) => {
    const inf: RegionInfo = r === "custom" && ap ? presetToRegionInfo(ap) : REGIONS[r];
    setWindow(computeMarketWindow(inf));
  }, []);

  useEffect(() => {
    (async () => {
      const [r, bundle] = await Promise.all([loadRegion(), loadCustomPresets()]);
      setRegion(r);
      setPresets(bundle.presets);
      setActiveId(bundle.activeId);
      const ap = bundle.presets.find((p) => p.id === bundle.activeId) || bundle.presets[0] || null;
      refresh(r, ap);
      mixpanel.track("market_lock_screen_view", { region: r, preset_count: bundle.presets.length });
    })();
  }, [refresh]);

  // Tick the countdown every second so the "closes in Xh Ym" label
  // stays live without needing pull-to-refresh.
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => refresh(region, activePreset), 1000);
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [region, activePreset, refresh]);

  const pickRegion = useCallback(async (r: MarketRegion) => {
    setRegion(r);
    await saveRegion(r);
    refresh(r, activePreset);
    mixpanel.track("market_lock_region_changed", { region: r });
  }, [refresh, activePreset]);

  // Update the currently-active preset (hours / weekend flag / name).
  // The persistence layer clamps and syncs to the legacy v1 store.
  const updateActivePreset = useCallback(async (patch: Partial<CustomPreset>) => {
    if (!activePreset) return;
    const next: CustomPreset = { ...activePreset, ...patch };
    setPresets((cur) => cur.map((p) => (p.id === activePreset.id ? next : p)));
    if (typeof patch.name === "string") {
      await renameCustomPreset(activePreset.id, patch.name);
    } else {
      // saveCustomHours updates the active preset's fields in the bundle
      // AND the legacy single-slot doc.
      const { saveCustomHours } = await import("@/src/lib/market-hours");
      await saveCustomHours({
        openHour: next.openHour,
        openMinute: next.openMinute,
        closeHour: next.closeHour,
        closeMinute: next.closeMinute,
        includeWeekends: next.includeWeekends,
        label: next.name,
      });
    }
    if (region === "custom") refresh("custom", next);
  }, [activePreset, region, refresh]);

  const switchPreset = useCallback(async (id: string) => {
    await setActiveCustomPreset(id);
    setActiveId(id);
    const p = presets.find((x) => x.id === id) || null;
    if (region === "custom") refresh("custom", p);
    mixpanel.track("market_lock_preset_switched", { preset_name: p?.name });
  }, [presets, region, refresh]);

  const addPreset = useCallback(async () => {
    if (presets.length >= MAX_CUSTOM_PRESETS) {
      Alert.alert("Limit reached", `You can save up to ${MAX_CUSTOM_PRESETS} custom schedules. Delete one to add a new one.`);
      return;
    }
    // Seed a new preset from the currently-active one so users can
    // fine-tune a copy without rebuilding from scratch.
    const seed = activePreset || {
      openHour: 9, openMinute: 0, closeHour: 17, closeMinute: 0, includeWeekends: false,
    };
    const created = await createCustomPreset({
      name: `Preset ${presets.length + 1}`,
      openHour: seed.openHour,
      openMinute: seed.openMinute,
      closeHour: seed.closeHour,
      closeMinute: seed.closeMinute,
      includeWeekends: seed.includeWeekends,
    });
    if (!created) return;
    const next = await loadCustomPresets();
    setPresets(next.presets);
    setActiveId(next.activeId);
    // Auto-select the new preset AND enter "custom" region so the user
    // lands right on the editor for their new schedule.
    if (region !== "custom") {
      setRegion("custom");
      await saveRegion("custom");
    }
    refresh("custom", created);
    mixpanel.track("market_lock_preset_created", { preset_name: created.name });
  }, [presets, activePreset, region, refresh]);

  const removeActivePreset = useCallback(async () => {
    if (!activePreset) return;
    if (presets.length <= 1) {
      Alert.alert("Can't delete", "You need at least one custom schedule. Rename this one or create a new one first.");
      return;
    }
    const confirmAndDelete = async () => {
      const next = await deleteCustomPreset(activePreset.id);
      setPresets(next.presets);
      setActiveId(next.activeId);
      const ap = next.presets.find((p) => p.id === next.activeId) || null;
      refresh(region, ap);
      mixpanel.track("market_lock_preset_deleted", { preset_name: activePreset.name });
    };
    // Alert.alert is a no-op on React Native Web, so on web we fall back
    // to window.confirm so the flow remains testable & usable in-browser.
    if (Platform.OS === "web") {
      const ok = typeof window !== "undefined" && window.confirm
        ? window.confirm(`Delete "${activePreset.name}"? This can't be undone.`)
        : true;
      if (ok) await confirmAndDelete();
      return;
    }
    Alert.alert(
      "Delete schedule?",
      `Delete "${activePreset.name}"? This can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => { void confirmAndDelete(); } },
      ],
    );
  }, [activePreset, presets.length, region, refresh]);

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
        {region === "custom" && activePreset && (
          <View style={styles.customCard} testID="market-custom-editor">
            {/* Saved presets — horizontal chip row + inline "+ NEW".
                Trader saves e.g. "Tokyo open" once, then one-tap switches. */}
            <Text style={styles.customTitle}>SAVED SCHEDULES</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.presetRow}
              contentContainerStyle={styles.presetRowContent}
            >
              {presets.map((p) => {
                const isActive = p.id === activePreset.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => switchPreset(p.id)}
                    style={({ pressed }) => [
                      styles.presetChip,
                      isActive && styles.presetChipActive,
                      pressed && { opacity: 0.85 },
                    ]}
                    testID={`custom-preset-${p.name.replace(/\s+/g, "-").toLowerCase()}`}
                  >
                    <Ionicons
                      name={isActive ? "checkmark-circle" : "time-outline"}
                      size={14}
                      color={isActive ? "#FFFFFF" : colors.textSecondary}
                    />
                    <Text
                      style={[styles.presetChipText, isActive && styles.presetChipTextActive]}
                      numberOfLines={1}
                    >
                      {p.name}
                    </Text>
                  </Pressable>
                );
              })}
              {presets.length < MAX_CUSTOM_PRESETS && (
                <Pressable
                  onPress={addPreset}
                  style={({ pressed }) => [
                    styles.presetChip,
                    styles.presetChipAdd,
                    pressed && { opacity: 0.85 },
                  ]}
                  testID="custom-preset-add"
                >
                  <Ionicons name="add" size={16} color={colors.brand} />
                  <Text style={styles.presetChipAddText}>NEW</Text>
                </Pressable>
              )}
            </ScrollView>

            {/* Preset name + delete — the name is a live TextInput so
                renaming feels immediate; onBlur saves. */}
            <View style={styles.nameRow}>
              <Ionicons name="pricetag-outline" size={14} color={colors.textSecondary} />
              <TextInput
                value={activePreset.name}
                onChangeText={(t) => {
                  // Optimistic in-place rename — persisted on blur.
                  setPresets((cur) => cur.map((p) => (
                    p.id === activePreset.id ? { ...p, name: t.slice(0, 40) } : p
                  )));
                }}
                onBlur={() => updateActivePreset({ name: activePreset.name })}
                onSubmitEditing={() => updateActivePreset({ name: activePreset.name })}
                placeholder="Schedule name"
                placeholderTextColor={colors.textTertiary}
                maxLength={40}
                style={styles.nameInput}
                returnKeyType="done"
                testID="custom-preset-name-input"
              />
              {presets.length > 1 && (
                <Pressable
                  onPress={removeActivePreset}
                  style={styles.deleteBtn}
                  hitSlop={8}
                  testID="custom-preset-delete"
                >
                  <Ionicons name="trash-outline" size={16} color={colors.nuclear} />
                </Pressable>
              )}
            </View>

            <Text style={styles.customHelp}>
              Enter times in 24-hour format (e.g. 09:30 → 16:00). Times are in your phone&apos;s local clock.
            </Text>
            <View style={styles.timeRow}>
              <TimeField
                label="OPEN"
                hour={activePreset.openHour}
                minute={activePreset.openMinute}
                onChange={(h, m) => updateActivePreset({ openHour: h, openMinute: m })}
                testID="custom-open"
              />
              <Text style={styles.timeSep}>→</Text>
              <TimeField
                label="CLOSE"
                hour={activePreset.closeHour}
                minute={activePreset.closeMinute}
                onChange={(h, m) => updateActivePreset({ closeHour: h, closeMinute: m })}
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
                value={!!activePreset.includeWeekends}
                onValueChange={(v) => updateActivePreset({ includeWeekends: v })}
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
  presetRow: {
    marginTop: 4,
    marginBottom: space.sm,
  },
  presetRowContent: {
    gap: 8,
    paddingRight: 8,
  },
  presetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 180,
  },
  presetChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  presetChipText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  presetChipTextActive: { color: "#FFFFFF", fontWeight: "700" },
  presetChipAdd: {
    backgroundColor: colors.brandDim,
    borderColor: colors.borderActive,
    borderStyle: "dashed",
  },
  presetChipAddText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    marginBottom: space.sm,
  },
  nameInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
    paddingVertical: 10,
  },
  deleteBtn: {
    padding: 6,
    marginRight: -4,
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
