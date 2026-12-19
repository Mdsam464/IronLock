package com.ironlock.nativemod

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.util.Log

/**
 * Core engine. Listens for foreground window changes and, when a blocked app or a
 * sensitive Settings page is detected, launches the lock overlay (or sends the user home).
 *
 * Active blocklist + whitelist are read from SharedPreferences (written from JS via the
 * IronLockNativeModule).
 */
class IronLockAccessibilityService : AccessibilityService() {
    private val TAG = "IronLockA11y"
    private lateinit var prefs: SharedPreferences

    // Keywords flagged inside Settings / App Info pages (English).
    private val SETTINGS_DANGER_KEYWORDS = listOf(
        "uninstall", "app info", "app management", "storage", "clear data",
        "accessibility", "device admin", "force stop", "disable",
        "ironlock"  // any page that mentions IronLock during a lock is suspicious
    )

    // Package installer variants across OEMs — these show the system
    // "Do you want to uninstall this app?" confirmation dialog. On Samsung
    // OneUI specifically this is com.samsung.android.packageinstaller.
    private val UNINSTALL_HANDLER_PACKAGES = setOf(
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.samsung.android.packageinstaller",
        "com.miui.packageinstaller",
        "com.huawei.android.packageinstaller",
        "com.oppo.packageinstaller",
        "com.vivo.packageinstaller",
        "com.coloros.packageinstaller",
        "com.oneplus.packageinstaller",
    )

    override fun onServiceConnected() {
        super.onServiceConnected()
        prefs = getSharedPreferences("ironlock", Context.MODE_PRIVATE)

        val info = AccessibilityServiceInfo()
        info.eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED
        info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
        info.notificationTimeout = 100
        info.flags = AccessibilityServiceInfo.DEFAULT or
            AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        serviceInfo = info
        Log.i(TAG, "IronLock Accessibility connected")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val ev = event ?: return
        val pkg = ev.packageName?.toString() ?: return
        val whitelist = prefs.getStringSet("whitelist", emptySet()) ?: emptySet()
        if (whitelist.contains(pkg)) return

        var lockActive = prefs.getBoolean("lock_active", false)

        // -------------------------------------------------------------
        // SELF-EXPIRY: even if the React Native lock-active screen is
        // never reopened (user closed the app, rebooted the phone, etc.),
        // the lock must auto-release once the duration elapses. We compare
        // the server-anchored ends_at_ms (set by the JS at lockStart time)
        // against the local clock. The local clock can be wound back, but
        // that only EXTENDS the lock — it can't shorten it (cheat-proof).
        // -------------------------------------------------------------
        if (lockActive) {
            val endsAt = prefs.getLong("ends_at_ms", 0L)
            if (endsAt > 0L && System.currentTimeMillis() >= endsAt) {
                Log.i(TAG, "Lock expired at $endsAt — auto-unlocking")
                prefs.edit()
                    .putBoolean("lock_active", false)
                    .putLong("ends_at_ms", 0L)
                    .apply()
                try {
                    stopService(Intent(this, IronLockForegroundService::class.java))
                } catch (_: Throwable) {}
                lockActive = false
            }
        }

        // =============================================================
        // HARD BLOCK (only while a lock is active) — the overlay cannot
        // be dismissed; this is the Nuclear enforcement path.
        // =============================================================
        if (lockActive) {
            val blocked = prefs.getStringSet("blocked", emptySet()) ?: emptySet()

            // 0. ANTI-UNINSTALL — block ANY uninstall-confirmation dialog,
            //    no matter which OEM's package installer is showing it.
            if (UNINSTALL_HANDLER_PACKAGES.contains(pkg) || pkg.contains("packageinstaller")) {
                Log.i(TAG, "Package installer detected ($pkg) — blocking uninstall flow")
                triggerLockOverlay(pkg)
                return
            }

            // 1. Direct blocked app match
            if (blocked.contains(pkg)) {
                triggerLockOverlay(pkg)
                return
            }

            // 2. Settings monitor — block sensitive sub-screens.
            if (pkg == "com.android.settings" ||
                pkg == "com.samsung.android.settings" ||
                pkg.contains("settings")) {
                val root = rootInActiveWindow ?: return
                if (containsSensitiveKeyword(root)) {
                    triggerLockOverlay(pkg)
                }
            }
            return
        }

        // =============================================================
        // IMPULSE BREAK GATE (runs when NO lock is active). When the user
        // opens one of their chosen broker apps, pop up the intentional
        // interruption screen in React Native. Unlike the hard block, the
        // user can choose "Open anyway" (unless Strict Mode is on), so this
        // is deliberate friction — not an un-bypassable lock.
        // =============================================================
        val impulseApps = prefs.getStringSet("impulse_apps", emptySet()) ?: emptySet()
        if (impulseApps.contains(pkg)) {
            val now = System.currentTimeMillis()
            // Grace window set right after "Open anyway" so returning to the
            // broker doesn't immediately re-trigger the pause.
            if (now < prefs.getLong("impulse_grace_until", 0L)) return
            // Debounce repeated window events for the same app.
            val lastPkg = prefs.getString("impulse_last_pkg", "") ?: ""
            val lastTs = prefs.getLong("impulse_last_ts", 0L)
            if (pkg == lastPkg && now - lastTs < 3000L) return
            prefs.edit()
                .putString("impulse_last_pkg", pkg)
                .putLong("impulse_last_ts", now)
                .apply()
            triggerImpulseBreak(pkg)
        }
    }

    private fun containsSensitiveKeyword(node: AccessibilityNodeInfo): Boolean {
        val text = node.text?.toString()?.lowercase().orEmpty() +
            " " + node.contentDescription?.toString()?.lowercase().orEmpty()
        if (SETTINGS_DANGER_KEYWORDS.any { text.contains(it) }) return true
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (containsSensitiveKeyword(child)) return true
        }
        return false
    }

    private fun triggerLockOverlay(reason: String) {
        Log.i(TAG, "Triggering overlay due to package $reason")
        // Send user back to home, then launch overlay activity over it.
        val home = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_HOME)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        startActivity(home)

        val overlay = Intent(this, IronLockOverlayActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_HISTORY
            putExtra("reason_package", reason)
        }
        startActivity(overlay)
    }

    /**
     * Deep-link into the React Native Impulse Break screen for a broker app the
     * user chose to guard. Unlike the hard overlay we do NOT send the user home
     * first — finishing/returning from the pause then re-surfaces whatever they
     * were on. "Open anyway" in JS calls allowImpulseApp() which sets the grace
     * window and relaunches the broker.
     */
    private fun triggerImpulseBreak(pkg: String) {
        Log.i(TAG, "Triggering impulse break for $pkg")
        val uri = Uri.parse("ironlock://impulse-break?source=native&open=1&site=$pkg")
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(packageName)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(intent)
        } catch (_: Throwable) {
            // Fallback: just bring IronLock to the front.
            try {
                val launch = packageManager.getLaunchIntentForPackage(packageName)
                launch?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (launch != null) startActivity(launch)
            } catch (_: Throwable) {}
        }
    }

    override fun onInterrupt() {
        Log.w(TAG, "Accessibility service interrupted")
    }
}
