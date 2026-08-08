// Rating-nudge orchestration.
//
// Strategy (Option B — two-step soft prompt):
//   1. A "win moment" (lock session completed, 7-day streak, first Nuclear
//      Lock ended) calls `maybeRequestRating("trigger_name")`.
//   2. If eligibility rules pass, we show OUR OWN soft prompt:
//        "How is IronLock working for you?"  [Not great]  [Loving it]
//   3. On "Loving it"  → fire the native store-review modal (expo-store-review)
//      On "Not great"  → open a support email so unhappy users route to us,
//                        NOT to Play Store where they'd leave 1-star reviews.
//
// Eligibility (all must be true):
//   - App installed ≥ 3 days ago (removes fresh installs / bad first-day mood)
//   - Not currently inside a lock session (checked by the caller)
//   - Never asked in the last 60 days
//   - Never asked ≥ 3 lifetime times (Play/App Store also throttle, but be safe)
//   - User has not tapped "Never ask again"
//   - `expo-store-review.hasAction()` returns true (device supports it)
//
// All timestamps stored via `storage` (AsyncStorage).

import { Alert, Linking, Platform } from "react-native";
import { storage } from "@/src/utils/storage";
import { mixpanel } from "@/src/lib/mixpanel";
import { openSupportEmail } from "@/src/lib/support";
import { getOrCreateDeviceId } from "@/src/lib/device";

// Storage keys
const K_FIRST_LAUNCH = "rating_first_launch_ts";
const K_LAST_ASKED = "rating_last_asked_ts";
const K_ASK_COUNT = "rating_ask_count";
const K_NEVER_ASK = "rating_never_ask";
const K_RATED = "rating_completed"; // best-effort: user tapped "Loving it"

const DAYS = 24 * 60 * 60 * 1000;
const MIN_AGE_MS = 3 * DAYS;
const COOLDOWN_MS = 60 * DAYS;
const MAX_LIFETIME_PROMPTS = 3;

// Google Play Store deeplink (Android). On iOS the native modal is always
// self-contained, but we still expose a manual "Rate us" row for the fans.
const ANDROID_PACKAGE = "com.ironlock.app"; // must match app.json android.package
const PLAY_STORE_URL = `market://details?id=${ANDROID_PACKAGE}`;
const PLAY_STORE_URL_WEB = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;

// ---- Bootstrap -------------------------------------------------------

/**
 * Call once from app/_layout.tsx (module scope) so the "install age" clock
 * starts on true first launch, not on the first win moment.
 */
export async function initRatingClock(): Promise<void> {
  try {
    const existing = await storage.getItem(K_FIRST_LAUNCH, 0);
    if (!existing || typeof existing !== "number" || existing <= 0) {
      await storage.setItem(K_FIRST_LAUNCH, Date.now());
    }
  } catch { /* noop */ }
}

// ---- Eligibility -----------------------------------------------------

type Eligibility =
  | { eligible: true }
  | { eligible: false; reason: string };

async function checkEligibility(): Promise<Eligibility> {
  try {
    const never = await storage.getItem(K_NEVER_ASK, false);
    if (never === true) return { eligible: false, reason: "user_opted_out" };

    const rated = await storage.getItem(K_RATED, false);
    if (rated === true) return { eligible: false, reason: "already_rated" };

    const firstLaunch = await storage.getItem(K_FIRST_LAUNCH, 0);
    if (typeof firstLaunch === "number" && firstLaunch > 0) {
      if (Date.now() - firstLaunch < MIN_AGE_MS) {
        return { eligible: false, reason: "install_too_new" };
      }
    } else {
      // First-launch clock wasn't set yet — set it now, but refuse today.
      await storage.setItem(K_FIRST_LAUNCH, Date.now());
      return { eligible: false, reason: "install_too_new" };
    }

    const count = (await storage.getItem(K_ASK_COUNT, 0)) as number;
    if (typeof count === "number" && count >= MAX_LIFETIME_PROMPTS) {
      return { eligible: false, reason: "max_lifetime_prompts" };
    }

    const lastAsked = await storage.getItem(K_LAST_ASKED, 0);
    if (typeof lastAsked === "number" && lastAsked > 0) {
      if (Date.now() - lastAsked < COOLDOWN_MS) {
        return { eligible: false, reason: "cooldown_active" };
      }
    }

    return { eligible: true };
  } catch (e: any) {
    return { eligible: false, reason: `error_${(e?.message || "unknown").slice(0, 40)}` };
  }
}

// ---- Soft prompt (Step 1) --------------------------------------------

async function markAsked(): Promise<void> {
  try {
    const prev = ((await storage.getItem(K_ASK_COUNT, 0)) as number) || 0;
    await storage.setItem(K_ASK_COUNT, prev + 1);
    await storage.setItem(K_LAST_ASKED, Date.now());
  } catch { /* noop */ }
}

/**
 * Show the two-step rating prompt. `trigger` is a machine label like
 * "lock_completed_3rd" or "streak_7d" and is included in every Mixpanel
 * event so you can measure conversion per trigger.
 *
 * Returns true if the soft prompt was actually shown, false if suppressed.
 */
