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
        val enabledServices = Settings.Secure.getString(
            ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: ""
        promise.resolve(enabledServices.contains("IronLockAccessibilityService"))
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
        val set = mutableSetOf<String>()
        for (i in 0 until domains.size()) set.add(domains.getString(i) ?: "")
        set.remove("")
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
            .edit().putStringSet("blocked_domains", set).apply()

        val prepareIntent = VpnService.prepare(ctx)
        if (prepareIntent != null) {
            prepareIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(prepareIntent)
            promise.resolve(false) // user must grant
        } else {
            val svc = Intent(ctx, IronVpnService::class.java)
            ctx.startService(svc)
            promise.resolve(true)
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
        val cn = ComponentName(ctx, IronDeviceAdminReceiver::class.java)
        val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
            .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, cn)
            .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                "IronLock needs admin to prevent uninstall during Nuclear locks.")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        promise.resolve(null)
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
