// Version-gate modal — full-screen blocking or dismissible nudge shown
// when the backend reports the current app version is out of date.
//
// Two modes driven by `status`:
//   • "blocked"  → full-screen, non-dismissible, no back button. User can
//                  only tap "Update" (opens store) or "Close app".
//   • "outdated" → dismissible bottom sheet, "Update" + "Later" buttons.
//
// Wire it into the root layout so it renders above every screen (including
// paywall + lock-active). Poll on mount + on foreground resume.

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Alert,
  AppState,
  BackHandler,
  Linking,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { fetchVersionGate, VersionGateResponse } from "@/src/lib/version-gate";
import { mixpanel } from "@/src/lib/mixpanel";

const DEFAULT_MESSAGE_BLOCKED =
  "This version of IronLock is no longer supported. Please update to continue.";
const DEFAULT_MESSAGE_OUTDATED =
  "A new version of IronLock is available with fixes and improvements.";

// How often we re-check the gate while the app is open (ms).
// 30 minutes is aggressive enough to catch a mid-session release without
// spamming the backend.
const RECHECK_INTERVAL_MS = 30 * 60 * 1000;

export function VersionGate() {
  const [gate, setGate] = useState<VersionGateResponse | null>(null);
  // "outdated" (soft) prompts can be dismissed for the current session.
  const dismissedRef = useRef(false);
  const lastCheckedRef = useRef(0);

  const check = useCallback(async () => {
    // Throttle: never fire more than once per 30s regardless of trigger.
    const now = Date.now();
    if (now - lastCheckedRef.current < 30_000) return;
    lastCheckedRef.current = now;

    const res = await fetchVersionGate();
    if (!res) return;
    // Only surface when we're actually behind.
    if (res.status === "current") {
      setGate(null);
      return;
    }
    // If the user already dismissed a soft prompt this session, don't
    // re-open it for outdated (but ALWAYS re-open for blocked — the backend
    // upgraded from outdated to blocked mid-session).
    if (res.status === "outdated" && dismissedRef.current) return;
    setGate(res);
    mixpanel.track("version_gate_shown", {
      status: res.status,
      current: res.current_version,
      min: res.min_version,
      latest: res.latest_version,
    });
  }, []);

  // Cold-start check + interval refresh + foreground resume refresh.
  useEffect(() => {
    void check();
    const interval = setInterval(() => { void check(); }, RECHECK_INTERVAL_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") { void check(); }
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [check]);

  // Hardware back-button: for BLOCKED, always swallow (no escape). For
  // outdated, allow the OS default back behaviour to close the modal.
  useEffect(() => {
    if (!gate || gate.status !== "blocked") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [gate]);

  const onUpdate = useCallback(async () => {
    if (!gate) return;
    const url = gate.update_url;
    mixpanel.track("version_gate_update_tapped", {
      status: gate.status,
      current: gate.current_version,
    });
    if (!url) {
      Alert.alert("Update unavailable", "Please check the Play Store manually.");
      return;
    }
    try {
      // Android: prefer market:// deeplink for in-app Play Store handoff.
      if (Platform.OS === "android" && url.includes("play.google.com")) {
        const marketUrl = url.replace(
          /https?:\/\/play\.google\.com\/store\/apps\/details\?/,
          "market://details?",
        );
        const canMarket = await Linking.canOpenURL(marketUrl);
        if (canMarket) {
          await Linking.openURL(marketUrl);
          return;
        }
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert("Couldn't open store", "Please update from the Play Store manually.");
    }
  }, [gate]);

  const onLater = useCallback(() => {
    if (!gate || gate.status !== "outdated") return;
    dismissedRef.current = true;
    setGate(null);
    mixpanel.track("version_gate_dismissed_soft", {
      current: gate.current_version,
      latest: gate.latest_version,
    });
  }, [gate]);

  const onCloseApp = useCallback(() => {
    if (!gate) return;
    mixpanel.track("version_gate_close_app_tapped", { current: gate.current_version });
    if (Platform.OS === "android") {
      try { BackHandler.exitApp(); } catch { /* noop */ }
    } else {
      // iOS doesn't allow programmatic exit — show guidance instead.
      Alert.alert(
        "Please close IronLock",
        "Swipe up and away to close the app, then reopen after updating.",
      );
    }
  }, [gate]);

  if (!gate) return null;

  const isBlocked = gate.status === "blocked";
  const title = isBlocked ? "Update Required" : "Update Available";
  const message = gate.message || (isBlocked ? DEFAULT_MESSAGE_BLOCKED : DEFAULT_MESSAGE_OUTDATED);

  return (
    <Modal
      visible={true}
      transparent
      animationType="fade"
      onRequestClose={isBlocked ? () => {} : onLater}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons
              name={isBlocked ? "warning" : "arrow-up-circle"}
              size={28}
              color={colors.brand}
            />
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <Text style={styles.versionLine}>
            Your version: {gate.current_version}   ·   Latest: {gate.latest_version}
          </Text>

          <Pressable
            style={styles.primaryBtn}
            onPress={onUpdate}
            testID="version-gate-update"
          >
            <Text style={styles.primaryBtnText}>Update Now</Text>
          </Pressable>

          {isBlocked ? (
            <Pressable
              style={styles.secondaryBtn}
              onPress={onCloseApp}
              testID="version-gate-close"
            >
              <Text style={styles.secondaryBtnText}>Close app</Text>
            </Pressable>
          ) : (
            <Pressable
              style={styles.secondaryBtn}
              onPress={onLater}
              testID="version-gate-later"
            >
              <Text style={styles.secondaryBtnText}>Later</Text>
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
    backgroundColor: "rgba(0,0,0,0.85)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    alignItems: "center",
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.md,
  },
  title: {
    ...typography.h2,
    color: colors.textPrimary,
    marginBottom: space.sm,
    textAlign: "center",
  },
  message: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: space.md,
    lineHeight: 22,
  },
  versionLine: {
    ...typography.caption,
    color: colors.textTertiary,
    fontFamily: "monospace",
    marginBottom: space.lg,
    textAlign: "center",
  },
  primaryBtn: {
    width: "100%",
    backgroundColor: colors.brand,
    paddingVertical: 14,
    borderRadius: radii.pill,
    alignItems: "center",
    marginBottom: space.sm,
  },
  primaryBtnText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  secondaryBtn: {
    width: "100%",
    paddingVertical: 12,
    borderRadius: radii.pill,
    alignItems: "center",
  },
  secondaryBtnText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: "500",
  },
});
