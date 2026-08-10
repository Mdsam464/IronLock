import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatDuration } from "@/src/lib/time";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";

const DURATIONS = [
  { label: "1 Hour", seconds: 3600 },
  { label: "4 Hours", seconds: 14400 },
  { label: "8 Hours", seconds: 28800 },
  { label: "1 Day", seconds: 86400 },
  { label: "3 Days", seconds: 86400 * 3 },
  { label: "7 Days", seconds: 86400 * 7 },
  { label: "30 Days", seconds: 86400 * 30 },
];

const CATEGORIES = [
  { id: "social_media", label: "Social Media", desc: "Instagram, TikTok, Facebook, X, Reddit, YouTube" },
  { id: "adult", label: "Adult Content", desc: "DNS-level sinkhole, every browser" },
  { id: "gambling", label: "Gambling", desc: "All major gambling and betting domains" },
];

export default function LockSetup() {
  const router = useRouter();
  const params = useLocalSearchParams<{ seconds?: string }>();
  const initial = params.seconds ? parseInt(params.seconds, 10) : 3600;
  const [seconds, setSeconds] = useState(initial);
  const [categories, setCategories] = useState<string[]>(["social_media", "adult"]);
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [whitelist, setWhitelist] = useState<string[]>([]);
  // Soft/Hard split entitlements — fetched on mount. When ENFORCE_SOFT_LOCK=false
  // the backend returns tier='unenforced' + max_lock_seconds=null so this UI
  // is 100% backwards-compatible.
  const [ent, setEnt] = useState<{
    tier: "premium" | "free" | "unenforced";
    softLockMaxSeconds: number | null;
    hardLockCreditSeconds: number;
    maxLockSeconds: number | null;
    enforceSoftLock: boolean;
  } | null>(null);

  useEffect(() => {
    (async () => {
      const id = await getOrCreateDeviceId();
      try {
        const w = await api.getWhitelist(id);
        setWhitelist(w.packages || []);
      } catch {}
      try {
        const e = await api.lockEntitlements(id);
        setEnt({
          tier: e.tier,
          softLockMaxSeconds: e.soft_lock_max_seconds,
          hardLockCreditSeconds: e.hard_lock_credit_seconds,
          maxLockSeconds: e.max_lock_seconds,
          enforceSoftLock: e.enforce_soft_lock,
        });
      } catch { /* backend not reachable — treat as unenforced */ }
    })();
  }, []);

  const toggleCat = (id: string) => {
    setCategories((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  };

  // Duration-level gating derived from entitlements.
  const isDurationLocked = (durSeconds: number): boolean => {
    if (!ent || !ent.enforceSoftLock) return false;
    if (ent.tier === "premium") return false;
    if (ent.maxLockSeconds == null) return false;
    return durSeconds > ent.maxLockSeconds;
  };

  const handleLockedDurationTap = (durSeconds: number) => {
    if (!ent) return;
    const softMax = ent.softLockMaxSeconds ?? 3600;
    const gap = durSeconds - (ent.maxLockSeconds ?? softMax);
    // 1 ad = 60 min (ADMOB_REWARD_SECONDS). Round up.
    const adsNeeded = Math.max(1, Math.ceil(gap / softMax));
    Alert.alert(
      `Free tier is capped at ${Math.floor(softMax / 60)} min`,
      `Watch ${adsNeeded} short ad${adsNeeded === 1 ? "" : "s"} to bank enough time, or go Premium for unlimited Hard Lock.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Get Premium",
          onPress: () => router.push("/paywall" as any),
        },
        {
          text: "Watch Ad",
          onPress: () => router.replace("/(tabs)" as any),
        },
      ],
      { cancelable: true },
    );
  };

  const canSubmit = confirmation.trim().toUpperCase() === "I AGREE" && categories.length > 0 && !submitting && !isDurationLocked(seconds);

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const id = await getOrCreateDeviceId();

      // -------------------------------------------------------------
      // 1. PRECHECK: best-effort detection of native permissions.
      //    Detection is unreliable on Samsung OneUI / Xiaomi MIUI etc.
      //    so we treat this as ADVISORY only — never block the lock.
      //    The user gets a warning if anything looks missing, but can
      //    still proceed. Backend timer + UI work regardless.
      // -------------------------------------------------------------
      let missing: string[] = [];
      if (NATIVE_AVAILABLE) {
        try {
          const [accOk, adminOk, overlayOk] = await Promise.all([
            native.isAccessibilityEnabled().catch(() => true),
            native.isDeviceAdminActive().catch(() => true),
            native.isOverlayPermissionGranted().catch(() => true),
          ]);
          if (!accOk) missing.push("Accessibility Service");
          if (!adminOk) missing.push("Device Administrator");
          if (!overlayOk) missing.push("Display Over Other Apps");
        } catch {}
      }
      if (missing.length > 0) {
        // Give the user a single choice: fix permissions OR proceed anyway.
        // Wait for their decision before continuing.
        const proceed = await new Promise<boolean>((resolve) => {
          Alert.alert(
            "Some Permissions May Be Missing",
            `IronLock couldn't confirm: ${missing.join(", ")}.\n\n` +
            `On Samsung/Xiaomi, permission detection sometimes lies — if you've already granted these, just tap "Lock Anyway".\n\n` +
            `Otherwise tap "Fix Permissions" to re-grant them.`,
            [
              { text: "Fix Permissions", onPress: () => { router.replace("/(onboarding)/permissions" as any); resolve(false); } },
              { text: "Lock Anyway", style: "default", onPress: () => resolve(true) },
            ],
            { cancelable: false },
          );
        });
        if (!proceed) {
          setSubmitting(false);
          return;
        }
      }

      // -------------------------------------------------------------
      // 2. Start the lock on the backend (server-synced timer source).
      // -------------------------------------------------------------
      await api.lockStart({
        device_id: id,
        duration_seconds: seconds,
        categories,
        custom_block_packages: [],
        whitelist_packages: whitelist,
        confirmation: "I AGREE",
      });

      analytics.logEvent("lock_started", {
        duration_seconds: seconds,
        categories_count: categories.length,
        whitelist_count: whitelist.length,
      });

      // -------------------------------------------------------------
      // 3. ENGAGE NATIVE ENFORCEMENT — push blocklists into the
      //    AccessibilityService. Browser/app-store blocking happens at the
      //    package level (un-bypassable), so no VPN/DNS layer needed.
      // -------------------------------------------------------------
      if (NATIVE_AVAILABLE) {
        try {
          const preset = await api.presetBlocklist();
          const packages: string[] = [];
          for (const cat of categories) {
            const items = preset[cat] || [];
            for (const it of items) {
              if (it.package) packages.push(it.package);
            }
          }
          const endsAtMs = Date.now() + seconds * 1000;
          await Promise.all([
            native.setBlockedPackages(packages),
            native.setWhitelistPackages(whitelist),
            native.setLockActive(true, endsAtMs),
          ]);
        } catch (nativeErr) {
          console.warn("Native engagement failed:", nativeErr);
        }
      }

      router.replace("/lock-active");
    } catch (e: any) {
      // Special-case the free-tier 402: surface a "Watch ad / Get Premium"
      // choice instead of a generic error dialog. Backend sends a structured
      // reason so we can render the right message without brittle string
      // matching.
      const detail = e?.detail || e?.body?.detail;
      const reason = typeof detail === "object" ? detail?.reason : null;
      if (reason === "soft_lock_ceiling_exceeded") {
        const softMax = detail.soft_lock_max_seconds ?? 3600;
        const gap = detail.gap_seconds ?? 0;
        const adsNeeded = Math.max(1, Math.ceil(gap / softMax));
        Alert.alert(
          "Free tier cap reached",
          `You need ${adsNeeded} more ad view${adsNeeded === 1 ? "" : "s"} for this duration — or Premium for unlimited.`,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Get Premium", onPress: () => router.push("/paywall" as any) },
            { text: "Watch Ad", onPress: () => router.replace("/(tabs)" as any) },
          ],
        );
        return;
      }
      Alert.alert("Lock Failed", e.message || "Unable to start lock");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable hitSlop={16} onPress={() => router.back()} testID="lock-setup-back">
            <Ionicons name="close" size={26} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>NUCLEAR LOCK</Text>
          <View style={{ width: 26 }} />
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
        >
          <ScrollView
            contentContainerStyle={[styles.scroll, { paddingBottom: 320 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
          <Text style={styles.sectionLabel}>1 · DURATION</Text>
          {/* Free-tier tier banner — only shown when soft-lock enforcement
              is on AND the user isn't premium. Communicates cap + credit
              balance up-front so the greyed-out durations aren't a surprise. */}
          {ent && ent.enforceSoftLock && ent.tier === "free" && (
            <View style={styles.tierBanner}>
              <View style={styles.tierBannerIcon}>
                <Ionicons name="flash" size={14} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.tierBannerTitle}>
                  Free · Soft Lock (up to {Math.floor((ent.softLockMaxSeconds ?? 3600) / 60)} min)
                </Text>
                <Text style={styles.tierBannerSub}>
                  {ent.hardLockCreditSeconds > 0
                    ? `+${Math.floor(ent.hardLockCreditSeconds / 60)} min Hard Lock credit banked. Watch more ads to earn 60 min each.`
                    : "Watch an ad on the Dashboard to unlock 60 min of Hard Lock per view."}
                </Text>
              </View>
              <Pressable
                style={styles.tierBannerCta}
                onPress={() => router.push("/paywall" as any)}
                testID="tier-banner-upgrade"
              >
                <Text style={styles.tierBannerCtaText}>PREMIUM</Text>
              </Pressable>
            </View>
          )}
          <View style={styles.durationGrid}>
            {DURATIONS.map((d) => {
              const locked = isDurationLocked(d.seconds);
              return (
                <Pressable
                  key={d.seconds}
                  style={[
                    styles.durationCard,
                    seconds === d.seconds && !locked && styles.durationCardActive,
                    locked && styles.durationCardLocked,
                  ]}
                  onPress={() => (locked ? handleLockedDurationTap(d.seconds) : setSeconds(d.seconds))}
                  testID={`duration-${d.seconds}`}
                >
                  <Text
                    style={[
                      styles.durationLabel,
                      seconds === d.seconds && !locked && styles.durationLabelActive,
                      locked && styles.durationLabelLocked,
                    ]}
                  >
                    {d.label}
                  </Text>
                  {locked && (
                    <View style={styles.durationLockBadge}>
                      <Ionicons name="lock-closed" size={10} color={colors.textSecondary} />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.selectedHint} testID="duration-selected">
            Selected: {formatDuration(seconds)} of locked focus
          </Text>

          <Text style={[styles.sectionLabel, { marginTop: space.lg }]}>2 · CATEGORIES</Text>
          {CATEGORIES.map((c) => {
            const on = categories.includes(c.id);
            return (
              <Pressable
                key={c.id}
                style={[styles.catCard, on && styles.catCardActive]}
                onPress={() => toggleCat(c.id)}
                testID={`category-${c.id}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.catLabel}>{c.label}</Text>
                  <Text style={styles.catDesc}>{c.desc}</Text>
                </View>
                <View style={[styles.checkBox, on && styles.checkBoxOn]}>
                  {on && <Ionicons name="checkmark" size={14} color={colors.bg} />}
                </View>
              </Pressable>
            );
          })}

          {(categories.includes("adult") ||
            categories.includes("gambling") ||
            categories.includes("social_media")) && (
            <View style={styles.strictNotice} testID="strict-mode-notice">
              <View style={styles.strictHeader}>
                <Ionicons name="shield-checkmark" size={14} color={colors.brand} />
                <Text style={styles.strictTitle}>
                  BROWSER + APP-STORE LOCKDOWN
                </Text>
              </View>
              <Text style={styles.strictLine}>
                Locking these categories also blocks ALL web browsers
                (Chrome, Brave, Firefox, Samsung Internet, Edge, etc.)
                and ALL app stores (Play Store, Galaxy Store) during the lock.
              </Text>
              <Text style={styles.strictLine}>
                This is the only way to make blocking truly un-bypassable.
                Browsing the web wont be possible until the timer expires.
              </Text>
            </View>
          )}

          <Text style={[styles.sectionLabel, { marginTop: space.lg }]}>3 · COMMIT</Text>
          <View style={styles.warningBox}>
            <Ionicons name="warning" size={16} color={colors.nuclear} />
            <Text style={styles.warningText}>
              Once committed, you CANNOT exit the lock until the timer expires.
              Changing your device clock will not help.
            </Text>
          </View>
          <Text style={styles.commitLabel}>Type I AGREE to commit</Text>
          <TextInput
            value={confirmation}
            onChangeText={setConfirmation}
            placeholder="I AGREE"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="characters"
            autoCorrect={false}
            style={styles.commitInput}
            testID="commit-agreement-input"
          />

            <Pressable
              style={[styles.startBtn, !canSubmit && { opacity: 0.4 }]}
              disabled={!canSubmit}
              onPress={submit}
              testID="start-nuclear-lock-button"
            >
              <Ionicons name="lock-closed" size={18} color={colors.textPrimary} />
              <Text style={styles.startBtnText}>SEAL THE VAULT</Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { ...typography.label, color: colors.textPrimary, letterSpacing: 3 },
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  sectionLabel: { ...typography.label, color: colors.brand, marginBottom: space.md },
  durationGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  durationCard: {
    flexBasis: "48%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    alignItems: "center",
  },
  durationCardActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  durationCardLocked: {
    opacity: 0.55,
    borderStyle: "dashed",
  },
  durationLabel: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  durationLabelActive: { color: colors.brand },
  durationLabelLocked: {
    color: colors.textSecondary,
  },
  durationLockBadge: {
    marginTop: 4,
  },
  tierBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: space.md,
    marginBottom: space.md,
    backgroundColor: colors.brand + "12",
    borderWidth: 1,
    borderColor: colors.brand + "44",
    borderRadius: radii.sm,
  },
  tierBannerIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand + "22",
  },
  tierBannerTitle: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  tierBannerSub: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  tierBannerCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  tierBannerCtaText: {
    color: colors.bg,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
  },
  selectedHint: { ...typography.caption, color: colors.textSecondary, marginTop: space.md, fontFamily: "monospace" },
  catCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.sm,
    gap: space.md,
  },
  catCardActive: { borderColor: colors.brand },
  catLabel: { color: colors.textPrimary, fontWeight: "700", fontSize: 15 },
  catDesc: { color: colors.textSecondary, fontSize: 12, marginTop: 4 },
  checkBox: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: colors.textTertiary,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 3,
  },
  checkBoxOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  warningBox: {
    flexDirection: "row",
    backgroundColor: colors.nuclearDim,
    borderWidth: 1,
    borderColor: "rgba(255,51,51,0.4)",
    padding: space.md,
    borderRadius: radii.sm,
    gap: space.sm,
    marginBottom: space.md,
  },
  warningText: { color: colors.textPrimary, flex: 1, fontSize: 12, lineHeight: 18 },
  strictNotice: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  strictHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  strictTitle: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  strictLine: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 6,
  },
  commitLabel: { color: colors.textSecondary, fontSize: 12, marginBottom: 8, letterSpacing: 1 },
  commitInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.brand,
    padding: 16,
    borderRadius: radii.sm,
    fontFamily: "monospace",
    fontSize: 18,
    letterSpacing: 4,
    textAlign: "center",
    marginBottom: space.lg,
  },
  startBtn: {
    backgroundColor: colors.nuclear,
    paddingVertical: 18,
    borderRadius: radii.sm,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  startBtnText: { color: colors.textPrimary, fontWeight: "800", letterSpacing: 2, fontSize: 14 },
});
