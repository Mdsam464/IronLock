import { Alert } from "react-native";
import type { Router } from "expo-router";
import { signInWithGoogle, signInWithApple } from "@/src/lib/auth";
import { markSignupSeen } from "@/src/lib/onboarding-store";

// Central success handler — mark the signup step complete (so the later
// legacy signup is skipped) and route to the "You're all set" screen.
export async function finishAuth(router: Router) {
  try { await markSignupSeen(); } catch {}
  router.replace("/all-set" as any);
}

export async function doGoogle(router: Router, setBusy: (b: boolean) => void) {
  setBusy(true);
  try {
    await signInWithGoogle();
    await finishAuth(router);
  } catch (e: any) {
    if (e?.message !== "cancelled") {
      Alert.alert("Couldn't sign in", e?.message || "Please try again.");
    }
  } finally {
    setBusy(false);
  }
}

export async function doApple(router: Router, setBusy: (b: boolean) => void) {
  setBusy(true);
  try {
    await signInWithApple();
    await finishAuth(router);
  } catch (e: any) {
    // Apple throws ERR_REQUEST_CANCELED when the user dismisses the sheet.
    if (e?.code !== "ERR_REQUEST_CANCELED" && e?.message !== "cancelled") {
      Alert.alert("Couldn't sign in", e?.message || "Please try again.");
    }
  } finally {
    setBusy(false);
  }
}
