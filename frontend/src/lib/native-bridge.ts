// IronLock native bridge.
// In Expo Go preview, the native module is unavailable — we shim everything
// so the JS UI still works. When the app is compiled with the EAS dev/prod
// build that includes the `with-ironlock-native` config plugin, these calls
// will route to the real Kotlin services (Accessibility, DeviceAdmin).
import { NativeModules, Platform } from "react-native";

type NativeAPI = {
  isAccessibilityEnabled: () => Promise<boolean>;
  openAccessibilitySettings: () => Promise<void>;
  isDeviceAdminActive: () => Promise<boolean>;
  requestDeviceAdmin: () => Promise<void>;
  openDeviceAdminSettings: () => Promise<void>;
  isBatteryOptimizationIgnored: () => Promise<boolean>;
  requestBatteryOptimizationExemption: () => Promise<void>;
  isOverlayPermissionGranted: () => Promise<boolean>;
  requestOverlayPermission: () => Promise<void>;
  setBlockedPackages: (packages: string[]) => Promise<void>;
  setWhitelistPackages: (packages: string[]) => Promise<void>;
  setLockActive: (active: boolean, endsAtEpochMs: number) => Promise<void>;
  getInstalledApps: () => Promise<{ packageName: string; appName: string }[]>;
  // Usage-stats (Android PACKAGE_USAGE_STATS permission)
  isUsageStatsGranted: () => Promise<boolean>;
  openUsageAccessSettings: () => Promise<void>;
  getUsageStats: (days: number) => Promise<{
    avgHoursPerDay: number;
    avgPickupsPerDay: number;
    longestDayHours: number;
    weeklyHours: number[];
    topApps: { package: string; appName: string; totalTimeMs: number }[];
  }>;
};

const stub: NativeAPI = {
  isAccessibilityEnabled: async () => false,
  openAccessibilitySettings: async () => {},
  isDeviceAdminActive: async () => false,
  requestDeviceAdmin: async () => {},
  openDeviceAdminSettings: async () => {},
  isBatteryOptimizationIgnored: async () => false,
  requestBatteryOptimizationExemption: async () => {},
  isOverlayPermissionGranted: async () => false,
  requestOverlayPermission: async () => {},
  setBlockedPackages: async () => {},
  setWhitelistPackages: async () => {},
  setLockActive: async () => {},
  getInstalledApps: async () => [],
  isUsageStatsGranted: async () => false,
  openUsageAccessSettings: async () => {},
  getUsageStats: async () => ({
    avgHoursPerDay: 0,
    avgPickupsPerDay: 0,
    longestDayHours: 0,
    weeklyHours: [0, 0, 0, 0, 0, 0, 0],
    topApps: [],
  }),
};

const native: NativeAPI =
  Platform.OS === "android" && NativeModules.IronLockNative
    ? (NativeModules.IronLockNative as NativeAPI)
    : stub;

export const NATIVE_AVAILABLE =
  Platform.OS === "android" && !!NativeModules.IronLockNative;

export default native;
