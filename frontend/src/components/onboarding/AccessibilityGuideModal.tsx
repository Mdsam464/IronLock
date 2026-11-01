// AccessibilityGuideModal — visual step-by-step walk-through for enabling
// the IronLock Accessibility Service.
//
// Why this component exists:
//   Android's Accessibility settings underwent multiple restructurings
//   (12 → 13 → 14 → 15). On modern OEM skins (Samsung One UI, Xiaomi MIUI,
//   Pixel stock), the flow is:
//     Settings → Accessibility → Installed apps → IronLock → Toggle ON
//                                └── this extra hop trips 30-40% of users.
//   A plain Alert.alert isn't enough — users open Settings, don't see
//   IronLock at the top, and back out thinking the app is broken.
//
// This modal:
//   * Renders numbered steps with icons + chevrons so it reads like a
//     recipe rather than a wall of text.
//   * Stays open while the user completes the flow, then auto-detects
//     grant via a polling callback and auto-closes.
//   * Has a big "I got stuck" secondary path that opens the settings
//     intent again (for cases where the user backed out).

import { useEffect, useRef, useState } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, space, radii, typography } from "@/src/lib/theme";
import native from "@/src/lib/native-bridge";

interface Props {
  visible: boolean;
  onGranted: () => void;
  onClose: () => void;
}

type Step = {
  n: number;
  title: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
};

const STEPS: Step[] = [
  {
    n: 1,
    title: "Tap OPEN SETTINGS below",
    detail: "Android will jump directly to the Accessibility page. If it doesn't, open Settings → Accessibility Services yourself.",
    icon: "phone-portrait-outline",
  },
  {
    n: 2,
    title: 'Tap "Installed apps"',
    detail: 'Also called "Downloaded apps", "Downloaded services", or "Installed services" on some phones. Usually near the bottom.',
    icon: "folder-open-outline",
  },
  {
    n: 3,
    title: "Tap IronLock",
    detail: "In the list of installed services. If you don't see it, scroll down or search — every app that requested Accessibility appears here.",
    icon: "shield-checkmark-outline",
  },
  {
    n: 4,
    title: "Toggle IronLock ON",
    detail: 'Tap the switch, then confirm the "Allow" popup. We\'ll auto-detect it and bring you back here.',
    icon: "toggle",
  },
];

