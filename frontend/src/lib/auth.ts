// IronLock Google Sign-In client-side helper.
// Wraps @react-native-google-signin/google-signin + our backend /api/auth/google
// so the rest of the app only sees a simple `signInWithGoogle()` / `signOut()`
// / `getSession()` API.
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import {
  GoogleSignin,
  statusCodes,
} from "@react-native-google-signin/google-signin";

import { getOrCreateDeviceId } from "@/src/lib/device";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL || "";
const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "";
const SESSION_KEY = "ironlock.session_v1";

export interface AuthUser {
  id: string;
  google_sub: string;
  email?: string;
  name?: string;
  picture?: string;
  auth_provider?: "google" | "email" | "apple";
}

export interface Session {
  access_token: string;
  user: AuthUser;
}

let _configured = false;
function configure() {
  if (_configured) return;
  if (!WEB_CLIENT_ID) {
    console.warn("[auth] EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is not set");
  }
  try {
    GoogleSignin.configure({
      webClientId: WEB_CLIENT_ID,
      // Only offline access if we ever need refresh tokens server-side.
      offlineAccess: false,
    });
    _configured = true;
  } catch (e) {
    console.warn("[auth] GoogleSignin.configure failed:", e);
  }
}

/** Kick off native Google Sign-In → exchange ID token with backend → store session. */
export async function signInWithGoogle(): Promise<Session> {
  if (Platform.OS === "web") {
    throw new Error("Google Sign-In requires a native build (not available in web preview).");
  }
  configure();

  // 1. Play Services check (Android only).
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  // 2. Native sign-in
  const result = await GoogleSignin.signIn();
  // Newer versions of the lib return { type: "success", data: {...} }.
  // Older versions return the user object directly. Handle both.
  const data: any = (result as any)?.data ?? result;
  const idToken: string | undefined = data?.idToken;
  if (!idToken) {
    throw new Error("Google did not return an ID token");
  }

  // 3. Exchange with our backend
  const deviceId = await getOrCreateDeviceId();
  const res = await fetch(`${BACKEND}/api/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: idToken, device_id: deviceId }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Backend rejected token: ${res.status} ${t}`);
  }
  const json = await res.json();
  const session: Session = { access_token: json.access_token, user: json.user };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));

  // Analytics — alias the anonymous device_id to the Google sub so the
  // user's history persists across devices / re-installs.
  try {
    // Dynamic import to avoid boot-order coupling.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mixpanel } = require("@/src/lib/mixpanel");
    if (session.user?.google_sub) {
      await mixpanel.aliasToGoogle(session.user.google_sub);
      mixpanel.track("auth_google_linked", { has_email: !!session.user.email });
      mixpanel.peopleSet({ google_linked: true });
    }
  } catch { /* noop */ }
  return session;
}

/** Is Sign in with Apple usable on this device? (iOS 13+ only.) */
export async function isAppleAuthAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Native Sign in with Apple → exchange identity token with backend → store session. */
export async function signInWithApple(): Promise<Session> {
  if (Platform.OS !== "ios") {
    throw new Error("Sign in with Apple is only available on iOS.");
  }
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });
  const identityToken = credential.identityToken;
  if (!identityToken) {
    throw new Error("Apple did not return an identity token");
  }
  // Name/email come back ONLY on the first authorization — forward them now.
  const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(" ")
    .trim() || undefined;

  const deviceId = await getOrCreateDeviceId();
  const res = await fetch(`${BACKEND}/api/auth/apple`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      identity_token: identityToken,
      device_id: deviceId,
      full_name: fullName,
      email: credential.email ?? undefined,
      authorization_code: credential.authorizationCode ?? undefined,
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Backend rejected token: ${res.status} ${t}`);
  }
  const json = await res.json();
  const session: Session = { access_token: json.access_token, user: json.user };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mixpanel } = require("@/src/lib/mixpanel");
    if (session.user?.google_sub) {
      await mixpanel.aliasToGoogle(session.user.google_sub);
      mixpanel.track("auth_apple_linked", { has_email: !!session.user.email });
      mixpanel.peopleSet({ apple_linked: true });
    }
  } catch { /* noop */ }
  return session;
}


/** Get the currently stored session (or null). */
export async function getSession(): Promise<Session | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

/** Full sign-out: revoke local Google + clear our session. */
export async function signOut(): Promise<void> {
  const session = await getSession();
  // Fire-and-forget backend hook
  if (session) {
    try {
      await fetch(`${BACKEND}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
    } catch {}
  }
  if (Platform.OS !== "web") {
    try {
      configure();
      await GoogleSignin.signOut();
    } catch {}
  }
  await SecureStore.deleteItemAsync(SESSION_KEY);

  // Clear the RevenueCat identity (iOS) so a new anonymous RC session starts.
  try {
    const { rcLogout } = await import("@/src/lib/revenuecat");
    await rcLogout();
  } catch { /* noop */ }

  // Analytics — reset Mixpanel identity so a new anonymous session starts.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mixpanel } = require("@/src/lib/mixpanel");
    mixpanel.track("auth_signed_out");
    mixpanel.reset();
  } catch { /* noop */ }
}

/** Authorized fetch helper — prepends Bearer token when logged in. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const session = await getSession();
  const headers = new Headers(init.headers as HeadersInit);
  if (session) headers.set("Authorization", `Bearer ${session.access_token}`);
  return fetch(`${BACKEND}${path}`, { ...init, headers });
}

export { statusCodes };

// ============================================================================
// EMAIL OTP SIGN-IN (Emergent Resend)
// ============================================================================
// Two-step flow — no password. `requestEmailOtp(email)` sends a 6-digit code
// to the user's inbox; `verifyEmailOtp(email, otp)` exchanges it for a
// session and MERGES the anonymous device_id data into the new user.

/** Ask the server to email a 6-digit login code. Returns cooldown info. */
export async function requestEmailOtp(email: string): Promise<{
  expires_in: number;
  cooldown_sec: number;
}> {
  const deviceId = await getOrCreateDeviceId();
  const res = await fetch(`${BACKEND}/api/auth/email/request-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), device_id: deviceId }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.detail || `Failed to send code (${res.status})`);
  }
  return { expires_in: json.expires_in ?? 600, cooldown_sec: json.cooldown_sec ?? 60 };
}

/** Verify OTP → get a Session, and cache locally. Anonymous device data
 *  is merged server-side to the new user (idempotent). */
export async function verifyEmailOtp(email: string, otp: string): Promise<Session> {
  const deviceId = await getOrCreateDeviceId();
  const normalized = email.trim().toLowerCase();
  const res = await fetch(`${BACKEND}/api/auth/email/verify-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: normalized, otp: otp.trim(), device_id: deviceId }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.detail || `Verification failed (${res.status})`);
  }
  const session: Session = {
    access_token: json.access_token,
    user: { ...json.user, auth_provider: "email" as const },
  };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));

  // Analytics — alias to email sub so history carries over.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mixpanel } = require("@/src/lib/mixpanel");
    if (session.user?.google_sub) {
      await mixpanel.aliasToGoogle(session.user.google_sub);
      mixpanel.track("auth_email_linked", { has_email: !!session.user.email });
      mixpanel.peopleSet({ email_linked: true });
    }
  } catch { /* noop */ }
  return session;
}
