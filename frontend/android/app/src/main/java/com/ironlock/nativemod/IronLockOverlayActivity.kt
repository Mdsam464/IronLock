package com.ironlock.nativemod

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import android.view.Gravity

/**
 * Full-screen overlay shown when a blocked app or sensitive Settings page opens.
 * Minimal native UI to keep it fast — the polished UI is in JS (lock-preview.tsx).
 */
class IronLockOverlayActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD,
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
        )

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#050505"))
            setPadding(48, 48, 48, 48)
        }

        val title = TextView(this).apply {
            text = "VAULT IS SEALED"
            setTextColor(Color.WHITE)
            textSize = 28f
            gravity = Gravity.CENTER
        }
        val sub = TextView(this).apply {
            text = "You committed to this. Return when the timer expires."
            setTextColor(Color.parseColor("#A3A3A3"))
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 0)
        }

        layout.addView(title)
        layout.addView(sub)
        setContentView(layout)
    }

    override fun onBackPressed() {
        // Swallow back press — the overlay cannot be dismissed.
    }
}
