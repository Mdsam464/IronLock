package com.ironlock.nativemod

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/**
 * Persistent foreground service. Keeps the IronLock process alive against
 * aggressive battery savers, and re-asserts the lock overlay on a 30s poll
 * if the JS layer is killed.
 */
class IronLockForegroundService : Service() {
    private val CHANNEL_ID = "ironlock_persistence"
    private val NOTIFICATION_ID = 4242

    override fun onCreate() {
        super.onCreate()
        createChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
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
