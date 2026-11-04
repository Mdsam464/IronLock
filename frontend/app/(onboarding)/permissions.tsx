// Screen 14 (final) — Combined Permissions screen
import { useState, useEffect } from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { AccessibilityGuideModal } from "@/src/components/onboarding/AccessibilityGuideModal";
import { colors, radii, space, typography } from "@/src/lib/theme";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { markCompleted, skipToPaywall } from "@/src/lib/onboarding-store";
import { analytics } from "@/src/lib/analytics";
interface PermItem {
  key: "accessibility" | "admin" | "battery";
  title: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  // Optional inline hint rendered as a small tap-path chip UNDER the
  // description, shown until the permission is granted. Great for
  // Accessibility where the OEM route ("Installed apps → app → toggle")
  // isn't obvious.
  hint?: string;
  // Pre-permission explainer shown BEFORE the system dialog fires. Follows the
  // "explain intent → user consents → launch native permission" pattern.
  primerTitle: string;
  primerBody: string;
  primerCta: string;   // e.g. "Open Settings" or "Show Dialog"
  check: () => Promise<boolean>;
  request: () => Promise<void>;
}

const PERMS: PermItem[] = [
  {
    key: "accessibility",
    title: "Accessibility Service",
    desc: "Lets IronLock detect and block distracting apps in real time.",
    icon: "eye",
    hint: "Accessibility services > Installed apps > IronLock > Toggle ON",
    primerTitle: "Enable Accessibility for IronLock",
    primerBody:
      "We'll walk you through the exact path:\n\nAccessibility Services  →  Installed apps  →  IronLock  →  Toggle ON\n\nIronLock uses the Accessibility Service only to detect which app is in the foreground, so it can show a lock screen and enforce the app-blocking, focus and trading limits you set. We never read your screen content, text or form fields, and it is never used to collect, store or share personal or sensitive data. You can turn it off anytime in Android settings.",
    primerCta: "Open Accessibility Settings",
    check: () => native.isAccessibilityEnabled(),
    request: () => native.openAccessibilitySettings(),
  },
  {
    key: "admin",
    title: "Device Administrator",
    desc: "Prevents anyone from uninstalling IronLock while a lock is active.",
    icon: "lock-closed",
    primerTitle: "Activate Device Admin",
    primerBody:
      "Android will show a system dialog asking to activate IronLock as a device administrator. This is what stops the app from being uninstalled during a Nuclear lock. It's automatically deactivated when your lock expires.",
    primerCta: "Show System Dialog",
    check: () => native.isDeviceAdminActive(),
    request: () => native.requestDeviceAdmin(),
  },
  {
    key: "battery",
    title: "Battery Optimization",
    desc: "Stops Android from silently killing IronLock in the background.",
    icon: "battery-charging",
    primerTitle: "Ignore Battery Optimization",
    primerBody:
      "Android will ask if IronLock can run without battery restrictions. Tap Allow so we can keep the lock active even when your phone is idle.",
    primerCta: "Show System Dialog",
    check: () => native.isBatteryOptimizationIgnored(),
    request: () => native.requestBatteryOptimizationExemption(),
  },
];

