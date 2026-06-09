package com.ironlock.nativemod

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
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
        if (!prefs.getBoolean("lock_active", false)) return

        // -------------------------------------------------------------
        // SELF-EXPIRY: even if the React Native lock-active screen is
        // never reopened (user closed the app, rebooted the phone, etc.),
        // the lock must auto-release once the duration elapses. We compare
        // the server-anchored ends_at_ms (set by the JS at lockStart time)
        // against the local clock. The local clock can be wound back, but
        // that only EXTENDS the lock — it can't shorten it (cheat-proof).
        // -------------------------------------------------------------
        val endsAt = prefs.getLong("ends_at_ms", 0L)
        if (endsAt > 0L && System.currentTimeMillis() >= endsAt) {
            Log.i(TAG, "Lock expired at $endsAt — auto-unlocking")
            prefs.edit()
                .putBoolean("lock_active", false)
                .putLong("ends_at_ms", 0L)
                .apply()
            // Stop the foreground service + VPN gracefully on expiry.
            try {
                stopService(Intent(this, IronLockForegroundService::class.java))
            } catch (_: Throwable) {}
            try {
                val vpn = Intent(this, IronVpnService::class.java)
                    .setAction(IronVpnService.ACTION_STOP)
                stopService(vpn)
            } catch (_: Throwable) {}
            return
        }

        val pkg = ev.packageName?.toString() ?: return
        val whitelist = prefs.getStringSet("whitelist", emptySet()) ?: emptySet()
        val blocked = prefs.getStringSet("blocked", emptySet()) ?: emptySet()

        if (whitelist.contains(pkg)) return

        // 0. ANTI-UNINSTALL — block ANY uninstall-confirmation dialog,
        //    no matter which OEM's package installer is showing it.
        //    Long-pressing the IronLock icon → "Uninstall" → confirmation
        //    runs in this process (NOT in Settings), so without this guard
        //    the user could just dismiss the lock via this path.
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

        // 2. Settings monitor — block sensitive sub-screens (Samsung uses
        //    com.samsung.android.settings; covered by the contains() check).
        if (pkg == "com.android.settings" ||
            pkg == "com.samsung.android.settings" ||
            pkg.contains("settings")) {
            val root = rootInActiveWindow ?: return
            if (containsSensitiveKeyword(root)) {
                triggerLockOverlay(pkg)
            }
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

    override fun onInterrupt() {
        Log.w(TAG, "Accessibility service interrupted")
    }
}
