import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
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
import { useRewardedAd } from "@/src/ads/useRewardedAd";
import { mixpanel } from "@/src/lib/mixpanel";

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
  { id: "trading", label: "Trading Apps", desc: "Robinhood, Coinbase, Zerodha, TradingView & more" },
];

export default function LockSetup() {
  const router = useRouter();
  const params = useLocalSearchParams<{ seconds?: string; jit?: string; preset?: string }>();
  const initial = params.seconds ? parseInt(params.seconds, 10) : 3600;
  // JIT mode: user tapped "Lock 1 hr (watch ad)" on the Vault. Duration is
  // locked to 60 min; the "I AGREE" typebox is skipped (they've already
  // committed by tapping the CTA and sitting through an ad); primary button
  // fires the rewarded-ad flow before starting the lock.
  const isJit = params.jit === "1";
  // Market-hours preset — arriving from `/market-lock`. Pre-select `trading`
  // category so the user can just review + confirm.
  const isMarketPreset = params.preset === "market_hours";
  const [seconds, setSeconds] = useState(isJit ? 3600 : initial);
  const [categories, setCategories] = useState<string[]>(
    isMarketPreset ? ["trading"] : ["social_media", "adult"],
  );
  // Checkbox-based agreement — replaces the old "type I AGREE" TextInput.
  // The backend still expects the literal string "I AGREE" as the
  // confirmation payload, so when this is checked we send that constant
  // downstream (see `submit()` below). Purely a UX simplification.
  const [agreedChecked, setAgreedChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [whitelist, setWhitelist] = useState<string[]>([]);
  const { show: showRewardedAd } = useRewardedAd();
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

  // In JIT mode we don't ask users to confirm — they've already
  // committed by tapping the CTA and (about to) watching an ad. Otherwise
  // require the "I agree" checkbox to be ticked before we let them
  // start the nuclear lock.
  const canSubmit = (isJit || agreedChecked)
    && categories.length > 0
    && !submitting
    && !isDurationLocked(seconds);

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const id = await getOrCreateDeviceId();

      // -------------------------------------------------------------
      // JIT (Just-In-Time) mode — the user tapped "Lock 1 hr (watch ad)".
      // Play the rewarded ad FIRST; only proceed with the lock when
      // AdMob reports `earned=true`. If the user closes the ad early we
      // bail without starting a lock (fair-use: no ad = no lock).
      // The reward-claim + SSV credit that arrives later goes into the
      // free-tier bank as a bonus — it's not required for a 60-min lock
      // (soft-lock allowance already covers that duration for free).
      // -------------------------------------------------------------
      if (isJit) {
        if (Platform.OS === "web") {
          Alert.alert(
            "Ads unavailable in preview",
            "Rewarded ads only run inside the Android build. Install the app to try this feature.",
          );
          setSubmitting(false);
          return;
        }
        try {
          mixpanel.track("jit_lock_ad_started", { duration_seconds: seconds });
          // Fresh nonce → banks +60min credit on SSV, harmless if we
          // don't consume it here.
          const claim = await api.adsCreateRewardClaim(id);
          const earned = await showRewardedAd({ nonce: claim.nonce, deviceId: id });
          if (!earned) {
            mixpanel.track("jit_lock_ad_dismissed");
            Alert.alert(
              "Ad closed early",
              "You need to watch the full ad to start the 1-hour lock.",
            );
            setSubmitting(false);
            return;
          }
          mixpanel.track("jit_lock_ad_earned");
        } catch (adErr: any) {
          mixpanel.track("jit_lock_ad_error", { msg: String(adErr?.message).slice(0, 80) });
          Alert.alert(
            "Couldn't load ad",
            adErr?.message || "Please check your connection and try again.",
          );
          setSubmitting(false);
          return;
        }
      }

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
          <Text style={styles.title}>{isJit ? "1-HOUR LOCK" : "NUCLEAR LOCK"}</Text>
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
          {!isJit && <Text style={styles.sectionLabel}>1 · DURATION</Text>}
          {/* Free-tier tier banner — only shown when soft-lock enforcement
              is on AND the user isn't premium. Communicates cap + credit
              balance up-front so the greyed-out durations aren't a surprise. */}
          {!isJit && ent && ent.enforceSoftLock && ent.tier === "free" && (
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
            {!isJit && DURATIONS.map((d) => {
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
          {!isJit && (
            <Text style={styles.selectedHint} testID="duration-selected">
              Selected: {formatDuration(seconds)} of locked focus
            </Text>
          )}
          {isJit && (
            <View style={styles.jitDurationChip} testID="duration-selected">
              <Ionicons name="time-outline" size={16} color={colors.brand} />
              <Text style={styles.jitDurationText}>1 hour of locked focus</Text>
            </View>
          )}

          <Text style={[styles.sectionLabel, { marginTop: space.lg }]}>{isJit ? "1 · CATEGORIES" : "2 · CATEGORIES"}</Text>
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
            categories.includes("social_media") ||
            categories.includes("trading")) && (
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

          <Text style={[styles.sectionLabel, { marginTop: space.lg }]}>{isJit ? "2 · COMMIT" : "3 · COMMIT"}</Text>
          <View style={styles.warningBox}>
            <Ionicons name="warning" size={16} color={colors.nuclear} />
            <Text style={styles.warningText}>
              Once committed, you CANNOT exit the lock until the timer expires.
              Changing your device clock will not help.
            </Text>
          </View>
          {!isJit && (
            <Pressable
              style={styles.agreeCheckRow}
              onPress={() => setAgreedChecked((v) => !v)}
              testID="commit-agreement-check"
              hitSlop={8}
            >
              <View
                style={[
                  styles.agreeCheckBox,
                  agreedChecked && styles.agreeCheckBoxOn,
                ]}
              >
                {agreedChecked && (
                  <Ionicons name="checkmark" size={18} color="#fff" />
                )}
              </View>
              <Text style={styles.agreeCheckLabel}>
                I AGREE — commit me to this lock
              </Text>
            </Pressable>
          )}
          {isJit && (
            <View style={styles.jitHintBox}>
              <Ionicons name="play-circle" size={16} color={colors.brand} />
              <Text style={styles.jitHintText}>
                A short ad will play, then your 1-hour lock starts immediately.
              </Text>
            </View>
          )}

            <Pressable
              style={[styles.startBtn, isJit && styles.startBtnJit, !canSubmit && { opacity: 0.4 }]}
              disabled={!canSubmit}
              onPress={submit}
              testID={isJit ? "start-jit-lock-button" : "start-nuclear-lock-button"}
            >
              <Ionicons
                name={isJit ? "play-circle" : "lock-closed"}
                size={18}
                color={isJit ? "#FFFFFF" : colors.textPrimary}
              />
              <Text style={[styles.startBtnText, isJit && styles.startBtnJitText]}>
                {isJit ? "WATCH AD & LOCK 1 HOUR" : "SEAL THE VAULT"}
              </Text>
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
  // Checkbox row replacing the old "type I AGREE" input. Layout mirrors
  // native settings toggles — square check box on the left, plain-language
  // label on the right, sized for a comfortable thumb tap (44px min).
  agreeCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: space.lg,
    minHeight: 52,
  },
  agreeCheckBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  agreeCheckBoxOn: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  agreeCheckLabel: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "700",
    flex: 1,
  },
  startBtn: {
    backgroundColor: colors.nuclear,
    paddingVertical: 18,
    borderRadius: radii.pill,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  startBtnText: { color: colors.textPrimary, fontWeight: "800", letterSpacing: 2, fontSize: 14 },
  // JIT variant — brand-blue "watch ad" button, no scary red nuclear framing.
  startBtnJit: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  startBtnJitText: { color: "#FFFFFF" },
  jitDurationChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    backgroundColor: colors.brandDim,
    borderColor: colors.brand,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: space.sm,
  },
  jitDurationText: {
    color: colors.brand,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 0.5,
  },
  jitHintBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.brandDim,
    borderRadius: radii.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    marginTop: space.sm,
    marginBottom: space.sm,
  },
  jitHintText: {
    ...typography.caption,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
});
