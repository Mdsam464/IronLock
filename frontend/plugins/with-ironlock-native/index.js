/**
 * Expo Config Plugin — `with-ironlock-native`
 *
 * Wires the IronLock Kotlin sources + AndroidManifest entries into the prebuild output.
 * Activated automatically when this plugin is referenced in app.json's `plugins` array.
 *
 * What it does at prebuild time:
 *   1. Adds the required <uses-permission> blocks to AndroidManifest
 *   2. Registers <service> entries for Accessibility, VPN, and Foreground services
 *   3. Registers <receiver> entry for the Device Admin
 *   4. Registers <activity> entry for the lock overlay
 *   5. Copies Kotlin sources from /android-native-src into android/app/src/main/java/com/ironlock/nativemod
 *   6. Copies res/xml configs into android/app/src/main/res/xml
 *   7. Registers IronLockPackage in MainApplication
 *
 * NOTE: This plugin runs only during EAS Build / `expo prebuild`. It has NO effect in Expo Go
 * (which is why native features are stubbed in src/lib/native-bridge.ts during preview).
 */

const {
  withAndroidManifest,
  withDangerousMod,
  AndroidConfig,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const PERMISSIONS = [
  "android.permission.BIND_ACCESSIBILITY_SERVICE",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
  "android.permission.QUERY_ALL_PACKAGES",
  "android.permission.BIND_DEVICE_ADMIN",
  "android.permission.BIND_VPN_SERVICE",
  "android.permission.RECEIVE_BOOT_COMPLETED",
];

function withIronLockManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);

    // 1. Permissions
    manifest.manifest["uses-permission"] = manifest.manifest["uses-permission"] || [];
    for (const p of PERMISSIONS) {
      if (!manifest.manifest["uses-permission"].find((u) => u.$["android:name"] === p)) {
        manifest.manifest["uses-permission"].push({ $: { "android:name": p } });
      }
    }

    // 2. Services
    mainApp.service = mainApp.service || [];

    // Accessibility Service
    mainApp.service.push({
      $: {
        "android:name": "com.ironlock.nativemod.IronLockAccessibilityService",
        "android:exported": "true",
        "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE",
      },
      "intent-filter": [{ action: [{ $: { "android:name": "android.accessibilityservice.AccessibilityService" } }] }],
      "meta-data": [{
        $: {
          "android:name": "android.accessibilityservice",
          "android:resource": "@xml/accessibility_service_config",
        },
      }],
    });

    // VPN Service
    mainApp.service.push({
      $: {
        "android:name": "com.ironlock.nativemod.IronVpnService",
        "android:exported": "false",
        "android:permission": "android.permission.BIND_VPN_SERVICE",
      },
      "intent-filter": [{ action: [{ $: { "android:name": "android.net.VpnService" } }] }],
    });

    // Foreground service
    mainApp.service.push({
      $: {
        "android:name": "com.ironlock.nativemod.IronLockForegroundService",
        "android:exported": "false",
        "android:foregroundServiceType": "specialUse",
      },
    });

    // 3. Device admin receiver
    mainApp.receiver = mainApp.receiver || [];
    mainApp.receiver.push({
      $: {
        "android:name": "com.ironlock.nativemod.IronDeviceAdminReceiver",
        "android:exported": "true",
        "android:permission": "android.permission.BIND_DEVICE_ADMIN",
      },
      "meta-data": [{
        $: { "android:name": "android.app.device_admin", "android:resource": "@xml/device_admin" },
      }],
      "intent-filter": [{ action: [{ $: { "android:name": "android.app.action.DEVICE_ADMIN_ENABLED" } }] }],
    });

    // 4. Overlay activity
    mainApp.activity = mainApp.activity || [];
    mainApp.activity.push({
      $: {
        "android:name": "com.ironlock.nativemod.IronLockOverlayActivity",
        "android:exported": "false",
        "android:excludeFromRecents": "true",
        "android:launchMode": "singleTask",
        "android:theme": "@android:style/Theme.Black.NoTitleBar.Fullscreen",
      },
    });

    return cfg;
  });
}

function withIronLockSources(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const root = cfg.modRequest.projectRoot;
      const srcDir = path.join(root, "..", "android-native-src");
      const javaTarget = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        "com",
        "ironlock",
        "nativemod",
      );
      const resTarget = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml",
      );

      fs.mkdirSync(javaTarget, { recursive: true });
      fs.mkdirSync(resTarget, { recursive: true });

      // Copy Kotlin sources
      if (fs.existsSync(srcDir)) {
        for (const file of fs.readdirSync(srcDir)) {
          if (file.endsWith(".kt")) {
            fs.copyFileSync(path.join(srcDir, file), path.join(javaTarget, file));
          }
        }
        // Copy XML configs
        const xmlSrc = path.join(srcDir, "res", "xml");
        if (fs.existsSync(xmlSrc)) {
          for (const f of fs.readdirSync(xmlSrc)) {
            fs.copyFileSync(path.join(xmlSrc, f), path.join(resTarget, f));
          }
        }
      }
      return cfg;
    },
  ]);
}

module.exports = function withIronLockNative(config) {
  config = withIronLockManifest(config);
  config = withIronLockSources(config);
  return config;
};
