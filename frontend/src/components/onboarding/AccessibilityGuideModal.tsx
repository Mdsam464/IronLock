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
    detail: "We'll drop you into Android's Accessibility page.",
    icon: "phone-portrait-outline",
  },
  {
    n: 2,
    title: 'Scroll and tap "Installed apps"',
    detail: 'On some phones it may say "Downloaded apps" or "Downloaded services".',
    icon: "folder-open-outline",
  },
  {
    n: 3,
    title: "Find IronLock in the list",
    detail: "Usually near the top. Tap the row to open its detail page.",
    icon: "shield-checkmark-outline",
  },
  {
    n: 4,
    title: 'Toggle "Use IronLock" to ON',
    detail: 'Confirm the popup by tapping "Allow" or "OK".',
    icon: "toggle",
  },
];

export function AccessibilityGuideModal({ visible, onGranted, onClose }: Props) {
  const [awaitingGrant, setAwaitingGrant] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
                Follow these steps in Android Settings. We&apos;ll auto-detect when it&apos;s on.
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
