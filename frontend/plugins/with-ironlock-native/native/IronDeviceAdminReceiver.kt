package com.ironlock.nativemod

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import android.widget.Toast

/**
 * Receives Device Admin lifecycle callbacks. While `lock_active` flag is true,
 * disabling Admin is blocked at the OS level — Android shows a system warning
 * before allowing disable, and the JS app's "Deactivate Admin" button is also
 * disabled until the server confirms lock end.
 */
class IronDeviceAdminReceiver : DeviceAdminReceiver() {
    private val TAG = "IronDeviceAdmin"

    override fun onEnabled(context: Context, intent: Intent) {
        Log.i(TAG, "Device admin enabled")
        Toast.makeText(context, "IronLock Admin enabled — uninstall protected", Toast.LENGTH_LONG).show()
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
        val prefs = context.getSharedPreferences("ironlock", Context.MODE_PRIVATE)
        val locked = prefs.getBoolean("lock_active", false)
        return if (locked) {
            "A Nuclear Lock is active. Admin can only be deactivated after the timer expires."
        } else {
            "Disabling IronLock Admin will allow uninstall."
        }
    }

    override fun onDisabled(context: Context, intent: Intent) {
        Log.i(TAG, "Device admin disabled")
    }
}
