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
  // Impulse Break per-app gate (active when no lock is running).
  setImpulseApps: (packages: string[]) => Promise<void>;
  allowImpulseApp: (pkg: string, graceSeconds: number) => Promise<void>;
  // Usage-stats (Personal Trading Limits — real broker-app time today).
  getTradingAppUsageMs: (packages: string[]) => Promise<number>;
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
  // Anti-trial-abuse: SHA-256(salt + ANDROID_ID). Survives uninstall+reinstall
  // of the same signed APK so the backend can refuse a second free trial to
  // the same device. Returns null on Expo Go / web preview / factory-reset
  // devices where the raw ANDROID_ID is missing or a known-bad value.
  getInstallFingerprint: () => Promise<string | null>;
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
  setImpulseApps: async () => {},
  allowImpulseApp: async () => {},
  getTradingAppUsageMs: async () => 0,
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
  getInstallFingerprint: async () => null,
};

const native: NativeAPI =
  Platform.OS === "android" && NativeModules.IronLockNative
    ? (NativeModules.IronLockNative as NativeAPI)
    : stub;

export const NATIVE_AVAILABLE =
  Platform.OS === "android" && !!NativeModules.IronLockNative;

export default native;
