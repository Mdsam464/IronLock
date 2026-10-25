import { api } from "./api";
import { getOrCreateDeviceId } from "./device";
import { NATIVE_AVAILABLE } from "./native-bridge";
import { getPermissionState } from "./push";

const PREFIX = "ironlock-trial-ending-";
let pending: Promise<string> | null = null;

async function sync(): Promise<string> {
  if (!NATIVE_AVAILABLE) return "Notifications require the Android app. In-app reminders remain available.";
  const N = await import("expo-notifications");
  const id = await getOrCreateDeviceId();
  await api.registerDevice(id);
  const [status, prefs, permission, scheduled] = await Promise.all([
    api.premiumStatus(id), api.pushSettingsGet(id), getPermissionState(), N.getAllScheduledNotificationsAsync(),
  ]);
  const end = Date.parse(status.trial_ends_at || status.current_period_end || "");
  const enabled = status.active && status.is_trial && prefs.push_settings.trial_reminders && permission === "granted" && Number.isFinite(end);
  const wanted = enabled ? [2, 1].filter(d => end - d * 86400000 > Date.now()) : [];
  const ids = wanted.map(d => `${PREFIX}${end}-${d}`);
  for (const item of scheduled.filter(n => n.identifier.startsWith(PREFIX) && !ids.includes(n.identifier))) {
    await N.cancelScheduledNotificationAsync(item.identifier);
  }
  if (!enabled) return permission !== "granted" ? "Notifications are off. You can enable them in Settings." : "In-app reminders are available; notifications are off or no trial is active.";
  await N.setNotificationChannelAsync("trial-reminders", { name: "Trial reminders", importance: N.AndroidImportance.DEFAULT });
  for (const days of wanted) {
    const identifier = `${PREFIX}${end}-${days}`;
    if (scheduled.some(n => n.identifier === identifier)) continue;
    await N.scheduleNotificationAsync({ identifier,
      content: { title: days === 2 ? "Trial ending in 2 days" : "Trial ending tomorrow",
        body: `Your IronLock trial ends ${new Date(end).toLocaleDateString()}. No automatic charge.`,
        data: { deeplink: "/premium", kind: "trial-reminder" } },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(end - days * 86400000), channelId: "trial-reminders" },
    });
  }
  return wanted.length ? "Trial reminders scheduled for 2 days and 1 day before expiry (future dates only)." : "Your trial ends soon. Check the date shown in the app.";
}

export function syncTrialReminders(): Promise<string> {
  if (!pending) pending = sync().finally(() => { pending = null; });
  return pending;
}