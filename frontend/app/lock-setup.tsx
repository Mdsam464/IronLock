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

  useEffect(() => {
    (async () => {
      const id = await getOrCreateDeviceId();
      try {
        const w = await api.getWhitelist(id);
        setWhitelist(w.packages || []);
      } catch {}
    })();
  }, []);

  const toggleCat = (id: string) => {
    setCategories((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  };

  const canSubmit = confirmation.trim().toUpperCase() === "I AGREE" && categories.length > 0 && !submitting;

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
              { text: "Fix Permissions", onPress: () => { router.replace("/onboarding"); resolve(false); } },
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

      // -------------------------------------------------------------
      // 3. ENGAGE NATIVE ENFORCEMENT — push blocklists into the
      //    AccessibilityService + start the local VPN sinkhole.
      // -------------------------------------------------------------
      if (NATIVE_AVAILABLE) {
        try {
          const preset = await api.presetBlocklist();
          const packages: string[] = [];
          const domains: string[] = [];
          for (const cat of categories) {
            const items = preset[cat] || [];
            for (const it of items) {
              if (it.package) packages.push(it.package);
              if (it.domain) domains.push(it.domain);
            }
          }
          const endsAtMs = Date.now() + seconds * 1000;
          await Promise.all([
            native.setBlockedPackages(packages),
            native.setWhitelistPackages(whitelist),
            native.setLockActive(true, endsAtMs),
          ]);
          // Engage VPN sinkhole only when adult / gambling categories selected
          if (
            (categories.includes("adult") || categories.includes("gambling")) &&
            domains.length > 0
          ) {
            try {
              await native.startVpn(domains);
            } catch (vpnErr) {
              console.warn("VPN start failed:", vpnErr);
            }
          }
        } catch (nativeErr) {
          console.warn("Native engagement failed:", nativeErr);
        }
      }

      router.replace("/lock-active");
    } catch (e: any) {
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
          <View style={styles.durationGrid}>
            {DURATIONS.map((d) => (
              <Pressable
                key={d.seconds}
                style={[
                  styles.durationCard,
                  seconds === d.seconds && styles.durationCardActive,
                ]}
                onPress={() => setSeconds(d.seconds)}
                testID={`duration-${d.seconds}`}
              >
                <Text
                  style={[
                    styles.durationLabel,
                    seconds === d.seconds && styles.durationLabelActive,
                  ]}
                >
                  {d.label}
                </Text>
              </Pressable>
            ))}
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
  durationLabel: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  durationLabelActive: { color: colors.brand },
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
