// Root-level React error boundary.
//
// Catches JS render errors that would otherwise bubble up through the RN
// bridge as `com.facebook.react.common.JavascriptException` and crash the
// entire native shell. Instead we show a friendly recovery screen and ship
// the stack trace to /api/telemetry/crash via crash-reporter.
//
// Usage:
//   <ErrorBoundary>
//     <YourApp />
//   </ErrorBoundary>
//
// The boundary is *reset-able* — the "Try again" button forces a remount of
// the child tree so a transient render error doesn't wedge the user.

import React from "react";
import { View, Text, Pressable, StyleSheet, ScrollView, Platform } from "react-native";
import { reportError, addBreadcrumb } from "@/src/lib/crash-reporter";
import { colors, radii, space, typography } from "@/src/lib/theme";

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, error: null, errorInfo: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    // Ship to backend so future Play Console crashes have a real JS stack.
    addBreadcrumb("ErrorBoundary caught render error");
    void reportError(error, { fatal: false });
    this.setState({ errorInfo });
  }

  handleReset = () => {
    addBreadcrumb("ErrorBoundary user tapped 'Try again'");
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const err = this.state.error;
    const compStack = this.state.errorInfo?.componentStack ?? "";
    const showDetails = !!__DEV__;

    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.subtitle}>
            IronLock hit an unexpected error. Your lock and data are safe.
          </Text>

          <Pressable
            style={styles.primaryBtn}
            onPress={this.handleReset}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.primaryBtnText}>TRY AGAIN</Text>
          </Pressable>

          {showDetails && (
            <View style={styles.detailsCard}>
              <Text style={styles.detailsLabel}>Debug details (dev only)</Text>
              <Text style={styles.mono} selectable>
                {err?.message}
              </Text>
              {!!err?.stack && (
                <Text style={styles.monoSmall} selectable>
                  {err.stack.slice(0, 1000)}
                </Text>
              )}
              {!!compStack && (
                <Text style={styles.monoSmall} selectable>
                  {compStack.slice(0, 1000)}
                </Text>
              )}
            </View>
          )}

          <Text style={styles.captionMono}>
            {Platform.OS} · If this keeps happening, tap Contact Support in Settings.
          </Text>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: {
    padding: space.xl,
    paddingTop: space.xxl,
    alignItems: "center",
    gap: space.md,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    textAlign: "center",
    marginTop: space.xl,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    paddingHorizontal: space.md,
  },
  primaryBtn: {
    marginTop: space.lg,
    backgroundColor: colors.brand,
    paddingHorizontal: space.xl,
    paddingVertical: 14,
    borderRadius: radii.pill,
    minWidth: 200,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#fff",
    fontWeight: "800",
    letterSpacing: 1.5,
    fontSize: 13,
  },
  detailsCard: {
    marginTop: space.xl,
    padding: space.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    width: "100%",
    gap: space.sm,
  },
  detailsLabel: {
    ...typography.label,
    color: colors.textTertiary,
  },
  mono: {
    fontFamily: "monospace",
    color: colors.nuclear,
    fontSize: 13,
  },
  monoSmall: {
    fontFamily: "monospace",
    color: colors.textSecondary,
    fontSize: 11,
  },
  captionMono: {
    color: colors.textTertiary,
    fontSize: 11,
    marginTop: space.xl,
    textAlign: "center",
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
  },
});
