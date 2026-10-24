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
  Dimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams, Stack } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import {
  X,
  ChevronRight,
  Clock3,
  CalendarDays,
  Check,
  Shield,
  Gamepad2,
  Rocket,
  Camera,
  Monitor,
  LockKeyhole,
  TriangleAlert as AlertTriangle,
  Target,
} from "lucide-react-native";

import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatDuration } from "@/src/lib/time";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { useRewardedAd } from "@/src/ads/useRewardedAd";
import { mixpanel } from "@/src/lib/mixpanel";

const { width } = Dimensions.get("window");

const COLORS = {
  navy: "#0D1933",
  text: "#16233D",
  muted: "#60718D",
  blue: "#2F80ED",
  blueDark: "#1768D8",
  background: "#FBFCFF",
  card: "#F5F7FB",
  white: "#FFFFFF",
  red: "#F04452",
  redSoft: "#FFF0F1",
  border: "#DFE5EE",
};

type CatMeta = {
  id: string;
  label: string;
  desc: string;
  icon: "instagram" | "adult" | "gambling" | "trading";
  grad: string[];
};

const DURATIONS: { label: string; seconds: number; icon: "clock" | "calendar" }[] = [
  { label: "1 Hour", seconds: 3600, icon: "clock" },
  { label: "4 Hours", seconds: 14400, icon: "clock" },
  { label: "8 Hours", seconds: 28800, icon: "clock" },
  { label: "1 Day", seconds: 86400, icon: "calendar" },
  { label: "3 Days", seconds: 86400 * 3, icon: "calendar" },
  { label: "7 Days", seconds: 86400 * 7, icon: "calendar" },
  { label: "30 Days", seconds: 86400 * 30, icon: "calendar" },
];

const CATEGORIES: CatMeta[] = [
  { id: "social_media", label: "Social Media", desc: "Instagram, TikTok, Facebook, X, Reddit, YouTube", icon: "instagram", grad: ["#F9CE34", "#EE2A7B", "#6228D7"] },
  { id: "adult", label: "Adult Content", desc: "DNS-level sinkhole, every browser", icon: "adult", grad: ["#9A6BFF", "#6D3BF5"] },
  { id: "gambling", label: "Gambling", desc: "All major gambling and betting domains", icon: "gambling", grad: ["#3BE0A0", "#18B87D"] },
  { id: "trading", label: "Trading Apps", desc: "Robinhood, Coinbase, Zerodha, TradingView & more", icon: "trading", grad: ["#FF6BA0", "#FF3D57"] },
];

function CategoryGlyph({ icon }: { icon: CatMeta["icon"] }) {
  const common = { size: 22, color: "#FFFFFF", strokeWidth: 2 } as const;
  switch (icon) {
    case "instagram": return <Camera {...common} />;
    case "adult": return <Monitor {...common} />;
    case "gambling": return <Gamepad2 {...common} />;
    case "trading": return <Rocket {...common} />;
    default: return <Target {...common} />;
  }
}

