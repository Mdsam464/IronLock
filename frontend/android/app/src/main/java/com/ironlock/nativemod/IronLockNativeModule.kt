package com.ironlock.nativemod

import android.app.Activity
import android.app.AppOpsManager
import android.app.admin.DevicePolicyManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.os.Build
import android.os.PowerManager
import android.os.Process
import java.util.Calendar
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

            // Both the master switch and our actual service must be confirmed.
            // An OEM returning an empty list is unknown, never an enabled grant.
            val granted = master == 1 && listed
            promise.resolve(granted)
        } catch (e: Throwable) {
            // An unreadable grant must never appear enabled in onboarding.
            promise.resolve(false)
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
    // The VPN sinkhole has been retired. Browser/app-store blocking happens at
    // the AccessibilityService package level (un-bypassable) and the in-app
    // Safe Browser filters URLs directly. These three @ReactMethods are kept
    // as no-ops to remain wire-compatible with any older JS that may still
    // reference them; they always resolve `false` and do nothing.
    @ReactMethod
    fun isVpnRunning(promise: Promise) {
        promise.resolve(false)
    }

    @ReactMethod
    fun startVpn(domains: ReadableArray, promise: Promise) {
        promise.resolve(false)
    }

    @ReactMethod
    fun stopVpn(promise: Promise) {
        promise.resolve(true)
    }

    // ---- Usage Stats (PACKAGE_USAGE_STATS) ----
    // Uses UsageStatsManager to compute screen-time + pickups. Requires the
    // user to grant "Usage Access" in Android Settings first (Special Access).
    @ReactMethod
    fun isUsageStatsGranted(promise: Promise) {
        try {
            val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.packageName
                )
            }
            promise.resolve(mode == AppOpsManager.MODE_ALLOWED)
        } catch (e: Throwable) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openUsageAccessSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
            promise.resolve(null)
        } catch (e: Throwable) {
            promise.reject("USAGE_ACCESS_OPEN_FAILED", e.message, e)
        }
    }

    @ReactMethod
    fun getUsageStats(days: Int, promise: Promise) {
        try {
            val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val pm = ctx.packageManager

            val now = System.currentTimeMillis()
            val cal = Calendar.getInstance().apply {
                timeInMillis = now
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val startOfToday = cal.timeInMillis
            val nDays = if (days > 0) days else 7
            val startWindow = startOfToday - (nDays - 1) * 86400000L

            // -------- Per-app aggregation (over the window) --------
            val stats = usm.queryUsageStats(
                UsageStatsManager.INTERVAL_DAILY,
                startWindow,
                now
            ) ?: emptyList()

            val appTotals = mutableMapOf<String, Long>()
            for (s in stats) {
                if (s.packageName == ctx.packageName) continue
                val prev = appTotals[s.packageName] ?: 0L
                appTotals[s.packageName] = prev + s.totalTimeInForeground
            }
            val topPkgs = appTotals.entries
                .sortedByDescending { it.value }
                .take(8)

            val topAppsArr = Arguments.createArray()
            for (entry in topPkgs) {
                val label = try {
                    val ai: ApplicationInfo = pm.getApplicationInfo(entry.key, 0)
                    pm.getApplicationLabel(ai).toString()
                } catch (_: Throwable) { entry.key }
                val m = Arguments.createMap()
                m.putString("package", entry.key)
                m.putString("appName", label)
                m.putDouble("totalTimeMs", entry.value.toDouble())
                topAppsArr.pushMap(m)
            }

            // -------- Daily breakdown (last 7 days, Sun..Sat) --------
            val weeklyHours = Arguments.createArray()
            var totalHours = 0.0
            var longestDay = 0.0
            val dailyTotalsSunSat = DoubleArray(7)
            val calDay = Calendar.getInstance()
            for (i in 0 until 7) {
                calDay.timeInMillis = now
                calDay.set(Calendar.HOUR_OF_DAY, 0); calDay.set(Calendar.MINUTE, 0)
                calDay.set(Calendar.SECOND, 0); calDay.set(Calendar.MILLISECOND, 0)
                calDay.add(Calendar.DAY_OF_YEAR, -(6 - i))
                val dayStart = calDay.timeInMillis
                val dayEnd = dayStart + 86400000L - 1
                val ds = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, dayStart, dayEnd)
                var sumMs = 0L
                if (ds != null) for (s in ds) {
                    if (s.packageName == ctx.packageName) continue
                    sumMs += s.totalTimeInForeground
                }
                val hrs = sumMs / 3600000.0
                dailyTotalsSunSat[i] = hrs
                totalHours += hrs
                if (hrs > longestDay) longestDay = hrs
            }
            for (h in dailyTotalsSunSat) weeklyHours.pushDouble(h)

            // -------- Pickups (unlocks) via UsageEvents ACTIVITY_RESUMED bursts --------
            var totalPickups = 0
            val evStart = now - 7 * 86400000L
            val events = usm.queryEvents(evStart, now)
            val ev = UsageEvents.Event()
            var lastPkg: String? = null
            while (events.hasNextEvent()) {
                events.getNextEvent(ev)
                if (ev.eventType == UsageEvents.Event.ACTIVITY_RESUMED) {
                    if (ev.packageName != lastPkg) {
                        totalPickups += 1
                        lastPkg = ev.packageName
                    }
                }
            }

            val avgHours = totalHours / 7.0
            val avgPickups = totalPickups / 7

            val result = Arguments.createMap()
            result.putDouble("avgHoursPerDay", avgHours)
            result.putInt("avgPickupsPerDay", avgPickups)
            result.putDouble("longestDayHours", longestDay)
            result.putArray("weeklyHours", weeklyHours)
            result.putArray("topApps", topAppsArr)
            promise.resolve(result)
        } catch (e: Throwable) {
            promise.reject("USAGE_STATS_FAILED", e.message, e)
        }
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

    // ---- Impulse Break (per-app pause when no lock is active) ----
    // The accessibility service watches these packages and deep-links into the
    // RN Impulse Break screen when one is opened. Empty set disables the gate.
    @ReactMethod
    fun setImpulseApps(packages: ReadableArray, promise: Promise) {
        val set = mutableSetOf<String>()
        for (i in 0 until packages.size()) set.add(packages.getString(i) ?: "")
        set.remove("")
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
            .edit().putStringSet("impulse_apps", set).apply()
        promise.resolve(null)
    }

    // Called from JS when the user taps "Open anyway" after the pause. Sets a
    // short grace window so returning to the broker doesn't re-trigger, then
    // relaunches the broker app for them.
    @ReactMethod
    fun allowImpulseApp(pkg: String, graceSeconds: Double, promise: Promise) {
        val grace = if (graceSeconds > 0) graceSeconds.toLong() else 90L
        ctx.getSharedPreferences("ironlock", Context.MODE_PRIVATE).edit()
            .putLong("impulse_grace_until", System.currentTimeMillis() + grace * 1000L)
            .apply()
        try {
            val launch = ctx.packageManager.getLaunchIntentForPackage(pkg)
            launch?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (launch != null) ctx.startActivity(launch)
        } catch (_: Throwable) {}
        promise.resolve(null)
    }

    // ---- Usage access (Personal Trading Limits: real broker-app time) ----
    // Permission check + settings deep-link already exist above
    // (isUsageStatsGranted / openUsageAccessSettings).

    // Total foreground time (ms) today for the given packages.
    @ReactMethod
    fun getTradingAppUsageMs(packages: ReadableArray, promise: Promise) {
        try {
            val wanted = mutableSetOf<String>()
            for (i in 0 until packages.size()) wanted.add(packages.getString(i) ?: "")
            wanted.remove("")
            val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val cal = Calendar.getInstance()
            cal.set(Calendar.HOUR_OF_DAY, 0)
            cal.set(Calendar.MINUTE, 0)
            cal.set(Calendar.SECOND, 0)
            cal.set(Calendar.MILLISECOND, 0)
            val start = cal.timeInMillis
            val end = System.currentTimeMillis()
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end)
            var total = 0L
            if (stats != null) {
                for (us in stats) {
                    if (wanted.contains(us.packageName)) total += us.totalTimeInForeground
                }
            }
            promise.resolve(total.toDouble())
        } catch (_: Throwable) {
            promise.resolve(0.0)
        }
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

    // ---- Anti-trial-abuse fingerprint ----
    // Returns SHA256 of Settings.Secure.ANDROID_ID scoped with the app's
    // package name so it can NEVER be reused/replayed across apps.
    //
    // Since Android 8.0 (API 26), ANDROID_ID is scoped by app-signing-key
    // + user + device. It SURVIVES uninstall/reinstall of the same signed
    // APK — which is exactly what we need to detect trial-restart abuse.
    // It only rotates on factory reset (acceptable — high friction).
    //
    // We hash it (SHA-256) with a per-app salt so the raw ANDROID_ID never
    // leaves the device and can't be correlated across apps. The backend
    // stores only the hash and uses it as a one-way trial-eligibility key.
    @ReactMethod
    fun getInstallFingerprint(promise: Promise) {
        try {
            val raw = Settings.Secure.getString(
                ctx.contentResolver, Settings.Secure.ANDROID_ID,
            ) ?: ""
            if (raw.isEmpty() || raw == "9774d56d682e549c") {
                // Known bad value returned on some emulators / factory-reset
                // devices. Refuse to fingerprint rather than salt a garbage
                // ID (would false-positive-block many users).
                promise.resolve(null)
                return
            }
            // Salt with the app package so the same device across two
            // different apps produces two different fingerprints.
            val salted = "ironlock:${ctx.packageName}:$raw"
            val bytes = java.security.MessageDigest.getInstance("SHA-256")
                .digest(salted.toByteArray(Charsets.UTF_8))
            val hex = bytes.joinToString("") { "%02x".format(it) }
            promise.resolve(hex)
        } catch (_: Throwable) {
            promise.resolve(null)
        }
    }
}
