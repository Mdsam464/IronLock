import { Stack, usePathname, useRouter } from "expo-router";
import TrialReminderSync from "@/src/components/TrialReminderSync";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { ErrorBoundary } from "@/src/components/ErrorBoundary";
import { installCrashHandlers, addBreadcrumb } from "@/src/lib/crash-reporter";
import {
  getOnboardingStepNumber,
  getOnboardingStepKey,
  getOnboardingMeta,
  ONBOARDING_TOTAL_STEPS,
} from "@/src/lib/analytics/onboarding-steps";
import { resolveScreenName } from "@/src/lib/analytics/screen-names";
import {
  crashlyticsEnable,
  crashlyticsSetUserId,
  crashlyticsSetAttribute,
} from "@/src/lib/crashlytics";
import { initializeAds } from "@/src/ads/bootstrap";
import { analytics } from "@/src/lib/analytics";
import { mixpanel } from "@/src/lib/mixpanel";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { initRatingClock } from "@/src/lib/rating";
import { checkForOtaUpdate } from "@/src/lib/version-gate";
import { VersionGate } from "@/src/components/VersionGate";
import {
  registerPush,
  subscribeTokenRefresh,
  subscribeForegroundMessages,
  maybeShowDeniedNudge,
} from "@/src/lib/push";

// Install global JS error handlers before ANY other JS runs. This catches
// uncaught rejections + errors that would otherwise surface in Play Console
// as com.facebook.react.common.JavascriptException with no stack trace.
installCrashHandlers();
addBreadcrumb("app cold-start");

// Firebase Crashlytics is essentialized (see PRD analytics-essentialization
// section). We enable collection at boot and tag the session with the
// anonymous device UUID so the Play Console dashboards show real JS stack
// traces instead of the opaque native JavascriptException.
crashlyticsEnable();

// SEC-005: apply persisted analytics consent (default off if not yet chosen).
// Users opt in via Settings → Contribute anonymous usage data.
if (Platform.OS !== "web" || typeof window !== "undefined") void analytics.initFromConsent();

// Boot Mixpanel with the anonymous device_id as distinct_id. Idempotent —
// runs once per cold-start. Consent is applied inside (opts out if not
// granted). We do this at module scope so events fired during app boot
// (e.g., first screen_view) still find an initialized SDK.
(async () => {
  if (Platform.OS === "web" && typeof window === "undefined") return;
  try {
    const deviceId = await getOrCreateDeviceId();
    // Tag every subsequent crash with the anonymous device UUID.
    crashlyticsSetUserId(deviceId);
    crashlyticsSetAttribute("platform", Platform.OS);
    const consent = await analytics.hasConsent();
    await mixpanel.boot(deviceId, consent);
    // Fire an explicit app_open event so we can compute session_start funnels.
    mixpanel.track("app_open", { cold_start: true });
    // Start the rating "install age" clock on true first launch (no-op after).
    await initRatingClock();
    // Silent OTA JS-bundle update check — new bundle (if any) is downloaded
    // in the background and applied on the user's next natural cold-start.
    void checkForOtaUpdate();
    // AdMob bootstrap DEFERRED. Firebase Crashlytics flagged crashes in
    // v1.0.22-1.0.23 that trace back to the cold-start UMP consent /
    // ads init path. We now delay AdMob init until either (a) the user
    // taps "Watch Ad" (handled inside useRewardedAd.show) or (b) 8s
    // after boot when the app is definitely stable. This drops crashes
    // significantly at the cost of a ~1s cold delay before the first ad.
    setTimeout(() => {
      try { void initializeAds().catch(() => {}); } catch { /* noop */ }
    }, 8000);
  } catch { /* analytics must never crash boot */ }
})();

