import { AppState, Platform } from "react-native";
import { useCallback, useEffect, useState } from "react";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { ensurePermission, getPermissionState, registerPush } from "@/src/lib/push";

export type PermissionKey = "usage" | "accessibility" | "notifications" | "overlay" | "admin" | "battery";
export type Grant = "enabled" | "needed" | "unavailable";
export type ProtectionPermissions = Record<PermissionKey, Grant>;
export const EMPTY_PERMISSIONS: ProtectionPermissions = { usage: "unavailable", accessibility: "unavailable", notifications: "unavailable", overlay: "unavailable", admin: "unavailable", battery: "unavailable" };
export const requiredProtectionReady = (s: ProtectionPermissions) => [s.usage, s.accessibility, s.overlay, s.admin].every(v => v === "enabled");

export async function readProtectionPermissions(): Promise<ProtectionPermissions> {
  const check = async (fn: () => Promise<boolean>): Promise<Grant> => NATIVE_AVAILABLE ? await fn().catch(() => false) ? "enabled" : "needed" : "unavailable";
  const [usage, accessibility, overlay, admin, battery, notification] = await Promise.all([
    check(native.isUsageStatsGranted), check(native.isAccessibilityEnabled), check(native.isOverlayPermissionGranted),
    check(native.isDeviceAdminActive), check(native.isBatteryOptimizationIgnored), getPermissionState(),
  ]);
  return { usage, accessibility, overlay, admin, battery, notifications: notification === "granted" ? "enabled" : notification === "unavailable" ? "unavailable" : "needed" };
}

export async function requestProtectionPermission(key: PermissionKey) {
  if (key === "notifications" && Platform.OS !== "web") {
    const result = await ensurePermission({ force: true });
    if (result === "granted") await registerPush();
    return;
  }
  if (!NATIVE_AVAILABLE) throw new Error("This permission requires the IronLock Android app. It cannot be granted in this preview or on iOS.");
  const actions = { usage: native.openUsageAccessSettings, accessibility: native.openAccessibilitySettings,
    overlay: native.requestOverlayPermission, admin: native.requestDeviceAdmin, battery: native.requestBatteryOptimizationExemption };
  await actions[key as Exclude<PermissionKey, "notifications">]();
}

export function useProtectionPermissions() {
  const [permissions, setPermissions] = useState(EMPTY_PERMISSIONS);
  const refresh = useCallback(async () => { const next = await readProtectionPermissions(); setPermissions(next); return next; }, []);
  useEffect(() => {
    void refresh();
    const listener = AppState.addEventListener("change", state => { if (state === "active") void refresh(); });
    return () => listener.remove();
  }, [refresh]);
  return { permissions, refresh };
}