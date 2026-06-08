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

    // Keywords flagged inside the Settings app (any locale's variants should be added here).
    private val SETTINGS_DANGER_KEYWORDS = listOf(
        "uninstall", "app info", "app management", "storage", "clear data",
        "accessibility", "device admin", "force stop", "disable"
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

        val pkg = ev.packageName?.toString() ?: return
        val whitelist = prefs.getStringSet("whitelist", emptySet()) ?: emptySet()
        val blocked = prefs.getStringSet("blocked", emptySet()) ?: emptySet()

        if (whitelist.contains(pkg)) return

        // 1. Direct blocked app match
        if (blocked.contains(pkg)) {
            triggerLockOverlay(pkg)
            return
        }

        // 2. Settings monitor — only block sensitive sub-screens
        if (pkg == "com.android.settings" || pkg.contains("settings")) {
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
