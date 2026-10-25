import { useEffect } from "react";
import { AppState } from "react-native";
import { usePathname } from "expo-router";
import { syncTrialReminders } from "@/src/lib/trial-reminders";

export default function TrialReminderSync() {
  const path = usePathname();
  useEffect(() => {
    const sync = () => { void syncTrialReminders().catch(() => {}); };
    sync();
    const sub = AppState.addEventListener("change", state => { if (state === "active") sync(); });
    return () => sub.remove();
  }, [path]);
  return null;
}