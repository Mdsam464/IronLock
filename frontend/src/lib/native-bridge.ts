// IronLock native bridge.
// In Expo Go preview, the native module is unavailable — we shim everything
// so the JS UI still works. When the app is compiled with the EAS dev/prod
// build that includes the `with-ironlock-native` config plugin, these calls
// will route to the real Kotlin services (Accessibility, VPN, DeviceAdmin).
import { NativeModules, Platform } from "react-native";

type NativeAPI = {
  isAccessibilityEnabled: () => Promise<boolean>;
  openAccessibilitySettings: () => Promise<void>;
  isVpnRunning: () => Promise<boolean>;
  startVpn: (blocklistDomains: string[]) => Promise<boolean>;
  stopVpn: () => Promise<boolean>;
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
};

const stub: NativeAPI = {
  isAccessibilityEnabled: async () => false,
  openAccessibilitySettings: async () => {},
  isVpnRunning: async () => false,
  startVpn: async () => false,
  stopVpn: async () => false,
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
};

const native: NativeAPI =
  Platform.OS === "android" && NativeModules.IronLockNative
    ? (NativeModules.IronLockNative as NativeAPI)
    : stub;

export const NATIVE_AVAILABLE =
  Platform.OS === "android" && !!NativeModules.IronLockNative;

export default native;
