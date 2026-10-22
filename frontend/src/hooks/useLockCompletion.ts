import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "expo-router";
import { useInterstitialAd } from "@/src/ads/useInterstitialAd";
import { api } from "@/src/lib/api";
import { mixpanel } from "@/src/lib/mixpanel";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { maybeRequestRating } from "@/src/lib/rating";

const finishedSessions = new Set<string>();

/** Preserve the existing end-of-lock effects, but only once for a real completion. */
export function useLockCompletion() {
  const router = useRouter();
  const interstitial = useInterstitialAd();
  const ad = useRef(interstitial);
  ad.current = interstitial;
  const handled = useRef(false);
  useEffect(() => { ad.current.reload(); }, []);
  return useCallback(async (id: string, completed: boolean, sessionId?: string) => {
    if (handled.current) return;
    handled.current = true;
    if (completed && sessionId) {
      const key = `${id}:${sessionId}`;
      if (finishedSessions.has(key)) return;
      finishedSessions.add(key);
    }
    if (NATIVE_AVAILABLE) { try { await native.setLockActive(false, 0); } catch { /* native expiry is independent */ } }
    if (completed) {
      try {
        const stats = await api.stats(id);
        const done = stats.sessions_completed ?? 0;
        const streak = (stats as typeof stats & { current_streak_days?: number }).current_streak_days ?? 0;
        mixpanel.track("lock_completed", { sessions_completed: done, streak_days: streak });
        const trigger = done === 3 ? "lock_completed_3rd" : done === 1 ? "lock_completed_1st" : streak > 0 && streak % 7 === 0 ? `streak_${streak}d` : null;
        if (trigger) setTimeout(() => { void maybeRequestRating(trigger); }, 900);
      } catch { /* stats unavailable — skip rating */ }
      try {
        const premium = await api.premiumStatus(id);
        if (!premium.active) {
          const result = await ad.current.show("lock_session_ended");
          if (result === "shown") await new Promise(resolve => setTimeout(resolve, 250));
        }
      } catch { /* premium check failed: don't risk showing an ad to a subscriber */ }
    }
    router.replace("/(tabs)");
  }, [router]);
}