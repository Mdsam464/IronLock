// IronLock Firebase Phone Auth (SMS OTP) client-side helper.
// Wraps @react-native-firebase/auth + our backend /api/auth/phone/verify.
//
// India-only:
//   The caller (signup screen) hides the phone option unless the user's
//   region is "IN". This module ALSO refuses non-+91 numbers as a
//   client-side belt-and-suspenders — the backend enforces the same
//   rule server-side so a modified client can't bypass it.
//
// Flow:
//   1. requestPhoneOtp("+91 98765 43210") — Firebase sends SMS, we hold
//      the returned confirmation reference in module scope so the code
//      step can reuse it without prop-drilling.
//   2. verifyPhoneOtp("123456") — confirms the code with Firebase,
//      grabs the ID token, POSTs it to the backend, persists the
//      IronLock session (same SecureStore key used by Google Sign-In).

import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import * as Localization from "expo-localization";

import { getOrCreateDeviceId } from "@/src/lib/device";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL || "";
const SESSION_KEY = "ironlock.session_v1";

export interface PhoneAuthUser {
  id: string;
  firebase_uid: string;
  phone_number: string;
  auth_method: "phone";
}

export interface PhoneAuthSession {
  access_token: string;
  user: PhoneAuthUser;
}

// Confirmation handle from Firebase — kept in module scope so the
// `verify` step doesn't need to pass it back through the caller.
// Cleared on success/error to avoid stale references across flows.
let _confirmation: any = null;

/** Best-effort dynamic import — avoids web-bundle errors since the
 * Firebase Auth native module doesn't exist on web/Expo Go. */
function loadFirebaseAuth(): any | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@react-native-firebase/auth");
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

/**
 * Returns true when the device/SIM region is India. Used by the signup
 * screen to gate the whole "Sign in with Phone" section — a South
 * African user, for example, will never see the option.
 *
 * expo-localization inspects the device's REGION setting (which mirrors
 * the SIM's MCC on Android) — not the language. So a user with a
 * Hindi-language phone but an Australian SIM won't be misclassified.
 */
export function isIndianRegion(): boolean {
  try {
    // Localization.getLocales() returns an array; [0] is the primary.
    const locales = Localization.getLocales?.() ?? [];
    const first = locales[0];
    const region = (first?.regionCode || "").toUpperCase();
    return region === "IN";
  } catch {
    return false;
  }
}

/**
 * Normalize a user-typed Indian phone number into strict E.164 format
 * ("+91XXXXXXXXXX"). Accepts:
 *   * bare 10 digits ("9876543210")
 *   * with-space variations ("98765 43210", "+91 98765 43210")
 *   * leading-0 prefix ("09876543210" → strips the 0)
 *
 * Returns null if the input can't be resolved to a valid Indian
 * mobile number (Indian mobiles are 10 digits, starting with 6-9).
 */
export function normalizeIndianPhone(input: string): string | null {
  const raw = (input || "").replace(/[^\d+]/g, "");
  // strip a leading country code if present
  let ten = raw;
  if (ten.startsWith("+91")) ten = ten.slice(3);
  else if (ten.startsWith("91") && ten.length === 12) ten = ten.slice(2);
  else if (ten.startsWith("0") && ten.length === 11) ten = ten.slice(1);
  // must now be exactly 10 digits, starting with 6-9 (TRAI rule).
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91${ten}`;
}

/**
 * Trigger the SMS OTP send. `phoneRaw` may be any user-typed variant
 * — we normalize before handing it to Firebase.
 *
 * Throws:
 *   * `"native_build_required"` when running under Expo Go / web
 *   * `"invalid_number"` when the input isn't a valid Indian mobile
 *   * anything Firebase throws (e.g. quota-exceeded, network)
 */
export async function requestPhoneOtp(phoneRaw: string): Promise<{ e164: string }> {
  const auth = loadFirebaseAuth();
  if (!auth) throw new Error("native_build_required");
  const e164 = normalizeIndianPhone(phoneRaw);
  if (!e164) throw new Error("invalid_number");
  try {
    _confirmation = await auth().signInWithPhoneNumber(e164);
    return { e164 };
  } catch (e: any) {
    _confirmation = null;
    // Firebase error codes surface via `code` — normalize a couple of
    // common ones so the UI can show friendly copy.
    const code = String(e?.code || "").toLowerCase();
    if (code.includes("too-many-requests") || code.includes("quota")) {
      throw new Error("too_many_requests");
    }
    if (code.includes("invalid-phone-number")) {
      throw new Error("invalid_number");
    }
    throw e;
  }
}

/** Verify the 6-digit SMS code, exchange the Firebase ID token for an
 * IronLock session JWT, and persist to SecureStore. */
export async function verifyPhoneOtp(code: string): Promise<PhoneAuthSession> {
  const auth = loadFirebaseAuth();
  if (!auth) throw new Error("native_build_required");
  if (!_confirmation) throw new Error("no_pending_verification");

  const cleanCode = (code || "").replace(/\D/g, "");
  if (cleanCode.length !== 6) throw new Error("invalid_code");

  // Step 1 — Firebase-side confirm. Also signs the user in on the
  // Firebase client, but we don't use that state on the app side —
  // our own JWT is what actually gates the API.
  let firebaseUser: any;
  try {
    const result = await _confirmation.confirm(cleanCode);
    firebaseUser = result?.user;
  } catch (e: any) {
    const code2 = String(e?.code || "").toLowerCase();
    if (code2.includes("invalid-verification-code")) throw new Error("invalid_code");
    if (code2.includes("session-expired") || code2.includes("code-expired")) {
      _confirmation = null;
      throw new Error("code_expired");
    }
    throw e;
  }
  if (!firebaseUser) throw new Error("firebase_user_missing");

  // Step 2 — pull the ID token and hand it to our backend.
  const idToken: string = await firebaseUser.getIdToken(/* forceRefresh */ true);
  const deviceId = await getOrCreateDeviceId();
  const res = await fetch(`${BACKEND}/api/auth/phone/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firebase_id_token: idToken, device_id: deviceId }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // Server enforces the same India-only rule — surface a specific
    // error so the UI can show "phone sign-in is India-only".
    if (res.status === 403) throw new Error("region_not_supported");
    throw new Error(`backend_error_${res.status}${body ? `: ${body.slice(0, 120)}` : ""}`);
  }
  const data = (await res.json()) as PhoneAuthSession;
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(data));
  _confirmation = null;
  return data;
}

/** Reset any in-flight verification state. Called when the user
 * backs out of the code step, so they get a fresh SMS on retry. */
export function resetPhoneAuth(): void {
  _confirmation = null;
}
