package com.ironlock.nativemod

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * Persistent foreground service. Two jobs:
 *   1. Keep the IronLock process alive against aggressive Samsung/Xiaomi battery savers
 *      by showing an ongoing notification (required by Android 8+ for background work).
 *   2. Run a 30-second BACKUP EXPIRY POLL — when the lock duration elapses, clear
 *      the SharedPreferences flags and stop the VPN, even if the user never re-opens
 *      the IronLock app. This is the safety net for "lock didn't release after timer
 *      expired" — without it, killing the app would leave the device locked forever.
 */
class IronLockForegroundService : Service() {
    private val TAG = "IronLockFG"
    private val CHANNEL_ID = "ironlock_persistence"
    private val NOTIFICATION_ID = 4242
    private val POLL_INTERVAL_MS = 30_000L

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var prefs: SharedPreferences

    private val expiryPoll = object : Runnable {
        override fun run() {
            try {
                val active = prefs.getBoolean("lock_active", false)
                val endsAt = prefs.getLong("ends_at_ms", 0L)
                if (active && endsAt > 0L && System.currentTimeMillis() >= endsAt) {
                    Log.i(TAG, "Backup expiry poll fired — auto-unlocking")
                    prefs.edit()
                        .putBoolean("lock_active", false)
                        .putLong("ends_at_ms", 0L)
                        .apply()
                    // Stop VPN
                    try {
                        val vpnStop = Intent(this@IronLockForegroundService, IronVpnService::class.java)
                            .setAction(IronVpnService.ACTION_STOP)
                        stopService(vpnStop)
                    } catch (_: Throwable) {}
                    // Self-destruct
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return
                }
                // If lock_active flipped to false from JS, still self-destruct.
                if (!active) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return
                }
            } catch (e: Throwable) {
                Log.w(TAG, "expiry poll err: ${e.message}")
            }
            handler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        prefs = getSharedPreferences("ironlock", Context.MODE_PRIVATE)
        createChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        // Kick off the backup expiry poll.
        handler.postDelayed(expiryPoll, POLL_INTERVAL_MS)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(expiryPoll)
        super.onDestroy()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID, "IronLock", NotificationManager.IMPORTANCE_LOW
            )
            ch.description = "Keeps your Nuclear Lock alive."
            mgr.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("IronLock is Active")
            .setContentText("Your discipline is being protected.")
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setOngoing(true)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
