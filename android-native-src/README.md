# IronLock — Native Android Scaffolding

> **Status:** Source files are ready. They are **NOT compiled** into the Expo Go preview.
> They will be active only when you build the app via **Emergent Publish → Android Build**.

## What's Included

This folder (`android-native-src/`) contains complete Kotlin sources that implement IronLock's
four core native engines. They are wired into the Expo build via the config plugin
`plugins/with-ironlock-native/`, which injects the required permissions, services, and
receivers into `AndroidManifest.xml` at prebuild time.

### 1. Accessibility Service — `IronLockAccessibilityService.kt`
- Monitors **foreground app changes** via `AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED`
- When a blocked package opens → shows the lock overlay activity over it (or sends user back home)
- **Dynamic Settings Blocking**: when `com.android.settings` is foregrounded, inspects the visible
  UI nodes for keywords `App info | Uninstall | Storage | Accessibility | Device admin` and
  triggers the overlay if any are detected
- Reads blocked-packages, whitelist, and lock state from local cache (synced from JS via the
  native module)

### 2. Local VPN Service — `IronVpnService.kt`
- Implements Android `VpnService` — a **local-only** sinkhole (no remote relay; traffic doesn't leave the device)
- Reads UDP DNS queries on port 53; if the queried domain matches the blocklist → responds with `0.0.0.0` (NXDOMAIN-style)
- Works system-wide: every browser, Incognito, every app
- Domain list synced from JS / from `/api/blocklist/preset` periodically

### 3. Device Admin Receiver — `IronDeviceAdminReceiver.kt`
- Declares device admin policies in `res/xml/device_admin.xml`
- While a Nuclear lock is active, JS-bridge call `setLockActive(true)` triggers the receiver to **disable the user's ability to remove device admin** via the lock-task mechanism
- The "Deactivate Admin" button inside IronLock is grayed out until the server confirms lock end

### 4. Foreground Service & Lock Persistence — `IronLockForegroundService.kt`
- Persistent foreground notification keeps the process alive against aggressive battery savers
- Polls `/api/lock/status` every 30s as a safety net (in case JS layer is killed)
- Triggers the overlay activity directly when lock state changes

### 5. Native Module — `IronLockNativeModule.kt`
- Exposes JS methods used by `src/lib/native-bridge.ts`:
  - `isAccessibilityEnabled` / `openAccessibilitySettings`
  - `startVpn(domains)` / `stopVpn`
  - `requestDeviceAdmin` / `isDeviceAdminActive`
  - `requestBatteryOptimizationExemption`
  - `setBlockedPackages` / `setWhitelistPackages` / `setLockActive`

## How to Activate

After clicking **Publish** in Emergent and running an Android build:

1. The config plugin `with-ironlock-native` is invoked during `expo prebuild`
2. It injects all required `<service>`, `<receiver>`, `<uses-permission>` blocks into `AndroidManifest.xml`
3. It copies the Kotlin sources from `android-native-src/` into `android/app/src/main/java/com/ironlock/native/`
4. It registers the package in `MainApplication.kt`

The plugin handles all of this — no manual Android Studio work required.

## Testing on a Real Device

After installing the production APK:
1. Open IronLock → walk through onboarding → grant Accessibility, VPN, Device Admin, Battery permissions
2. Start a 1-hour Nuclear lock blocking "social_media"
3. Try opening Instagram → expect overlay
4. Try opening Settings → App info → Instagram → expect overlay or redirect to home
5. Try changing system time forward → countdown does NOT skip (server-synced)
6. Try uninstalling IronLock → blocked while lock active

## Preview Mode (Expo Go)

In Expo Go and the web preview, `NATIVE_AVAILABLE` is `false`. The JS app shows a clear banner:
> "Preview Mode — native permissions activate after a production build"

All other features (server-synced timer, AI quotes, premium checkout, dashboard, stats) work
identically in preview and production.
