// Onboarding state persisted to AsyncStorage so users don't re-onboard on relaunch.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import type { Setup } from "@/src/lib/setup-model";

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
  setup?: Setup;
  setupDraft?: Setup;
  draftStep?: number;
  premiumPage?: number;
  premiumPlan?: "annual" | "monthly";
  premiumChoice?: "free" | "trial" | "paid";
  firstLockSessionId?: string;
  focusSession?: { goal: "study" | "productivity" | "adult"; endsAt: number; breakMinutes: number };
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

let writeQueue: Promise<void> = Promise.resolve();
export function saveOnboarding(patch: Partial<OnboardingState>): Promise<void> {
  // Serialize writes so rapid goal/step changes cannot overwrite one another.
  const write = writeQueue.catch(() => {}).then(async () => {
    const cur = await loadOnboarding();
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...cur, ...patch }));
  });
  writeQueue = write;
  return write;
}

export async function markCompleted(): Promise<void> {
  await saveOnboarding({ completed: true });
}

/**
 * End onboarding early — grant the 30-day full-access trial and route
 * the user straight to the Vault. Used by BOTH the "SKIP" button on any
 * onboarding screen AND by the natural completion path.
 *
 * The trial is idempotent server-side: users who already have any
 * entitlement (trial or paid) get their existing row back untouched.
 * That means calling this from Skip (no intent picked yet) OR from
 * a completed flow (intent already picked, trial already granted) is
 * always safe.
 */
export async function skipToPaywall(
  router: { replace: (href: string) => void },
): Promise<void> {
  try { await markCompleted(); } catch { /* proceed even if storage fails */ }
  // Grant the trial before routing so Vault renders with premium UI on
  // first paint. Best-effort — a failure just leaves the user on free
  // tier, which is safe.
  //
  // ⚠️ HARD GATE: only fire /trial/start on real native Android builds.
  // Web preview / Expo Go / non-android have no valid install_fingerprint,
  // and every browser visit would otherwise insert a fresh trial row that
  // pollutes the admin dashboard's `trials_active` count on every publish.
  // The trial anti-abuse fingerprint is meaningless without a real Android
  // install, so skip the API call entirely off-native.
  try {
    // Dynamic imports avoid a circular dep at module-load time
    // (api → device → onboarding-store).
    const { NATIVE_AVAILABLE } = await import("@/src/lib/native-bridge");
    if (!NATIVE_AVAILABLE) {
      // Off-native (web preview, Expo Go) — route without touching the
      // premium_users collection. User will see free-tier which is
      // correct for a preview environment.
      router.replace("/(tabs)");
      return;
    }
    const { api } = await import("@/src/lib/api");
    const { getOrCreateDeviceId } = await import("@/src/lib/device");
    const native = (await import("@/src/lib/native-bridge")).default;
    let fingerprint: string | null = null;
    try {
      fingerprint = await native.getInstallFingerprint();
    } catch { /* leave as null; backend will refuse the insert */ }
    const cur = await loadOnboarding();
    const deviceId = await getOrCreateDeviceId();
    await api.trialStart(deviceId, cur.intent ?? null, fingerprint);
  } catch { /* trial grant is best-effort; failure just means user
                stays on free tier, which is safe. */ }
  // Route directly to the Vault — the paywall detour was removed so
  // users hit the "automatic full access 30-day trial" the moment they
  // finish (or skip) onboarding.
  router.replace("/(tabs)");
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