export default function Permissions() {
  const router = useRouter();
  const [status, setStatus] = useState<Record<string, boolean>>({});
  // Accessibility permission uses a rich step-by-step modal instead of an
  // Alert because the flow (Settings → Accessibility → Installed apps →
  // IronLock → toggle) is confusing on 30-40% of Android skins.
  const [accGuideOpen, setAccGuideOpen] = useState(false);

  const refresh = async () => {
    if (!NATIVE_AVAILABLE) return;
    const s: Record<string, boolean> = {};
    for (const p of PERMS) {
      try { s[p.key] = await p.check(); } catch { s[p.key] = false; }
    }
    setStatus(s);
  };

  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 1500);
    return () => clearInterval(iv);
  }, []);

  const finish = async () => {
    await markCompleted();
    const granted = PERMS.filter((p) => status[p.key]).length;
    analytics.logEvent("onboarding_complete", { permissions_granted: granted, permissions_total: PERMS.length });
    // Completion → automatic 30-day full-access trial + Vault. The
    // skipToPaywall helper grants the trial idempotently and routes
    // straight to /(tabs), bypassing the old signup/paywall detours.
    await skipToPaywall(router);
  };

  // Show a pre-permission primer, then launch the native system dialog / settings intent.
  // Follows Google Play's Prominent Disclosure best-practice: explain intent → user consents
  // → THEN fire the OS-level permission request.
  const handleGrant = (perm: PermItem) => {
    // Accessibility gets the rich visual guide modal — the numbered
    // steps drastically improve grant rate on OEM skins where the
    // "Installed apps" submenu isn't obvious. The modal itself is safe
    // to render on web preview (its "OPEN SETTINGS" tap is a no-op
    // there), so we short-circuit BEFORE the NATIVE_AVAILABLE check.
    if (perm.key === "accessibility") {
      analytics.logEvent("accessibility_guide_opened");
      setAccGuideOpen(true);
      return;
    }
    if (!NATIVE_AVAILABLE) {
      Alert.alert(
        "Preview mode",
        "Permissions can only be granted in the production Android build. This is a web preview.",
      );
      return;
    }
    Alert.alert(perm.primerTitle, perm.primerBody, [
      { text: "Not now", style: "cancel" },
      {
        text: perm.primerCta,
        style: "default",
        onPress: async () => {
          try {
            await perm.request();
          } catch (e: any) {
            Alert.alert("Couldn't open settings", e?.message ?? "Please try again.");
          }
        },
      },
    ]);
  };

  return (
    <OnboardingShell step={13} totalSteps={13}
      primaryLabel="ENTER IRONLOCK" onPrimary={finish}
      showSkip onSkip={finish}>
      <AccessibilityGuideModal
        visible={accGuideOpen}
        onClose={() => {
          analytics.logEvent("accessibility_guide_closed");
          setAccGuideOpen(false);
        }}
        onGranted={() => {
          analytics.logEvent("accessibility_granted_via_guide");
          setAccGuideOpen(false);
          // Refresh the outer status ring so the "GRANT" pill flips to
          // the green check without waiting for the next poll tick.
          void refresh();
        }}
      />
      <View style={styles.iconWrap}>
        <Ionicons name="shield-checkmark" size={40} color={colors.brand} />
      </View>
      <Text style={styles.h1}>Almost there</Text>
      <Text style={styles.sub}>Grant these permissions so IronLock can actually keep the vault sealed.</Text>

      <View style={{ marginTop: space.xl, gap: space.md }}>
        {PERMS.map((p) => {
          const on = status[p.key] === true;
          return (
            <Pressable key={p.key} style={styles.card} onPress={() => handleGrant(p)}>
              <View style={[styles.permIcon, on && styles.permIconOn]}>
                <Ionicons name={p.icon} size={22} color={on ? "#fff" : colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.permTitle}>{p.title}</Text>
                <Text style={styles.permDesc}>{p.desc}</Text>
                {!!p.hint && !on && (
                  <View style={styles.hintChip}>
                    <Ionicons name="information-circle-outline" size={12} color={colors.brand} />
                    <Text style={styles.hintText}>{p.hint}</Text>
                  </View>
                )}
              </View>
              <View style={styles.state}>
                {on ? (
                  <View style={styles.badgeOn}>
                    <Ionicons name="checkmark" size={12} color="#fff" />
                  </View>
                ) : (
                  <View style={styles.grantPill}>
                    <Text style={styles.grantPillText}>GRANT</Text>
                  </View>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>

      {!NATIVE_AVAILABLE && (
        <Text style={styles.previewHint}>Preview mode — permissions activate in the production Android build.</Text>
      )}
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  iconWrap: { alignSelf: "center", width: 72, height: 72, borderRadius: 18, backgroundColor: colors.brandDim, alignItems: "center", justifyContent: "center", marginTop: space.md },
  h1: { ...typography.h1, color: colors.textPrimary, textAlign: "center", marginTop: space.lg },
  sub: { ...typography.body, color: colors.textSecondary, textAlign: "center", marginTop: 4, paddingHorizontal: space.md },
  card: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: space.md },
  permIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandDim, alignItems: "center", justifyContent: "center" },
  permIconOn: { backgroundColor: colors.safe },
  permTitle: { color: colors.textPrimary, fontWeight: "800", fontSize: 15 },
  permDesc: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  hintChip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.brandDim,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  hintText: {
    flex: 1,
    color: colors.brand,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 15,
  },
  state: { marginLeft: space.sm },
  badgeOn: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.safe, alignItems: "center", justifyContent: "center" },
  grantPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radii.pill, backgroundColor: colors.brand },
  grantPillText: { color: "#fff", fontWeight: "800", fontSize: 10, letterSpacing: 1 },
  previewHint: { color: colors.textTertiary, fontSize: 12, textAlign: "center", marginTop: space.xl, fontStyle: "italic" },
});