export default function LockSetup() {
  const router = useRouter();
  const params = useLocalSearchParams<{ seconds?: string; jit?: string; preset?: string; packages?: string; domains?: string; title?: string }>();
  const initial = params.seconds ? parseInt(params.seconds, 10) : 3600;
  const isJit = params.jit === "1";
  // Both the Market-Hours seal and the Smart Trading Lock route in with a
  // trading-focused preset: preselect the "trading" category and pass the
  // exact broker packages/domains the user chose to seal.
  const isTradingPreset = params.preset === "market_hours" || params.preset === "smart_trading";
  const extraPackages = (params.packages || "").split(",").map((s) => s.trim()).filter(Boolean);
  const extraDomains = (params.domains || "").split(",").map((s) => s.trim()).filter(Boolean);
  const [seconds, setSeconds] = useState(isJit ? 3600 : initial);
  const [categories, setCategories] = useState<string[]>(
    isTradingPreset ? ["trading"] : ["social_media", "adult"],
  );
  const [agreedChecked, setAgreedChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [whitelist, setWhitelist] = useState<string[]>([]);
  const { show: showRewardedAd } = useRewardedAd();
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
    const adsNeeded = Math.max(1, Math.ceil(gap / softMax));
    Alert.alert(
      `Free tier is capped at ${Math.floor(softMax / 60)} min`,
      `Watch ${adsNeeded} short ad${adsNeeded === 1 ? "" : "s"} to bank enough time, or go Premium for unlimited Hard Lock.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Get Premium", onPress: () => router.push("/paywall" as any) },
        { text: "Watch Ad", onPress: () => router.replace("/(tabs)" as any) },
      ],
      { cancelable: true },
    );
  };

  const canSubmit = (isJit || agreedChecked)
    && categories.length > 0
    && !submitting
    && !isDurationLocked(seconds);

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const id = await getOrCreateDeviceId();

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
          const claim = await api.adsCreateRewardClaim(id);
          const earned = await showRewardedAd({ nonce: claim.nonce, deviceId: id });
          if (!earned) {
            mixpanel.track("jit_lock_ad_dismissed");
            Alert.alert("Ad closed early", "You need to watch the full ad to start the 1-hour lock.");
            setSubmitting(false);
            return;
          }
          mixpanel.track("jit_lock_ad_earned");
        } catch (adErr: any) {
          mixpanel.track("jit_lock_ad_error", { msg: String(adErr?.message).slice(0, 80) });
          Alert.alert("Couldn't load ad", adErr?.message || "Please check your connection and try again.");
          setSubmitting(false);
          return;
        }
      }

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

      await api.lockStart({
        device_id: id,
        duration_seconds: seconds,
        categories,
        custom_block_packages: extraPackages,
        custom_block_domains: extraDomains,
        whitelist_packages: whitelist,
        confirmation: "I AGREE",
      });

      analytics.logEvent("lock_started", {
        duration_seconds: seconds,
        categories_count: categories.length,
        whitelist_count: whitelist.length,
      });

      if (NATIVE_AVAILABLE) {
        try {
          const preset = await api.presetBlocklist();
          const packages: string[] = [...extraPackages];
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
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        {/* HEADER */}
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.headerButton} hitSlop={12} testID="lock-setup-back">
            <X size={30} color={COLORS.navy} strokeWidth={2.3} />
          </Pressable>
          <View style={styles.headerCenter}>
            <View style={styles.titleRow}>
              <View style={styles.brandShield}>
                <Shield size={26} color={COLORS.blue} fill={COLORS.blue} strokeWidth={0} />
                <Shield size={12} color="#FFFFFF" fill="#FFFFFF" strokeWidth={0} style={styles.innerShield} />
              </View>
              <Text style={styles.headerTitle}>{isJit ? "1-HOUR LOCK" : (params.title || "NUCLEAR LOCK")}</Text>
            </View>
            <Text style={styles.headerSubtitle}>Block distractions. Build a better you.</Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* STEP 1 · DURATION */}
            {!isJit && (
              <>
                <View style={styles.sectionHeader}>
                  <View style={styles.stepCircle}><Text style={styles.stepNumber}>1</Text></View>
                  <View style={styles.sectionHeaderText}>
                    <Text style={styles.sectionTitle}>DURATION</Text>
                    <Text style={styles.sectionSubtitle}>How long do you want to stay focused?</Text>
                  </View>
                </View>

                {ent && ent.enforceSoftLock && ent.tier === "free" && (
                  <View style={styles.tierBanner}>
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
                    <Pressable style={styles.tierBannerCta} onPress={() => router.push("/paywall" as any)} testID="tier-banner-upgrade">
                      <Text style={styles.tierBannerCtaText}>PREMIUM</Text>
                    </Pressable>
                  </View>
                )}

                <View style={styles.durationGrid}>
                  {DURATIONS.map((d, index) => {
                    const selected = seconds === d.seconds;
                    const locked = isDurationLocked(d.seconds);
                    const fullWidth = index === DURATIONS.length - 1;
                    return (
                      <Pressable
                        key={d.seconds}
                        onPress={() => (locked ? handleLockedDurationTap(d.seconds) : setSeconds(d.seconds))}
                        style={[
                          styles.durationCard,
                          fullWidth && styles.durationFull,
                          selected && !locked && styles.selectedCard,
                          locked && styles.durationCardLocked,
                        ]}
                        testID={`duration-${d.seconds}`}
                      >
                        <View style={[styles.durationIcon, selected && !locked && styles.durationIconSelected]}>
                          {d.icon === "clock" ? (
                            <Clock3 size={25} color={selected && !locked ? COLORS.blue : "#6680A8"} strokeWidth={2.4} />
                          ) : (
                            <CalendarDays size={25} color={selected && !locked ? COLORS.blue : "#6680A8"} strokeWidth={2.4} />
                          )}
                        </View>
                        <Text style={[styles.durationText, selected && !locked && styles.durationTextSelected]}>{d.label}</Text>
                        {selected && !locked && (
                          <View style={styles.selectedCheck}><Check size={14} color="#FFFFFF" strokeWidth={3} /></View>
                        )}
                        {locked && (
                          <View style={styles.lockBadge}><LockKeyhole size={15} color="#8595AE" strokeWidth={2.2} /></View>
                        )}
                        {!selected && !locked && fullWidth && (
                          <ChevronRight size={22} color="#56749D" style={styles.durationArrow} />
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.selectedSummary}>
                  <Target size={20} color={COLORS.blue} strokeWidth={2.5} />
                  <Text style={styles.selectedSummaryText} testID="duration-selected">
                    Selected: <Text style={styles.selectedSummaryBold}>{formatDuration(seconds)}</Text> of locked focus
                  </Text>
                </View>
              </>
            )}

            {isJit && (
              <View style={styles.jitChip} testID="duration-selected">
                <Clock3 size={18} color={COLORS.blue} strokeWidth={2.4} />
                <Text style={styles.jitChipText}>1 hour of locked focus</Text>
              </View>
            )}

            {/* Free-tier cap notice — routed presets (Smart Trading / Market
                Hours) fill in a long custom duration that a free user can't
                start. Surface WHY the seal button is disabled + a working CTA
                instead of a dead, unexplained button. */}
            {!isJit && ent && isDurationLocked(seconds) && (
              <View style={styles.freeCapNotice} testID="free-cap-notice">
                <View style={styles.freeCapHeader}>
                  <AlertTriangle size={20} color={COLORS.red} strokeWidth={2} />
                  <Text style={styles.freeCapTitle}>LONGER THAN THE FREE LIMIT</Text>
                </View>
                <Text style={styles.freeCapText}>
                  This {formatDuration(seconds)} lock is above the free cap of{" "}
                  {Math.floor((ent.softLockMaxSeconds ?? 3600) / 60)} min. Go Premium for unlimited
                  lock durations{NATIVE_AVAILABLE ? ", or watch an ad to bank 60 min at a time" : ""}.
                </Text>
                <Pressable
                  onPress={() => router.push("/paywall" as any)}
                  style={({ pressed }) => [styles.freeCapBtn, pressed && { opacity: 0.85 }]}
                  testID="free-cap-premium"
                >
                  <Text style={styles.freeCapBtnText}>GET PREMIUM</Text>
                </Pressable>
              </View>
            )}

            {/* STEP 2 · CATEGORIES */}
            <View style={styles.sectionHeader}>
              <View style={styles.stepCircle}><Text style={styles.stepNumber}>{isJit ? "1" : "2"}</Text></View>
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionTitle}>CATEGORIES</Text>
                <Text style={styles.sectionSubtitle}>What do you want to block?</Text>
              </View>
            </View>

            <View style={styles.categories}>
              {CATEGORIES.map((c) => {
                const on = categories.includes(c.id);
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => toggleCat(c.id)}
                    style={[styles.categoryCard, on && styles.categoryCardSelected]}
                    testID={`category-${c.id}`}
                  >
                    <LinearGradient
                      colors={c.grad}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.categoryIcon}
                    >
                      <CategoryGlyph icon={c.icon} />
                    </LinearGradient>
                    <View style={styles.categoryContent}>
                      <Text style={styles.categoryTitle}>{c.label}</Text>
                      <Text style={styles.categoryDescription}>{c.desc}</Text>
                    </View>
                    <View style={[styles.checkbox, on && styles.checkboxSelected]}>
                      {on && <Check size={17} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {(categories.includes("adult") || categories.includes("gambling") || categories.includes("social_media") || categories.includes("trading")) && (
              <View style={styles.lockdownCard} testID="strict-mode-notice">
                <View style={styles.lockdownIcon}>
                  <Shield size={26} color="#FFFFFF" fill="#FFFFFF" strokeWidth={0} />
                </View>
                <View style={styles.lockdownContent}>
                  <Text style={styles.lockdownTitle} numberOfLines={1}>BROWSER + APP-STORE LOCKDOWN</Text>
                  <Text style={styles.lockdownText}>
                    Locking these categories also blocks ALL web browsers (Chrome, Brave, Firefox,
                    Samsung Internet, Edge, etc.) and ALL app stores (Play Store, Galaxy Store) during the lock.
                  </Text>
                  <Text style={[styles.lockdownText, { marginTop: 12 }]}>
                    This is the only way to make blocking truly un-bypassable. Browsing the web won&apos;t be possible until the timer expires.
                  </Text>
                </View>
              </View>
            )}

            {/* STEP 3 · COMMIT */}
            <View style={styles.warningCard}>
              <View style={styles.warningHeaderRow}>
                <AlertTriangle size={24} color={COLORS.red} fill={COLORS.red} strokeWidth={1.5} />
                <Text style={styles.warningHeaderLabel}>COMMIT</Text>
              </View>
              <Text style={styles.warningText}>
                Once committed, you <Text style={styles.warningBold}>CANNOT</Text> exit the lock until the timer expires. Changing your device clock will not help.
              </Text>
            </View>

            {!isJit && (
              <Pressable onPress={() => setAgreedChecked((v) => !v)} style={styles.agreementCard} testID="commit-agreement-check">
                <View style={[styles.agreementBox, agreedChecked && styles.agreementBoxSelected]}>
                  {agreedChecked && <Check size={18} color="#FFFFFF" strokeWidth={3} />}
                </View>
                <Text style={styles.agreementText}>I AGREE – commit me to this lock</Text>
              </Pressable>
            )}

            {isJit && (
              <View style={styles.jitHintBox}>
                <Text style={styles.jitHintText}>A short ad will play, then your 1-hour lock starts immediately.</Text>
              </View>
            )}

            <Pressable
              disabled={!canSubmit}
              onPress={submit}
              style={styles.sealButtonWrap}
              testID={isJit ? "start-jit-lock-button" : "start-nuclear-lock-button"}
            >
              <LinearGradient
                colors={canSubmit ? ["#4C90FF", "#2F6FE0"] : ["#FFB6BA", "#FFB1B5"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[styles.sealButton, !canSubmit && styles.sealButtonDisabled]}
              >
                <LockKeyhole size={24} color={canSubmit ? "#FFFFFF" : "#A97882"} strokeWidth={2.4} />
                <Text style={[styles.sealText, !canSubmit && styles.sealTextDisabled]}>
                  {isJit ? "WATCH AD & LOCK 1 HOUR" : "SEAL THE VAULT"}
                </Text>
                <ChevronRight size={22} color={canSubmit ? "#FFFFFF" : "#A97882"} />
              </LinearGradient>
            </Pressable>

            <View pointerEvents="none" style={styles.waveContainer}>
              <View style={styles.waveOne} />
              <View style={styles.waveTwo} />
              <View style={styles.waveThree} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: {
    height: 96,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E9EF",
    backgroundColor: "rgba(255,255,255,0.98)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
  },
  headerButton: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  headerCenter: { alignItems: "center", justifyContent: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  brandShield: { width: 26, height: 26, alignItems: "center", justifyContent: "center", position: "relative" },
  innerShield: { position: "absolute", top: 5, alignSelf: "center" },
  headerTitle: { fontSize: 20, letterSpacing: 2, fontWeight: "800", color: COLORS.navy },
  headerSubtitle: { marginTop: 6, fontSize: 12.5, color: COLORS.muted, fontWeight: "500" },
  headerSpacer: { width: 52 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 60 },
  /* SECTION */
  sectionHeader: { flexDirection: "row", alignItems: "center", marginTop: 26, marginBottom: 16 },
  stepCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center", marginRight: 12 },
  stepNumber: { fontSize: 17, fontWeight: "800", color: "#FFFFFF" },
  sectionHeaderText: { flex: 1 },
  sectionTitle: { fontSize: 18, color: COLORS.blue, fontWeight: "800", letterSpacing: 2 },
  sectionSubtitle: { fontSize: 13, color: COLORS.muted, marginTop: 3, fontWeight: "500" },
  /* TIER BANNER */
  tierBanner: {
    flexDirection: "row", alignItems: "center", gap: 10, padding: 14, marginBottom: 14,
    backgroundColor: "#EEF5FF", borderWidth: 1, borderColor: "#B9D7FF", borderRadius: 14,
  },
  tierBannerTitle: { color: COLORS.blue, fontSize: 13, fontWeight: "800" },
  tierBannerSub: { color: COLORS.muted, fontSize: 11, lineHeight: 15, marginTop: 2 },
  tierBannerCta: { backgroundColor: COLORS.blue, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  tierBannerCtaText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  /* DURATION */
  durationGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 13 },
  durationCard: {
    width: "48.3%", height: 76, borderRadius: 17, backgroundColor: COLORS.card,
    borderWidth: 1.5, borderColor: COLORS.border, flexDirection: "row", alignItems: "center",
    paddingHorizontal: 13, position: "relative",
  },
  durationFull: { width: "100%" },
  selectedCard: { borderColor: COLORS.blue, backgroundColor: "#F3F8FF", borderWidth: 2 },
  durationCardLocked: { opacity: 0.6, borderStyle: "dashed" },
  durationIcon: { width: 45, height: 45, borderRadius: 24, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", marginRight: 9 },
  durationIconSelected: { backgroundColor: "#EAF3FF" },
  durationText: { fontSize: 16, fontWeight: "700", color: COLORS.navy },
  durationTextSelected: { color: COLORS.blue },
  selectedCheck: { position: "absolute", right: 12, width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center" },
  lockBadge: { position: "absolute", right: 12 },
  durationArrow: { position: "absolute", right: 13 },
  /* SELECTED SUMMARY */
  selectedSummary: { minHeight: 48, borderRadius: 24, backgroundColor: "#EDF6FF", marginTop: 15, paddingHorizontal: 17, paddingVertical: 12, flexDirection: "row", alignItems: "center" },
  selectedSummaryText: { fontSize: 14, color: COLORS.blue, marginLeft: 9, fontWeight: "500", flex: 1 },
  selectedSummaryBold: { fontWeight: "800" },
  jitChip: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", backgroundColor: "#EDF6FF", borderColor: "#B9D7FF", borderWidth: 1, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 9, marginTop: 20 },
  jitChipText: { color: COLORS.blue, fontWeight: "700", fontSize: 14 },
  /* FREE-TIER CAP NOTICE */
  freeCapNotice: { marginTop: 16, borderRadius: 16, borderWidth: 1.5, borderColor: "#FFB0B6", backgroundColor: COLORS.redSoft, padding: 16 },
  freeCapHeader: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 9 },
  freeCapTitle: { fontSize: 13, letterSpacing: 1.2, fontWeight: "800", color: COLORS.red },
  freeCapText: { fontSize: 13.5, lineHeight: 20, color: COLORS.navy, fontWeight: "500" },
  freeCapBtn: { marginTop: 13, backgroundColor: COLORS.blue, borderRadius: 22, paddingVertical: 12, alignItems: "center", minHeight: 46, justifyContent: "center" },
  freeCapBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", letterSpacing: 1 },
  /* CATEGORIES */
  categories: { gap: 11 },
  categoryCard: {
    minHeight: 78, borderRadius: 17, backgroundColor: "#F6F8FC", borderWidth: 1.5, borderColor: COLORS.border,
    flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10,
  },
  categoryCardSelected: { backgroundColor: "#F4F9FF", borderColor: COLORS.blue },
  categoryIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", marginRight: 12 },
  categoryContent: { flex: 1, paddingRight: 8 },
  categoryTitle: { fontSize: 15, color: COLORS.navy, fontWeight: "800" },
  categoryDescription: { fontSize: 12.5, lineHeight: 18, color: COLORS.muted, marginTop: 3 },
  checkbox: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: "#B5C3D7", alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  checkboxSelected: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  /* LOCKDOWN */
  lockdownCard: { marginTop: 18, borderRadius: 18, borderWidth: 1.5, borderColor: "#8DB9F5", backgroundColor: "#F5F9FF", padding: 18, flexDirection: "row" },
  lockdownIcon: { width: 48, height: 48, borderRadius: 25, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center", marginRight: 12 },
  lockdownContent: { flex: 1 },
  lockdownTitle: { fontSize: 12.5, letterSpacing: 0.4, fontWeight: "800", color: COLORS.blue, marginTop: 2 },
  lockdownText: { fontSize: 13.5, lineHeight: 21, color: COLORS.muted, marginTop: 11, fontWeight: "500" },
  /* COMMIT */
  warningCard: { borderRadius: 18, borderWidth: 1.5, borderColor: "#FFB0B6", backgroundColor: COLORS.redSoft, padding: 18, marginTop: 28 },
  warningHeaderRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 11 },
  warningHeaderLabel: { fontSize: 15, letterSpacing: 2.4, fontWeight: "800", color: COLORS.red },
  warningText: { fontSize: 15, lineHeight: 23, color: COLORS.navy, fontWeight: "500" },
  warningBold: { fontWeight: "900" },
  agreementCard: { minHeight: 67, borderRadius: 17, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: "#F7F9FC", marginTop: 17, paddingHorizontal: 15, paddingVertical: 12, flexDirection: "row", alignItems: "center" },
  agreementBox: { width: 30, height: 30, borderRadius: 7, borderWidth: 2, borderColor: "#C1CDDD", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", marginRight: 13 },
  agreementBoxSelected: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  agreementText: { flex: 1, fontSize: 15, color: COLORS.navy, fontWeight: "800" },
  jitHintBox: { flexDirection: "row", alignItems: "center", backgroundColor: "#EDF6FF", borderRadius: 14, paddingHorizontal: 15, paddingVertical: 12, marginTop: 14 },
  jitHintText: { color: COLORS.muted, fontSize: 13, lineHeight: 18, flex: 1 },
  /* SEAL BUTTON */
  sealButtonWrap: {
    marginTop: 20, borderRadius: 31,
    shadowColor: COLORS.blue, shadowOffset: { width: 0, height: 9 }, shadowOpacity: 0.24, shadowRadius: 15, elevation: 6,
  },
  sealButton: {
    height: 60, borderRadius: 31,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  sealButtonDisabled: { shadowOpacity: 0, elevation: 0 },
  sealText: { fontSize: 16, letterSpacing: 2.4, color: "#FFFFFF", fontWeight: "900" },
  sealTextDisabled: { color: "#A97882" },
  /* WAVES */
  waveContainer: { height: 70, marginHorizontal: -20, marginTop: 20, overflow: "hidden", position: "relative" },
  waveOne: { position: "absolute", width: width * 0.85, height: 80, bottom: -53, left: -40, backgroundColor: "#EAF3FF", borderRadius: 100, transform: [{ rotate: "-8deg" }] },
  waveTwo: { position: "absolute", width: width * 0.8, height: 75, bottom: -50, right: -90, backgroundColor: "#D8E9FF", borderRadius: 100, transform: [{ rotate: "8deg" }] },
  waveThree: { position: "absolute", width: width * 0.55, height: 55, bottom: -44, right: -20, backgroundColor: "#EEF6FF", borderRadius: 100 },
});
