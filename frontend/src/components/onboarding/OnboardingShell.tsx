// Shared shell for onboarding screens — top progress bar + safe-area top padding
// + optional bottom action bar (Continue / Skip).
import { ReactNode } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, radii, space, typography } from "@/src/lib/theme";

interface Props {
  /** Step index 1..totalSteps to drive the progress bar. */
  step: number;
  totalSteps: number;
  children: ReactNode;
  /** Primary CTA label. Falsy = hide the primary button. */
  primaryLabel?: string;
  onPrimary?: () => void;
  /** Set true to show ActivityIndicator inside primary button. */
  primaryLoading?: boolean;
  /** Set true to grey out primary CTA. */
  primaryDisabled?: boolean;
  /** Optional Skip button next to primary. */
  showSkip?: boolean;
  onSkip?: () => void;
  /** Set true to wrap children in a ScrollView (default) or false for full-bleed layouts. */
  scroll?: boolean;
  /** Override background color (e.g. paywall uses a lavender tint). */
  bg?: string;
}

export function OnboardingShell({
  step,
  totalSteps,
  children,
  primaryLabel,
  onPrimary,
  primaryLoading = false,
  primaryDisabled = false,
  showSkip = false,
  onSkip,
  scroll = true,
  bg,
}: Props) {
  const pct = Math.min(100, Math.max(0, (step / totalSteps) * 100));

  const Body = (
    <View style={{ flex: 1 }}>
      {/* Progress track */}
      <View style={styles.progressWrap}>
        <View style={styles.progressTrack} />
        <View style={[styles.progressFill, { width: `${pct}%` }]} />
      </View>

      {/* Content */}
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }]}>{children}</View>
      )}

      {/* Bottom action bar */}
      {primaryLabel || showSkip ? (
        <View style={styles.footer}>
          {primaryLabel ? (
            <Pressable
              style={[
                styles.primaryBtn,
                primaryDisabled && styles.primaryBtnDisabled,
                showSkip && { flex: 1 },
              ]}
              onPress={primaryDisabled || primaryLoading ? undefined : onPrimary}
              disabled={primaryDisabled || primaryLoading}
              testID={`onboarding-primary-${step}`}
            >
              {primaryLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text
                  style={[
                    styles.primaryBtnText,
                    primaryDisabled && styles.primaryBtnTextDisabled,
                  ]}
                >
                  {primaryLabel}
                </Text>
              )}
            </Pressable>
          ) : null}
          {showSkip && (
            <Pressable
              style={[styles.skipBtn, !primaryLabel && styles.skipBtnFull]}
              onPress={onSkip}
              testID={`onboarding-skip-${step}`}
            >
              <Text style={styles.skipText}>SKIP</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView
      style={[styles.root, { backgroundColor: bg ?? colors.bg }]}
      edges={["top", "bottom"]}
    >
      {Body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  progressWrap: {
    height: 6,
    marginHorizontal: space.lg,
    marginTop: space.sm,
    justifyContent: "center",
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(46,124,246,0.15)",
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.brand,
  },
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.lg,
  },
  footer: {
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: Platform.OS === "ios" ? space.sm : space.lg,
    paddingTop: space.sm,
    backgroundColor: colors.bg,
  },
  primaryBtn: {
    flex: 1,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnDisabled: { backgroundColor: colors.surfaceElevated },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  primaryBtnTextDisabled: { color: colors.textTertiary },
  skipBtn: {
    height: 56,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  skipBtnFull: {
    flex: 1,
  },
  skipText: {
    color: colors.textSecondary,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
});

export const H1 = ({ children }: { children: ReactNode }) => (
  <Text style={{ ...typography.h1, color: colors.textPrimary, marginBottom: space.sm }}>
    {children}
  </Text>
);

export const Subtitle = ({ children }: { children: ReactNode }) => (
  <Text style={{ ...typography.body, color: colors.textSecondary }}>{children}</Text>
);
