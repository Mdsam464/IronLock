import { useEffect, useState, useRef, useCallback } from "react";
import { View, Text, StyleSheet, AppState, Pressable, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api, LockStatus } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { formatCountdown } from "@/src/lib/time";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { mixpanel } from "@/src/lib/mixpanel";
import { maybeRequestRating } from "@/src/lib/rating";
import { useInterstitialAd } from "@/src/ads/useInterstitialAd";

export default function LockActive() {
  const router = useRouter();
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [quote, setQuote] = useState("");
  const [tick, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Interstitial ad — shown for FREE users only, once the lock session
  // completes (natural break point, no interruption to focus work).
  // Preloaded on mount so it's ready to display the moment the timer
  // hits 0. Premium & trial users are exempt (see check below).
  const interstitial = useInterstitialAd();
  // Ref-guard so a fast poll cadence doesn't try to show two ads back-to-back.
  const shownRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const id = await getOrCreateDeviceId();
      const s = await api.lockStatus(id);
      setStatus(s);
      if (!(s as any).active) {
        // lock expired — disengage native enforcement before routing away
        if (NATIVE_AVAILABLE) {
          try {
            await native.setLockActive(false, 0);
          } catch {}
        }

        // ---- Win moment: lock session completed ----
        // Fetch fresh stats and consider firing the rating soft-prompt.
        // Trigger points: 1st completed session, 3rd, and every 7-day streak.
        // Runs BEFORE navigation so the prompt renders on the dashboard.
        try {
          const stats = await api.stats(id);
          const done = stats?.sessions_completed ?? 0;
          const streak = (stats as any)?.current_streak_days ?? 0;
          mixpanel.track("lock_completed", {
            sessions_completed: done,
            streak_days: streak,
          });
          let trigger: string | null = null;
          if (done === 3) trigger = "lock_completed_3rd";
          else if (done === 1) trigger = "lock_completed_1st";
          else if (streak > 0 && streak % 7 === 0) trigger = `streak_${streak}d`;
          if (trigger) {
            // Delay so the natural /(tabs) navigation renders first;
            // the Alert then appears on top of the celebratory dashboard.
            setTimeout(() => { void maybeRequestRating(trigger!); }, 900);
          }
        } catch { /* stats unavailable — skip rating */ }

        // ---- Interstitial ad (free users only) ----
        // Show BEFORE routing so it feels like a natural transition.
        // Premium & trial users are entirely exempt — the whole point of
        // upgrading is an ad-free experience. Cooldown-capped internally
        // to at most 1 interstitial per 3 min so a rapid re-lock loop
        // can't spam the user.
        if (!shownRef.current) {
          shownRef.current = true;
          let showedAd = false;
          try {
            const prem = await api.premiumStatus(id);
            // Skip ad for anyone with active premium OR active trial —
            // both categories paid (or were granted) the ad-free tier.
            if (!prem.active) {
              const res = await interstitial.show("lock_session_ended");
              showedAd = res === "shown";
            }
          } catch { /* premium check failed → err on caution, no ad */ }
          // Small buffer so the ad's OPENED animation doesn't clash
          // with the router transition.
          if (showedAd) await new Promise((r) => setTimeout(r, 250));
        }

        router.replace("/(tabs)");
      }
    } catch {}
  }, [router, interstitial]);

  const fetchQuote = useCallback(async () => {
    try {
      const q = await api.randomQuote();
      setQuote(q.quote || "");
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
    fetchQuote();
    // Preload interstitial in the background so it's ready to fire the
    // moment the timer hits zero (no perceptible network wait on the
    // celebratory transition). Free users only — premium/trial users
    // skip the ad entirely inside `refresh()`, but the preload cost is
    // negligible if `initializeAds()` short-circuits on active premium.
    interstitial.reload();
    // every 30s re-sync with server (avoids clock drift)
    const syncInterval = setInterval(refresh, 30000);
    // every 60s rotate the quote
    const quoteInterval = setInterval(fetchQuote, 60000);
    // local 1s tick for countdown smooth display
    intervalRef.current = setInterval(() => setTick((t) => t + 1), 1000);

    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });

    return () => {
      clearInterval(syncInterval);
      clearInterval(quoteInterval);
      if (intervalRef.current) clearInterval(intervalRef.current);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, fetchQuote]);

  const active = status && (status as any).active;
  let remaining = 0;
  let total = 0;
  if (active) {
    const s = status as Extract<LockStatus, { active: true }>;
    remaining = Math.max(0, s.remaining_seconds - tick);
    total = s.duration_seconds;
  }
  const pct = total > 0 ? (1 - remaining / total) * 100 : 0;

  const tryExit = () => {
    Alert.alert(
      "The Vault is Sealed",
      "You committed to this lock. The timer cannot be reduced. Stay the course.",
      [{ text: "I understand" }],
    );
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {/* Subtle background grid */}
        <View style={styles.gridBg} pointerEvents="none">
          {Array.from({ length: 12 }).map((_, i) => (
            <View key={`h${i}`} style={[styles.gridLine, { top: `${i * 9}%` }]} />
          ))}
        </View>

        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandDot} />
            <Text style={styles.brand}>IRONLOCK · ACTIVE</Text>
          </View>
          <Pressable onPress={tryExit} hitSlop={12} testID="lock-active-exit-attempt">
            <Ionicons name="lock-closed" size={20} color={colors.brand} />
          </Pressable>
        </View>

        <View style={styles.content}>
          <Text style={styles.label} testID="active-lock-label">TIME REMAINING</Text>
          <Text style={styles.timer} testID="active-lock-timer">
            {formatCountdown(remaining)}
          </Text>

          {/* Progress bar */}
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
          <Text style={styles.progressLabel}>
            {Math.floor(pct)}% complete · server-synced
          </Text>

          {/* Quote */}
          <View style={styles.quoteBox}>
            <Text style={styles.quote} testID="active-lock-quote">
              {quote || "Stay the course. The lock holds. So do you."}
            </Text>
          </View>

          {active && (status as any).categories?.length > 0 && (
            <View style={styles.metaBlock}>
              <Text style={styles.metaLabel}>BLOCKED CATEGORIES</Text>
              <Text style={styles.metaValue}>
                {(status as any).categories.map((c: string) =>
                  c.replace("_", " ").toUpperCase()
                ).join(" · ")}
              </Text>
            </View>
          )}

          {/* Safe Browser access \u2014 always available during a lock so the user
              can reach legitimate sites (banking, work, docs) without breaking
              the lock. */}
          <Pressable
            onPress={() => router.push("/safe-browser")}
            style={styles.safeBrowserBtn}
            testID="lock-active-open-safe-browser"
          >
            <Ionicons name="shield-checkmark" size={18} color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Text style={styles.safeBrowserTitle}>Open Safe Browser</Text>
              <Text style={styles.safeBrowserSubtitle}>
                Browse non-harmful sites without breaking the lock
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
          </Pressable>
        </View>

        <View style={styles.footer}>
          <Ionicons name="shield-checkmark" size={14} color={colors.safe} />
          <Text style={styles.footerText}>
            VAULT SEALED · CLOCK TAMPERING DETECTED → IGNORED
          </Text>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  gridBg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.3 },
  gridLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: colors.brandSoft },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandDot: { width: 8, height: 8, backgroundColor: colors.brand, borderRadius: 4 },
  brand: { ...typography.label, color: colors.brand, letterSpacing: 2.5 },
  content: { flex: 1, paddingHorizontal: space.lg, justifyContent: "center", alignItems: "center" },
  label: { ...typography.label, color: colors.textSecondary, marginBottom: space.md },
  timer: {
    fontFamily: "monospace",
    fontSize: 56,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: -2,
    marginBottom: space.lg,
  },
  progressTrack: {
    width: "100%",
    height: 4,
    backgroundColor: colors.surfaceElevated,
    overflow: "hidden",
    borderRadius: 2,
  },
  progressFill: { height: "100%", backgroundColor: colors.brand },
  progressLabel: { ...typography.caption, color: colors.textTertiary, marginTop: space.sm, marginBottom: space.xl, fontFamily: "monospace" },
  quoteBox: {
    borderLeftWidth: 2,
    borderLeftColor: colors.brand,
    paddingLeft: space.md,
    marginTop: space.lg,
    maxWidth: "92%",
  },
  quote: { color: colors.textPrimary, fontSize: 17, fontStyle: "italic", lineHeight: 26 },
  metaBlock: { marginTop: space.xl, alignItems: "center" },
  metaLabel: { ...typography.label, color: colors.textTertiary, fontSize: 9, marginBottom: 6 },
  metaValue: { color: colors.textSecondary, fontSize: 11, letterSpacing: 1.5, textAlign: "center" },
  safeBrowserBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderActive,
    borderRadius: radii.pill,
    paddingVertical: 14,
    paddingHorizontal: space.md,
    marginTop: space.xl,
    width: "100%",
    maxWidth: 360,
  },
  safeBrowserTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  safeBrowserSubtitle: {
    color: colors.textTertiary,
    fontSize: 11,
    marginTop: 2,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerText: { ...typography.caption, color: colors.safe, fontSize: 10, letterSpacing: 1, fontFamily: "monospace" },
});
