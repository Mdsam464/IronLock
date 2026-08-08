// IronLock push notifications — Firebase Cloud Messaging (FCM) wrapper.
//
// WHY THIS EXISTS
//   Coordinates:
//     * Notification permission (Android 13+ POST_NOTIFICATIONS runtime)
//     * FCM device-token retrieval (via @react-native-firebase/messaging)
//     * Backend registration (POST /api/push/register)
//     * Foreground-display bridge (RNFirebase delivers the raw payload,
//       expo-notifications actually renders the alert on Android)
//     * Local scheduling for lock-reminder countdowns
//     * Token-refresh listener (FCM tokens rotate occasionally)
//
// INVARIANTS
//   * Every native call is Platform.OS-guarded so the web preview / Expo Go
//     never crashes.
//   * `registerPush()` is idempotent — safe to call on every app boot; the
//     backend upserts.
//   * `ensurePermission()` uses a friendly primer BEFORE the OS dialog.
//     Higher opt-in rate; also what Google recommends.
//   * All failures are swallowed with warnings — a push glitch must NEVER
//     brick a real user-facing flow.

import { Alert, Linking, Platform } from "react-native";
import * as Device from "expo-device";
import { storage } from "@/src/utils/storage";
import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { getOrCreateDeviceId } from "@/src/lib/device";

const PRIMER_SHOWN_KEY = "ironlock_push_primer_v1";
const PUSH_NUDGE_AT_KEY = "ironlock_push_nudge_at";
const NUDGE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 1 week

// --- Lazy native module loaders --------------------------------------
// These MUST be lazy — RNFirebase throws on web and in Expo Go where the
// native module is absent. Loading eagerly at module scope would crash the
// entire JS bundle.
let _messaging: any = null;
let _notifications: any = null;

function loadMessaging(): any | null {
  if (_messaging !== null) return _messaging;
  if (Platform.OS === "web") { _messaging = false; return null; }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@react-native-firebase/messaging").default;
    _messaging = m;
    return m;
  } catch {
    _messaging = false;
    return null;
  }
}

function loadNotifications(): any | null {
  if (_notifications !== null) return _notifications;
  if (Platform.OS === "web") { _notifications = false; return null; }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const n = require("expo-notifications");
    _notifications = n;
    return n;
  } catch {
    _notifications = false;
    return null;
  }
}

/** True if the RNFirebase messaging native module is present. */
export function isPushAvailable(): boolean {
  return !!loadMessaging();
}

// --- Permission handling --------------------------------------------
export type PermissionState = "granted" | "denied" | "undetermined" | "unavailable";

/**
 * Get current OS-level notification permission. Never throws.
 */
export async function getPermissionState(): Promise<PermissionState> {
  const N = loadNotifications();
  if (!N) return "unavailable";
  try {
    const r = await N.getPermissionsAsync();
    if (r.status === "granted") return "granted";
    if (r.status === "denied") return "denied";
    return "undetermined";
  } catch {
    return "unavailable";
  }
}

/**
 * Show a friendly primer Alert BEFORE triggering the OS dialog. Best
 * practice — users are far more likely to opt in when the ask is contextual.
 * If the primer was already shown once (persisted), we skip straight to the
 * OS dialog so we don't nag on every boot.
 */
export async function ensurePermission(options?: {
  /** Force showing the primer even if it was shown before. */
  force?: boolean;
}): Promise<PermissionState> {
  const N = loadNotifications();
  if (!N) return "unavailable";

  const current = await getPermissionState();
  if (current === "granted") return "granted";

  // If the user permanently denied (canAskAgain=false), we cannot re-prompt.
  // Send them to Settings via a Linking.openSettings() dialog.
  try {
    const cur = await N.getPermissionsAsync();
    if (cur.status === "denied" && cur.canAskAgain === false) {
      showOpenSettingsNudge();
      return "denied";
    }
  } catch { /* fall through */ }

  const primerShown = await storage.getItem(PRIMER_SHOWN_KEY, "");
  if (!options?.force && primerShown !== "true") {
    // First-time flow: show primer, then request.
    const accepted = await new Promise<boolean>((resolve) => {
      Alert.alert(
        "Stay on track with IronLock",
        "Turn on notifications to get quiet nudges when a lock starts or ends, streak milestones, and important billing reminders. You can silence any category later in Settings.",
        [
          { text: "Not now", style: "cancel", onPress: () => resolve(false) },
          { text: "Enable", style: "default", onPress: () => resolve(true) },
        ],
        { cancelable: false },
      );
    });
    await storage.setItem(PRIMER_SHOWN_KEY, "true");
    if (!accepted) {
      analytics.logEvent("push_primer_declined");
      return "denied";
    }
    analytics.logEvent("push_primer_accepted");
  }

  // Actually trigger the OS runtime prompt.
  try {
    const r = await N.requestPermissionsAsync();
    const granted = r.status === "granted";
    analytics.logEvent(granted ? "push_permission_granted" : "push_permission_denied");
    return granted ? "granted" : "denied";
  } catch (e) {
    console.warn("[push] requestPermissionsAsync failed:", e);
    return "denied";
  }
}

