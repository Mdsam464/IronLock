package com.ironlock.nativemod

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.provider.Settings
import android.os.Build
import android.os.PowerManager
import com.facebook.react.bridge.*

/**
 * JS bridge for IronLock. Mirrors src/lib/native-bridge.ts.
 */
class IronLockNativeModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val ctx: Context = reactContext

    override fun getName() = "IronLockNative"

    // ---- Accessibility ----
    @ReactMethod
    fun isAccessibilityEnabled(promise: Promise) {
        try {
            // Master toggle must be ON
            val master = try {
                Settings.Secure.getInt(ctx.contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 0)
            } catch (_: Throwable) { 0 }

            // Enabled services list — colon separated "<pkg>/<className>" entries
            val enabledServices = Settings.Secure.getString(
                ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: ""

            val ourPkg = ctx.packageName
            val ourClass = "com.ironlock.nativemod.IronLockAccessibilityService"
            val ourFull = "$ourPkg/$ourClass"
            val ourShortDot = ".$ourClass"

            // Match either fully qualified, short-dotted, or class-name substring
            val listed = enabledServices.split(":").any { entry ->
                val e = entry.trim()
                e.equals(ourFull, ignoreCase = true) ||
                e.equals(ourClass, ignoreCase = true) ||
                e.endsWith(ourShortDot) ||
                e.endsWith("/$ourClass") ||
                e.contains("IronLockAccessibilityService", ignoreCase = true)
            }

            // Permission is considered granted when either signal says so.
            // Some Samsung/Xiaomi devices set ACCESSIBILITY_ENABLED=1 but return
            // an empty service list to non-system apps — we treat that as granted
            // (fail open) so the user isn't stuck in a permission loop.
            val granted = listed || (master == 1 && enabledServices.isEmpty())
            promise.resolve(granted)
        } catch (e: Throwable) {
            // Fail OPEN — if we can't read Secure settings, assume granted
            // rather than blocking the user. The real Accessibility callbacks
            // will simply no-op if the service isn't actually enabled.
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun openAccessibilitySettings(promise: Promise) {
        val i = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(i)
        promise.resolve(null)
    }

    // ---- VPN ----
    @ReactMethod
    fun isVpnRunning(promise: Promise) {
        // best-effort; real check requires inspecting connectivity manager
        promise.resolve(false)
    }

    @ReactMethod
    fun startVpn(domains: ReadableArray, promise: Promise) {
        try {
            val set = mutableSetOf<String>()
            for (i in 0 until domains.size()) set.add(domains.getString(i) ?: "")
            set.remove("")
            ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
                .edit().putStringSet("blocked_domains", set).apply()

            val prepareIntent = VpnService.prepare(ctx)
            if (prepareIntent != null) {
                // User hasn't granted VPN permission yet. Launch the consent
                // dialog via the foreground Activity (Samsung/OneUI drops
                // Activity intents from non-Activity contexts).
                val act: Activity? = getCurrentActivity()
                if (act != null) {
                    try {
                        act.startActivity(prepareIntent)
                        promise.resolve(false)  // false = user must approve, JS will call startVpn again
                        return
                    } catch (_: Throwable) { /* fall through */ }
                }
                prepareIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(prepareIntent)
                promise.resolve(false)
            } else {
                // Permission already granted — start the service.
                val svc = Intent(ctx, IronVpnService::class.java)
                ctx.startService(svc)
                promise.resolve(true)
            }
        } catch (e: Throwable) {
            promise.reject("VPN_START_FAILED", e.message, e)
        }
    }

    @ReactMethod
    fun stopVpn(promise: Promise) {
        val svc = Intent(ctx, IronVpnService::class.java).apply { action = IronVpnService.ACTION_STOP }
        ctx.startService(svc)
        promise.resolve(true)
    }

    // ---- Device Admin ----
    @ReactMethod
    fun isDeviceAdminActive(promise: Promise) {
        val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val cn = ComponentName(ctx, IronDeviceAdminReceiver::class.java)
        promise.resolve(dpm.isAdminActive(cn))
    }

    @ReactMethod
    fun requestDeviceAdmin(promise: Promise) {
        try {
            val cn = ComponentName(ctx, IronDeviceAdminReceiver::class.java)
            val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, cn)
                .putExtra(
                    DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                    "IronLock needs admin to prevent uninstall during Nuclear locks."
                )

            // Prefer the foreground Activity — many Samsung/OneUI devices
            // silently drop startActivity calls made from a non-Activity context.
            val act: Activity? = getCurrentActivity()
            if (act != null) {
                try {
                    act.startActivity(intent)
                    promise.resolve(null)
                    return
                } catch (_: Throwable) { /* fall through to application context */ }
            }

            // Fallback: application context launch with NEW_TASK
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(intent)
                promise.resolve(null)
                return
            } catch (_: Throwable) { /* fall through to manual Security settings */ }

            // Last-resort fallback: open generic Security Settings page.
            // On Samsung Knox / Android 14+, ACTION_ADD_DEVICE_ADMIN can be
            // blocked. The user can manually enable IronLock under:
            //   Security & privacy → Other security settings → Device admin apps.
            val fallback = Intent(Settings.ACTION_SECURITY_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(fallback)
            promise.resolve(null)
        } catch (e: Throwable) {
            promise.reject("DEVICE_ADMIN_REQUEST_FAILED", e.message, e)
        }
    }

    @ReactMethod
    fun openDeviceAdminSettings(promise: Promise) {
        // Direct route to the Device admin apps list in system Settings.
        // Used as a manual fallback when ACTION_ADD_DEVICE_ADMIN is blocked.
        try {
            val intent = Intent(Settings.ACTION_SECURITY_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            promise.resolve(null)
        } catch (e: Throwable) {
            promise.reject("OPEN_SECURITY_SETTINGS_FAILED", e.message, e)
        }
    }

    // ---- Battery ----
    @ReactMethod
    fun isBatteryOptimizationIgnored(promise: Promise) {
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            promise.resolve(pm.isIgnoringBatteryOptimizations(ctx.packageName))
        } else {
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun requestBatteryOptimizationExemption(promise: Promise) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                .setData(Uri.parse("package:${ctx.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
        }
        promise.resolve(null)
    }

    // ---- Overlay ----
    @ReactMethod
    fun isOverlayPermissionGranted(promise: Promise) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            promise.resolve(Settings.canDrawOverlays(ctx))
        } else {
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun requestOverlayPermission(promise: Promise) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
                .setData(Uri.parse("package:${ctx.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
        }
        promise.resolve(null)
    }

    // ---- Lock state sync ----
    @ReactMethod
    fun setBlockedPackages(packages: ReadableArray, promise: Promise) {
        val set = mutableSetOf<String>()
        for (i in 0 until packages.size()) set.add(packages.getString(i) ?: "")
        set.remove("")
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
            .edit().putStringSet("blocked", set).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setWhitelistPackages(packages: ReadableArray, promise: Promise) {
        val set = mutableSetOf<String>()
        for (i in 0 until packages.size()) set.add(packages.getString(i) ?: "")
        set.remove("")
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
            .edit().putStringSet("whitelist", set).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setLockActive(active: Boolean, endsAtEpochMs: Double, promise: Promise) {
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE).edit()
            .putBoolean("lock_active", active)
            .putLong("ends_at_ms", endsAtEpochMs.toLong())
            .apply()
        if (active) {
            ctx.startService(Intent(ctx, IronLockForegroundService::class.java))
        }
        promise.resolve(null)
    }

    @ReactMethod
    fun getInstalledApps(promise: Promise) {
        val pm = ctx.packageManager
        val list = pm.getInstalledApplications(0)
        val arr = Arguments.createArray()
        for (app in list) {
            if (app.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM != 0) continue
            val m = Arguments.createMap()
            m.putString("packageName", app.packageName)
            m.putString("appName", pm.getApplicationLabel(app).toString())
            arr.pushMap(m)
        }
        promise.resolve(arr)
    }
}
