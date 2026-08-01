// Centralized support contact so we only ever change the email in one place.
import { Alert, Linking, Platform } from "react-native";
import Constants from "expo-constants";

export const SUPPORT_EMAIL = "contactus@touchstonelabs.ai";

interface OpenSupportOpts {
  subject?: string;
  body?: string;
  deviceId?: string | null;
}

/**
 * Opens the user's default mail app with a pre-filled support email.
 * Includes app version + platform + optional device ID in the body so we can triage faster.
 */
export async function openSupportEmail(opts: OpenSupportOpts = {}): Promise<void> {
  const subject = opts.subject ?? "IronLock Support";
  const appVersion =
    (Constants.expoConfig?.version as string | undefined) ??
    (Constants.nativeAppVersion as string | undefined) ??
    "unknown";
  const platform = `${Platform.OS} ${Platform.Version}`;

  const footer =
    `\n\n---\nApp: IronLock v${appVersion}\nPlatform: ${platform}` +
    (opts.deviceId ? `\nDevice ID: ${opts.deviceId}` : "");
  const body = (opts.body ?? "Hi IronLock team,\n\n") + footer;

  const url =
    `mailto:${SUPPORT_EMAIL}` +
    `?subject=${encodeURIComponent(subject)}` +
    `&body=${encodeURIComponent(body)}`;

  try {
    const can = await Linking.canOpenURL(url);
    if (!can) {
      Alert.alert(
        "No email app found",
        `Please email us directly at ${SUPPORT_EMAIL}`,
      );
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert(
      "Couldn't open mail app",
      `Please email us directly at ${SUPPORT_EMAIL}`,
    );
  }
}