function showOpenSettingsNudge(): void {
  Alert.alert(
    "Notifications are off",
    "Open Settings → Notifications → IronLock to turn them on. This lets us send lock reminders and streak nudges.",
    [
      { text: "Not now", style: "cancel" },
      {
        text: "Open Settings",
        onPress: () => {
          try { Linking.openSettings(); } catch { /* noop */ }
        },
      },
    ],
  );
}

/**
 * Weekly nudge for users whose permission is denied AND `canAskAgain=false`.
 * Only actually shows the dialog once per NUDGE_INTERVAL_MS. Safe to call
 * on every app boot.
 */
export async function maybeShowDeniedNudge(): Promise<void> {
  const N = loadNotifications();
  if (!N) return;
  try {
    const cur = await N.getPermissionsAsync();
    if (cur.status !== "denied" || cur.canAskAgain) return;
    const last = await storage.getItem(PUSH_NUDGE_AT_KEY, "");
    const lastTs = last ? Number(last) : 0;
    if (lastTs && Date.now() - lastTs < NUDGE_INTERVAL_MS) return;
    await storage.setItem(PUSH_NUDGE_AT_KEY, String(Date.now()));
    showOpenSettingsNudge();
  } catch { /* noop */ }
}

// --- Token retrieval + backend registration --------------------------
export type RegisterResult = {
  ok: boolean;
  token?: string;
  topicsSubscribed?: string[];
  reason?: string;
};

/**
 * The full "get token → send to backend" round trip. Call:
 *   * On app boot (after permissions granted)
 *   * From an in-app "Enable notifications" button (Settings)
 * The backend upserts by device_id, so calling multiple times is safe.
 *
 * On simulator / Expo Go / iOS without APNs entitlement, this returns
 * `{ok: false, reason: ...}` instead of throwing.
 */
export async function registerPush(): Promise<RegisterResult> {
  const M = loadMessaging();
  if (!M) return { ok: false, reason: "unavailable_in_preview" };

  // Real physical device check — emulators without Google Play services
  // can't receive FCM messages anyway.
  if (!Device.isDevice) {
    return { ok: false, reason: "not_a_physical_device" };
  }

  const perm = await ensurePermission();
  if (perm !== "granted") {
    return { ok: false, reason: `permission_${perm}` };
  }

  let token = "";
  try {
    // @react-native-firebase/messaging registers with FCM on first call.
    // On Android 13+ POST_NOTIFICATIONS is required but expo-notifications
    // already asked for it above.
    await M().registerDeviceForRemoteMessages?.();
    token = await M().getToken();
  } catch (e: any) {
    console.warn("[push] getToken failed:", e?.message ?? e);
    analytics.logEvent("push_get_token_failed");
    return { ok: false, reason: "get_token_failed" };
  }
  if (!token) return { ok: false, reason: "empty_token" };

  try {
    const deviceId = await getOrCreateDeviceId();
    const resp = await api.pushRegister({
      device_id: deviceId,
      fcm_token: token,
      platform: Platform.OS,
    });
    analytics.logEvent("push_registered", {
      topic_count: resp.topics_subscribed?.length ?? 0,
    });
    return {
      ok: true,
      token,
      topicsSubscribed: resp.topics_subscribed,
    };
  } catch (e: any) {
    console.warn("[push] backend register failed:", e?.message ?? e);
    analytics.logEvent("push_backend_register_failed");
    return { ok: false, reason: "backend_error" };
  }
}

/**
 * Subscribe to onTokenRefresh. FCM occasionally rotates the token — when
 * it does, we re-register with the backend so future pushes reach the
 * correct token. Returns an unsubscribe fn.
 */