export function AccessibilityGuideModal({ visible, onGranted, onClose }: Props) {
  const [awaitingGrant, setAwaitingGrant] = useState(false);
  // Sequentially highlight the two hops users miss ("Installed apps" → then
  // "IronLock") so the eye is drawn along the exact route.
  const [pulse, setPulse] = useState(1);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!visible) return;
    const id = setInterval(() => setPulse((p) => (p === 1 ? 2 : 1)), 900);
    return () => clearInterval(id);
  }, [visible]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  // While the modal is visible AND the user has tapped "Open Settings",
  // poll the native side every ~1200ms to detect the grant. Auto-close on
  // success. Stops on unmount / modal-hide.
  useEffect(() => {
    if (!visible || !awaitingGrant) {
      stopPolling();
      return;
    }
    const tick = async () => {
      try {
        const enabled = await native.isAccessibilityEnabled();
        if (enabled) {
          stopPolling();
          setAwaitingGrant(false);
          onGranted();
        }
      } catch { /* transient */ }
    };
    void tick();
    pollRef.current = setInterval(tick, 1200);
    return stopPolling;
  }, [visible, awaitingGrant, onGranted]);

  // Reset state when the modal is re-opened.
  useEffect(() => {
    if (!visible) setAwaitingGrant(false);
  }, [visible]);

  const openSettings = async () => {
    try {
      setAwaitingGrant(true);
      await native.openAccessibilitySettings();
    } catch {
      setAwaitingGrant(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="eye" size={20} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Enable Accessibility Service</Text>
              <Text style={styles.subtitle}>
                Accessibility Services → Installed apps → IronLock → Toggle ON. We&apos;ll auto-detect it.
              </Text>
            </View>
            <Pressable
              hitSlop={12}
              onPress={onClose}
              testID="acc-guide-close"
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          {/* Tap-path breadcrumb — a single-glance visual of the exact
              hops the user will make. Reinforces the numbered steps
              below and helps users who bounce out of Settings match
              their screen against the correct route back. */}
          <View style={styles.pathCard} testID="acc-guide-path">
            <Text style={styles.pathLabel}>THE EXACT PATH</Text>
            <View style={styles.pathRow}>
              <View style={styles.pathChip}>
                <Ionicons name="settings-outline" size={12} color={colors.textPrimary} />
                <Text style={styles.pathChipText}>Accessibility Services</Text>
              </View>
              <Ionicons name="chevron-forward" size={12} color={colors.textTertiary} />
              <View style={[styles.pathChip, pulse === 1 && styles.pathChipActive]}>
                <Ionicons name="apps-outline" size={12} color={pulse === 1 ? colors.brand : colors.textPrimary} />
                <Text style={[styles.pathChipText, pulse === 1 && styles.pathChipTextActive]}>Installed apps</Text>
              </View>
              <Ionicons name="chevron-forward" size={12} color={colors.textTertiary} />
              <View style={[styles.pathChip, pulse === 2 && styles.pathChipActive]}>
                <Ionicons name="shield-checkmark-outline" size={12} color={pulse === 2 ? colors.brand : colors.textPrimary} />
                <Text style={[styles.pathChipText, pulse === 2 && styles.pathChipTextActive]}>IronLock</Text>
              </View>
              <Ionicons name="chevron-forward" size={12} color={colors.textTertiary} />
              <View style={[styles.pathChip, styles.pathChipOn]}>
                <Ionicons name="toggle" size={12} color="#FFFFFF" />
                <Text style={[styles.pathChipText, styles.pathChipTextOn]}>Toggle ON</Text>
              </View>
            </View>
          </View>

          {/* Numbered steps */}
          <View style={styles.stepsList}>
            {STEPS.map((s) => (
              <View key={s.n} style={styles.stepRow}>
                <View style={styles.stepNumberWrap}>
                  <Text style={styles.stepNumber}>{s.n}</Text>
                </View>
                <View style={styles.stepBody}>
                  <View style={styles.stepTitleRow}>
                    <Ionicons name={s.icon} size={14} color={colors.brand} />
                    <Text style={styles.stepTitle}>{s.title}</Text>
                  </View>
                  <Text style={styles.stepDetail}>{s.detail}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* Privacy reassurance */}
          <View style={styles.privacyNote}>
            <Ionicons name="lock-closed-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.privacyText}>
              We only detect which app is in the foreground — never read text, form fields, or on-screen content.
            </Text>
          </View>

          {/* Primary action */}
          <Pressable
            style={[styles.cta, awaitingGrant && styles.ctaMuted]}
            onPress={openSettings}
            testID="acc-guide-open-settings"
          >
            {awaitingGrant ? (
              <>
                <ActivityIndicator color={colors.bg} />
                <Text style={styles.ctaText}>WAITING FOR GRANT…</Text>
              </>
            ) : (
              <>
                <Ionicons name="settings-outline" size={16} color={colors.bg} />
                <Text style={styles.ctaText}>OPEN SETTINGS</Text>
              </>
            )}
          </Pressable>

          {awaitingGrant && (
            <Text style={styles.hint}>
              Auto-detecting… come back to IronLock after you toggle it on.
            </Text>
          )}

          {/* "I got stuck" secondary — re-open settings if user backed out. */}
          {!awaitingGrant && (
            <Pressable
              onPress={openSettings}
              style={styles.secondaryBtn}
              testID="acc-guide-retry"
            >
              <Text style={styles.secondaryText}>I got stuck · Re-open Settings</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
    ...(Platform.OS === "web" ? { alignItems: "center", justifyContent: "center" } : null),
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xl,
    maxWidth: 640,
    width: "100%",
    ...(Platform.OS === "web"
      ? { borderRadius: 24, marginHorizontal: 16 }
      : null),
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: space.lg,
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brand + "1A",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    ...typography.h3,
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "800",
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  // Tap-path breadcrumb card — a single-line summary of the whole
  // Settings journey. Wraps on smaller devices via `flexWrap: "wrap"`.
  pathCard: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    marginBottom: space.lg,
  },
  pathLabel: {
    ...typography.label,
    color: colors.textTertiary,
    fontSize: 9,
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  pathRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  pathChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pathChipOn: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  pathChipActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brand + "1A",
  },
  pathChipTextActive: {
    color: colors.brand,
  },
  pathChipText: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  pathChipTextOn: {
    color: "#FFFFFF",
  },
  stepsList: {
    gap: space.md,
    marginBottom: space.lg,
  },
  stepRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  stepNumberWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepNumber: {
    color: colors.bg,
    fontSize: 12,
    fontWeight: "800",
  },
  stepBody: {
    flex: 1,
  },
  stepTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  stepTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
  stepDetail: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
  },
  privacyNote: {
    flexDirection: "row",
    gap: 6,
    alignItems: "flex-start",
    padding: space.sm,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    marginBottom: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  privacyText: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    flex: 1,
  },
  cta: {
    backgroundColor: colors.brand,
    paddingVertical: 14,
    borderRadius: radii.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaMuted: {
    opacity: 0.85,
  },
  ctaText: {
    color: colors.bg,
    fontWeight: "800",
    letterSpacing: 1.2,
    fontSize: 13,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 11,
    textAlign: "center",
    marginTop: 8,
  },
  secondaryBtn: {
    marginTop: 4,
    paddingVertical: 10,
    alignItems: "center",
  },
  secondaryText: {
    color: colors.textSecondary,
    fontSize: 12,
    textDecorationLine: "underline",
  },
});
