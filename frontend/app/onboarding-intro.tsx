import { useCallback } from "react";
import { useRouter } from "expo-router";

import IronLockOnboarding from "@/src/screens/IronLockOnboarding";
import { markCompleted, saveOnboarding } from "@/src/lib/onboarding-store";

/**
 * First-launch experience. Renders the self-contained IronLock trader
 * onboarding funnel and, on completion or skip, marks onboarding done and
 * hands off to the welcome/auth entry screen.
 */
export default function OnboardingIntro() {
  const router = useRouter();

  const complete = useCallback(async () => {
    // This funnel is entirely trader-focused, so record the trading intent
    // that drives the Market-Hours CTA elsewhere in the app.
    try { await saveOnboarding({ intent: "trading" }); } catch {}
    try { await markCompleted(); } catch {}
    router.replace("/welcome-intro");
  }, [router]);

  return (
    <IronLockOnboarding
      onComplete={complete}
      onTradingIntentSelected={() => { void saveOnboarding({ intent: "trading" }); }}
    />
  );
}