export function subscribeTokenRefresh(): () => void {
  const M = loadMessaging();
  if (!M) return () => {};
  try {
    const unsub = M().onTokenRefresh(async (newToken: string) => {
      try {
        const deviceId = await getOrCreateDeviceId();
        await api.pushRegister({
          device_id: deviceId,
          fcm_token: newToken,
          platform: Platform.OS,
        });
        analytics.logEvent("push_token_refreshed");
      } catch (e: any) {
        console.warn("[push] token refresh re-register failed:", e?.message ?? e);
      }
    });
    return unsub;
  } catch {
    return () => {};
  }
}

/**
 * Foreground FCM handler. When the app is in the foreground, Android does
 * NOT auto-display incoming FCM messages — the SDK just fires the JS event.
 * We manually render via expo-notifications so the user still sees a heads-up.
 * Returns an unsubscribe fn.
 */
export function subscribeForegroundMessages(): () => void {
  const M = loadMessaging();
  const N = loadNotifications();
  if (!M || !N) return () => {};
  try {
    const unsub = M().onMessage(async (remote: any) => {
      try {
        const title = remote?.notification?.title ?? remote?.data?.title ?? "IronLock";
        const body =
          remote?.notification?.body ?? remote?.data?.body ?? remote?.data?.message ?? "";
        if (!body) return;
        await N.scheduleNotificationAsync({
          content: {
            title,
            body,
            data: remote?.data ?? {},
            sound: "default",
          },
          trigger: null, // fire immediately
        });
        analytics.logEvent("push_foreground_received");
      } catch (e: any) {
        console.warn("[push] onMessage handler failed:", e?.message ?? e);
      }
    });
    return unsub;
  } catch {
    return () => {};
  }
}

// --- Topic subscription helpers -------------------------------------
export async function subscribeToTopic(topic: string): Promise<boolean> {
  try {
    const deviceId = await getOrCreateDeviceId();
    await api.pushTopic({ device_id: deviceId, topic, subscribe: true });
    return true;
  } catch (e: any) {
    console.warn("[push] subscribe topic failed:", e?.message ?? e);
    return false;
  }
}

export async function unsubscribeFromTopic(topic: string): Promise<boolean> {
  try {
    const deviceId = await getOrCreateDeviceId();
    await api.pushTopic({ device_id: deviceId, topic, subscribe: false });
    return true;
  } catch (e: any) {
    console.warn("[push] unsubscribe topic failed:", e?.message ?? e);
    return false;
  }
}

// --- Local scheduled notifications (lock reminders, streak beat) ----
/**
 * Schedule a LOCAL notification (not FCM) to fire at `whenMs` epoch time.
 * Used for pre-lock reminders like "Your Deep Focus lock starts in 5 min".
 * Returns the notification identifier so callers can cancel.
 */
export async function scheduleLocal(
  title: string,
  body: string,
  whenMs: number,
  data?: Record<string, string>,
): Promise<string | null> {
  const N = loadNotifications();
  if (!N) return null;
  const delay = Math.max(1, Math.floor((whenMs - Date.now()) / 1000));
  try {
    const id = await N.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: data ?? {},
        sound: "default",
      },
      trigger: { seconds: delay },
    });
    return id;
  } catch (e: any) {
    console.warn("[push] scheduleLocal failed:", e?.message ?? e);
    return null;
  }
}

export async function cancelLocal(id: string): Promise<void> {
  const N = loadNotifications();
  if (!N || !id) return;
  try {
    await N.cancelScheduledNotificationAsync(id);
  } catch { /* noop */ }
}

// --- Diagnostics ------------------------------------------------------
export type PushDiagnostics = {
  available: boolean;              // RNFirebase messaging module present?
  isPhysicalDevice: boolean;       // real device (not emulator)?
  permission: PermissionState;
  token: string | null;            // FCM device token, or null
  tokenError?: string;             // if getToken failed, the error
};

/**
 * Snapshot the current push state for debug / support UI. Never throws.
 * Does NOT prompt for permission — read-only.
 */
export async function getDiagnostics(): Promise<PushDiagnostics> {
  const M = loadMessaging();
  const available = !!M;
  const isPhysicalDevice = !!Device.isDevice;
  const permission = await getPermissionState();

  let token: string | null = null;
  let tokenError: string | undefined;

  if (available && isPhysicalDevice && permission === "granted") {
    try {
      await M().registerDeviceForRemoteMessages?.();
      token = (await M().getToken()) || null;
    } catch (e: any) {
      tokenError = e?.message ?? String(e);
    }
  }

  return { available, isPhysicalDevice, permission, token, tokenError };
}
