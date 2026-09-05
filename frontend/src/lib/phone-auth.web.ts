// Web preview stub — @react-native-firebase/auth is Android/iOS only.
// This file is picked up by Metro when bundling for platform="web" so
// the signup screen doesn't fail to load in the browser preview.
// All functions surface the same shape as the native module so callers
// don't need Platform.select guards.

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

/** Web preview: region always reports non-Indian so the phone option
 * is hidden by default. On a real Android build the native module
 * inspects the SIM/device region correctly. */
export function isIndianRegion(): boolean {
  return false;
}

/** Same E.164 normalization — pure JS, safe on web. Exposed so the
 * signup screen's error copy can call it before showing the phone
 * step in the (unreachable) case someone flips the region gate. */
export function normalizeIndianPhone(input: string): string | null {
  const raw = (input || "").replace(/[^\d+]/g, "");
  let ten = raw;
  if (ten.startsWith("+91")) ten = ten.slice(3);
  else if (ten.startsWith("91") && ten.length === 12) ten = ten.slice(2);
  else if (ten.startsWith("0") && ten.length === 11) ten = ten.slice(1);
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91${ten}`;
}

export async function requestPhoneOtp(_phoneRaw: string): Promise<{ e164: string }> {
  throw new Error("native_build_required");
}

export async function verifyPhoneOtp(_code: string): Promise<PhoneAuthSession> {
  throw new Error("native_build_required");
}

export function resetPhoneAuth(): void {
  /* noop */
}
