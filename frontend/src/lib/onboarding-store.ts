// Onboarding state persisted to AsyncStorage so users don't re-onboard on relaunch.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

const KEY = "ironlock.onboarding.v2";
const SIGNUP_SEEN_KEY = "ironlock.signup_seen.v1";

export type FocusGoal = "school" | "work" | "me" | "family";

// What the user came here to fix. Drives onboarding branching:
//  * "trading"     — skips the productivity-oriented welcome flow;
//                    only the trader stats + Market-Hours CTA are shown.
//  * "productivity"— the classic funnel (welcome → guess-hours → …).
//  * "both"        — trader stats first, then the productivity funnel.
// Persisted so we can also tune CTAs elsewhere in the app (e.g. show
// Market Hours row above JIT lock when intent = "trading").
export type UserIntent = "trading" | "productivity" | "both";

export interface TopApp {
  package: string;
  appName: string;
  totalTimeMs: number;
}

export interface OnboardingState {
  completed: boolean;
  /**
   * True once the user has explicitly chosen the free tier from the
   * paywall (tapped "Continue with free version"). Prevents the boot
   * flow from bouncing them back to the paywall on every cold-start.
   * Premium purchase clears the paywall gate entirely; this flag is
   * only used for anonymous free-tier users.
   */
  dismissedPaywall?: boolean;
  // User guesses
  guessHours: number;
  guessPickups: number;
  // Real data (from UsageStatsManager, or mocked when permission denied)
  realHoursPerDay: number;
  realPickupsPerDay: number;
  longestDayHours: number;
  weeklyBars: number[]; // 7 entries, hours per day (Sun..Sat)
  topApps: TopApp[];
  // User picks
  focusGoal: FocusGoal | null;
  blockedPackages: string[];
  // Which onboarding funnel the user chose. Null until they tap a card
  // on the intent picker (or skip past it).
  intent: UserIntent | null;
}

const defaultState: OnboardingState = {
  completed: false,
  guessHours: 3,
  guessPickups: 60,
  realHoursPerDay: 0,
  realPickupsPerDay: 0,
  longestDayHours: 0,
  weeklyBars: [0, 0, 0, 0, 0, 0, 0],
  topApps: [],
  focusGoal: null,
  blockedPackages: [],
  intent: null,
};

export async function loadOnboarding(): Promise<OnboardingState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return { ...defaultState };
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return { ...defaultState, ...parsed };
  } catch {
    return { ...defaultState };
  }
}

export async function saveOnboarding(patch: Partial<OnboardingState>): Promise<void> {
  const cur = await loadOnboarding();
  const next = { ...cur, ...patch };
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function markCompleted(): Promise<void> {
  await saveOnboarding({ completed: true });
}

/**
 * Skip the rest of onboarding and go straight to the payment screen.
 * Marks onboarding as completed so the boot flow won't re-route the user
 * back into the funnel.
 * Used by the "SKIP" button on every onboarding screen.
 */
export async function skipToPaywall(
  router: { replace: (href: string) => void },
): Promise<void> {
  try { await markCompleted(); } catch { /* proceed even if storage fails */ }
  router.replace("/paywall");
}

export async function resetOnboarding(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
  await AsyncStorage.removeItem(SIGNUP_SEEN_KEY);
}

// -- Signup gate ---------------------------------------------------------
// The skippable Signup screen shows once per install (or until reset).
// `markSignupSeen()` flips the flag whether the user signs in, taps Skip,
// or backs out — we don't want to badger them on every cold-start.
export async function markSignupSeen(): Promise<void> {
  try { await AsyncStorage.setItem(SIGNUP_SEEN_KEY, "1"); } catch { /* noop */ }
}

export async function hasSignupBeenSeen(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(SIGNUP_SEEN_KEY)) === "1"; }
  catch { return false; }
}

// Convenience React hook.
export function useOnboardingState() {
  const [state, setState] = useState<OnboardingState | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadOnboarding()
      .then((s) => { if (!cancelled) setState(s); })
      .catch(() => { if (!cancelled) setState({ ...defaultState }); });
    return () => { cancelled = true; };
  }, []);
  const update = useCallback(async (patch: Partial<OnboardingState>) => {
    try {
      await saveOnboarding(patch);
      setState((s) => (s ? { ...s, ...patch } : s));
    } catch { /* storage errors non-fatal for onboarding */ }
  }, []);
  return { state, update };
}