export async function maybeRequestRating(trigger: string): Promise<boolean> {
  const elig = await checkEligibility();
  if (!elig.eligible) {
    mixpanel.track("rating_prompt_suppressed", { trigger, reason: elig.reason });
    return false;
  }

  // Confirm device can actually open a review modal (skip work otherwise)
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StoreReview = require("expo-store-review");
    const isAvailable: boolean = await StoreReview.isAvailableAsync?.().catch(() => false);
    const hasAction: boolean = await StoreReview.hasAction?.().catch(() => false);
    if (!isAvailable || !hasAction) {
      mixpanel.track("rating_prompt_suppressed", { trigger, reason: "store_review_unavailable" });
      return false;
    }
  } catch {
    // Expo Go / web preview — no native module. Silent skip.
    return false;
  }

  await markAsked();
  mixpanel.track("rating_soft_prompt_shown", { trigger });

  Alert.alert(
    "How is IronLock working for you?",
    "Your honest reaction helps us improve — takes 2 seconds.",
    [
      {
        text: "Not great",
        style: "destructive",
        onPress: async () => {
          mixpanel.track("rating_soft_negative", { trigger });
          // Route unhappy users to us, not the store.
          Alert.alert(
            "Sorry to hear that",
            "Would you tell us what went wrong? We read every message and reply personally.",
            [
              {
                text: "Send feedback",
                onPress: async () => {
                  mixpanel.track("rating_feedback_email_opened", { trigger });
                  let deviceId: string | null = null;
                  try { deviceId = await getOrCreateDeviceId(); } catch {}
                  await openSupportEmail({
                    subject: "IronLock — feedback (in-app rating)",
                    body: "Hi IronLock team,\n\nHere's what's not working for me:\n\n",
                    deviceId,
                  });
                },
              },
              { text: "Not now", style: "cancel" },
            ],
            { cancelable: true },
          );
        },
      },
      {
        text: "Loving it",
        onPress: async () => {
          mixpanel.track("rating_soft_positive", { trigger });
          await requestNativeStoreReview(trigger);
        },
      },
    ],
    { cancelable: true, onDismiss: () => mixpanel.track("rating_soft_dismissed", { trigger }) },
  );

  return true;
}

// ---- Native prompt (Step 2) ------------------------------------------

async function requestNativeStoreReview(trigger: string): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StoreReview = require("expo-store-review");
    mixpanel.track("rating_native_prompt_requested", { trigger });
    await StoreReview.requestReview();
    // Optimistic: assume the user rated. Play Store gives us no callback so
    // this is a best-effort suppression flag (throttled anyway by the OS).
    await storage.setItem(K_RATED, true);
    mixpanel.peopleSet({ has_rated_app: true });
  } catch (e: any) {
    mixpanel.track("rating_native_prompt_failed", {
      trigger,
      error: (e?.message || "unknown").slice(0, 60),
    });
  }
}

// ---- Manual "Rate us" row (Settings) ---------------------------------

/**
 * Direct trigger for a "Rate IronLock" row in Settings. This ALWAYS attempts
 * to open the review UI — no eligibility gating — so fans who missed the
 * automatic prompt can still rate. Falls back to the Play Store listing
 * on Android if the in-app modal is throttled.
 */
export async function rateFromSettings(): Promise<void> {
  mixpanel.track("rating_settings_tapped");
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StoreReview = require("expo-store-review");
    const isAvailable: boolean = await StoreReview.isAvailableAsync?.().catch(() => false);
    const hasAction: boolean = await StoreReview.hasAction?.().catch(() => false);
    if (isAvailable && hasAction) {
      await StoreReview.requestReview();
      await storage.setItem(K_RATED, true);
      mixpanel.peopleSet({ has_rated_app: true });
      mixpanel.track("rating_settings_native_shown");
      return;
    }
  } catch { /* fall through to store deeplink */ }

  // Fallback: open Play Store listing directly (Android). On iOS this
  // path is rarely hit because isAvailable is almost always true.
  if (Platform.OS === "android") {
    try {
      const can = await Linking.canOpenURL(PLAY_STORE_URL);
      await Linking.openURL(can ? PLAY_STORE_URL : PLAY_STORE_URL_WEB);
      mixpanel.track("rating_settings_store_opened");
    } catch {
      Alert.alert("Couldn't open Play Store", "Please search 'IronLock' in the Play Store.");
    }
  } else {
    Alert.alert("Rating unavailable", "The in-app rating prompt isn't available right now — please try again later.");
  }
}

// ---- Opt-out / debug --------------------------------------------------

/** Persistently silence all future rating prompts. Wire to a "Don't ask again". */
export async function neverAskAgain(): Promise<void> {
  await storage.setItem(K_NEVER_ASK, true);
  mixpanel.track("rating_never_ask_set");
}

/** Reset all rating counters — useful for QA / debugging. */
export async function resetRatingState(): Promise<void> {
  await storage.removeItem(K_LAST_ASKED);
  await storage.removeItem(K_ASK_COUNT);
  await storage.removeItem(K_NEVER_ASK);
  await storage.removeItem(K_RATED);
  await storage.setItem(K_FIRST_LAUNCH, Date.now() - MIN_AGE_MS - 1000);
}