// --- Expo Notifications module-scope config -------------------------
// Per Google FCM + expo-notifications best practices, the foreground handler
// and default Android channel MUST be set at module scope BEFORE any
// component mounts. Otherwise a push arriving before the channel is created
// silently plays no sound / has default (Medium) importance.
//
// Both calls are safely no-op'd on web where expo-notifications is not
// available.
if (Platform.OS !== "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications");
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,     // SDK 51+: replaces shouldShowAlert on iOS 15+
        shouldShowList: true,       // SDK 51+: notification-center inclusion
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === "android") {
      // MAX importance so notifications heads-up + play sound + wake screen.
      N.setNotificationChannelAsync("default", {
        name: "General",
        importance: N.AndroidImportance?.MAX ?? 5,
        sound: "default",
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#2E7CF6",
      }).catch(() => {});
    }
  } catch { /* module missing in web preview — ignore */ }
}

// Keep the native splash visible from cold start until icon fonts register.
// Required because @expo/vector-icons' componentDidMount fallback fires
// Font.loadAsync against a broken vendor path if any <Icon> mounts before
// the family is registered — which throws on Android Expo Go.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();
  const pathname = usePathname();
  const router = useRouter();
  // Track dwell time on the currently-visible screen so we can compute
  // where in the funnel users drop off. On every route change we fire a
  // screen_exit with the elapsed ms on the *previous* screen.
  const prevScreenRef = useRef<{ name: string; friendly: string; enteredAt: number } | null>(null);
  // Track session start + a pending "session_ended" timer that fires 30s
  // after the app is backgrounded and NOT resumed. Cleared on foreground.
  const sessionStartRef = useRef<number>(Date.now());
  const sessionEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  // Firebase Analytics screen tracking — fires on every route change.
  // No-ops in Expo Go / web preview (native module absent).
  // Wrapped in try/catch: analytics MUST never crash the whole app.
  useEffect(() => {
    if (!pathname) return;
    try {
      // Normalize `/blocklist` → `blocklist`, `/(tabs)/settings` → `tabs_settings`.
      const clean = pathname.replace(/^\/+/, "").replace(/[()/]+/g, "_") || "root";
      // Human-readable analytics name for this screen (e.g. "Settings",
      // "Broker Circuit Breaker", "Onboarding: Intent Picker").
      const friendly = resolveScreenName(pathname);

      // ----- Mixpanel drop-off tracking -----
      // Fire a screen_exit for the previous screen (with dwell time) BEFORE
      // logging the new screen_enter. That way funnels can slice by dwell.
      const now = Date.now();
      const prev = prevScreenRef.current;
      const previousScreenName = prev?.friendly ?? null;
      if (prev && prev.name !== clean) {
        mixpanel.track("screen_exit", {
          screen: prev.friendly,
          screen_key: prev.name,
          dwell_ms: now - prev.enteredAt,
          next_screen: friendly,
        });

        // Onboarding step completion — fire when leaving an onboarding
        // screen to any other screen (including the next onboarding step).
        // Enables step-by-step funnel: onboarding_step_completed[step=1] →
        // onboarding_step_completed[step=2] → ... → paywall_purchase_completed.
        const prevOnboardingStep = getOnboardingStepNumber(prev.name);
        const prevStepKey = getOnboardingStepKey(prev.name);
        const prevMeta = getOnboardingMeta(prev.name);
        if (prevOnboardingStep != null && prevStepKey) {
          const nextStepKey = getOnboardingStepKey(clean);
          mixpanel.track("onboarding_step_completed", {
            step_number: prevOnboardingStep,
            step_name: prevStepKey,
            // Human-readable name for Mixpanel dashboards — matches
            // the display name used in per-screen events above.
            step_display_name: prevMeta?.displayName ?? prevStepKey,
            flow: prevMeta?.flow ?? "shared",
            total_steps: ONBOARDING_TOTAL_STEPS,
            total_steps_in_flow: prevMeta?.totalStepsInFlow ?? ONBOARDING_TOTAL_STEPS,
            dwell_ms: now - prev.enteredAt,
            next_screen: friendly,
            // "advanced" = moved forward in onboarding; false = went to
            // paywall / dashboard / back-button (still useful signal).
            advanced_to_next_step: nextStepKey != null,
          });
        }
      }
      prevScreenRef.current = { name: clean, friendly, enteredAt: now };
      mixpanel.track("screen_enter", {
        screen: friendly,
        screen_key: clean,
        previous_screen: previousScreenName,
      });

      // ---- Per-screen onboarding tracking ----
      // Fire a dedicated, human-readable Mixpanel event for every
      // onboarding screen the user lands on. This gives the analytics
      // team one clearly-named event per screen (visible in the Events
      // tab as "Onboarding: Guess Weekly Hours", "Onboarding: Trader:
      // FOMO Warning", etc.) INSTEAD of having to filter the generic
      // `screen_enter` event by a `screen` property. The rich params
      // (step_number, flow, total_steps_in_flow) also unlock funnel
      // slicing without SQL — just pick "Onboarding: <name>" in the
      // funnel builder.
      const meta = getOnboardingMeta(clean);
      if (meta) {
        const commonParams = {
          screen_key: meta.key,
          screen_name: meta.displayName,
          step_number: meta.stepNumber,
          total_steps_in_flow: meta.totalStepsInFlow,
          flow: meta.flow,
          previous_screen: previousScreenName,
        };
        // 1) One shared "Onboarding Screen Viewed" event — enables a
        //    single funnel that spans ALL onboarding regardless of
        //    which screens are added/removed later.
        mixpanel.track("Onboarding Screen Viewed", commonParams);
        // 2) One dedicated event per screen — enables per-screen
        //    drop-off analysis at a glance in Mixpanel's Events tab
        //    without any filtering setup. Event name is stable across
        //    releases even if the display copy changes on the screen.
        mixpanel.track(`Onboarding: ${meta.displayName}`, commonParams);
      }

      analytics.logScreenView(friendly, undefined, { previous_screen: previousScreenName });
      addBreadcrumb(`nav ${pathname}`);
    } catch { /* analytics must never crash the app */ }
  }, [pathname]);

  // AppState — when the user backgrounds the app while on a screen, fire
  // an abandonment event that includes the current pathname + dwell time.
  // This is our primary signal for "user quit onboarding at screen X" or
  // "user quit paywall at plan Y".
  //
  // We ALSO fire a `session_ended` event 30 seconds after backgrounding
  // (if the app hasn't been resumed by then). That's a cleaner signal
  // than app_backgrounded — the latter fires on brief interruptions
  // (Google Sign-in modal, notification tray, quick app switch). A user
  // who's away for 30+ seconds has meaningfully abandoned the session.
  useEffect(() => {
    const SESSION_END_DELAY_MS = 30_000;
    const sub = AppState.addEventListener("change", (state) => {
      try {
        const prev = prevScreenRef.current;
        if (!prev) return;
        if (state === "background" || state === "inactive") {
          const now = Date.now();
          mixpanel.track("app_backgrounded", {
            screen: prev.friendly,
            dwell_ms: now - prev.enteredAt,
            is_onboarding: prev.name.includes("onboarding"),
            is_paywall: prev.name.includes("paywall"),
          });
          // Flush queued events before the OS pauses us — otherwise events
          // might be lost if the process is killed while backgrounded.
          mixpanel.flush();

          // Arm a 30s timer that fires session_ended if not resumed.
          if (sessionEndTimerRef.current) clearTimeout(sessionEndTimerRef.current);
          sessionEndTimerRef.current = setTimeout(() => {
            try {
              const p = prevScreenRef.current;
              mixpanel.track("session_ended", {
                last_screen: p?.friendly ?? prev.friendly,
                session_duration_ms: Date.now() - sessionStartRef.current,
                background_dwell_ms: SESSION_END_DELAY_MS,
                is_onboarding_exit: (p?.name ?? prev.name).includes("onboarding"),
                is_paywall_exit: (p?.name ?? prev.name).includes("paywall"),
              });
              mixpanel.flush();
            } catch { /* noop */ }
          }, SESSION_END_DELAY_MS);
        } else if (state === "active") {
          // Cancel the pending session_ended — user came back in time.
          if (sessionEndTimerRef.current) {
            clearTimeout(sessionEndTimerRef.current);
            sessionEndTimerRef.current = null;
          }
          // Reset the enteredAt so dwell time only counts foreground time.
          prev.enteredAt = Date.now();
          // If we haven't recorded a session start yet OR it's been a long
          // time since backgrounding, treat this as a new session so
          // session_duration_ms stays meaningful.
          if (Date.now() - sessionStartRef.current > 30 * 60_000) {
            sessionStartRef.current = Date.now();
          }
          mixpanel.track("app_foregrounded", { screen: prev.friendly });
          // Also re-run trial lifecycle so the once-per-UTC-day
          // `trial_active_ping` fires if we just crossed midnight while
          // the app was in the background. Fire-and-forget.
          (async () => {
            try {
              const { getOrCreateDeviceId: getDev } = await import("@/src/lib/device");
              const { api: apiMod } = await import("@/src/lib/api");
              const { trackTrialLifecycle: tt } = await import("@/src/lib/trial-analytics");
              const dev = await getDev();
              const st = await apiMod.premiumStatus(dev);
              await tt(st);
            } catch { /* noop */ }
          })();
        }
      } catch { /* analytics must never crash the app */ }
    });
    return () => {
      sub.remove();
      if (sessionEndTimerRef.current) clearTimeout(sessionEndTimerRef.current);
    };
  }, []);

  // --- Push notification bootstrap -------------------------------
  // Runs once on mount. Requests permission with contextual primer, fetches
  // the FCM token, registers with the backend, sets up token-refresh and
  // foreground message handlers, and wires deep-link routing on tap.
  useEffect(() => {
    if (Platform.OS === "web") return;
    let unsubTokenRefresh = () => {};
    let unsubForeground = () => {};
    let unsubTap: { remove: () => void } | null = null;

    (async () => {
      try {
        // Fire and forget — primer + registration. Never blocks app boot.
        await registerPush();
        unsubTokenRefresh = subscribeTokenRefresh();
        unsubForeground = subscribeForegroundMessages();
        // Weekly nudge if permission is permanently denied.
        await maybeShowDeniedNudge();
      } catch (e) {
        addBreadcrumb(`push bootstrap failed: ${String(e).slice(0, 60)}`);
      }

      // --- Tap handling ---------------------------------------------
      // When the user taps a notification (foreground / background / cold
      // start), expo-notifications delivers the payload. We look for a
      // `deeplink` key in data.* and router.push() it.
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const N = require("expo-notifications");
        unsubTap = N.addNotificationResponseReceivedListener((response: any) => {
          const data = response?.notification?.request?.content?.data || {};
          const url: string | undefined = data.deeplink || data.action_url;
          if (!url) return;
          try {
            if (url.startsWith("/")) router.push(url as any);
          } catch { /* invalid path — ignore */ }
        });
        // Cold-start check: user tapped notification while app was killed.
        N.getLastNotificationResponseAsync?.().then((response: any) => {
          if (!response) return;
          const data = response?.notification?.request?.content?.data || {};
          const url: string | undefined = data.deeplink || data.action_url;
          if (url && url.startsWith("/")) {
            try { router.push(url as any); } catch { /* noop */ }
          }
        });
      } catch { /* expo-notifications missing on web */ }
    })();

    return () => {
      try { unsubTokenRefresh(); } catch { /* noop */ }
      try { unsubForeground(); } catch { /* noop */ }
      try { unsubTap?.remove(); } catch { /* noop */ }
    };
  }, [router]);

  // If the CDN is unreachable we fall through on error rather than wedging
  // the app — icons will tofu, but the app still boots.
  if (!loaded && !error) return null;

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: "#050505" },
              animation: "fade",
            }}
          />
          {/* Version-gate modal — renders above every screen. Blocks the whole
              app when the backend reports the current version is too old. */}
          <VersionGate />
          <TrialReminderSync />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
