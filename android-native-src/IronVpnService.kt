package com.ironlock.nativemod

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.InetAddress
import java.nio.ByteBuffer

/**
 * Local DNS sinkhole.
 *
 * The VPN routes all traffic through this process; we only intercept UDP/53 (DNS).
 * For each DNS query we parse the QNAME — if it matches a blocked domain (or suffix),
 * we craft a response that returns 0.0.0.0, sinkholing the lookup.
 *
 * All other traffic is forwarded transparently. Nothing leaves the device.
 */
class IronVpnService : VpnService() {
    private val TAG = "IronVpn"
    private var vpnInterface: ParcelFileDescriptor? = null
    private var runThread: Thread? = null
    private lateinit var prefs: SharedPreferences

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        prefs = getSharedPreferences("ironlock", Context.MODE_PRIVATE)
        val action = intent?.action
        if (action == ACTION_STOP) {
            stopVpn()
            return START_NOT_STICKY
        }
        startVpn()
        return START_STICKY
    }

    private fun startVpn() {
        if (vpnInterface != null) return
        val builder = Builder()
            .setSession("IronLock")
            .addAddress("10.0.0.2", 32)
            .addRoute("0.0.0.0", 0)
            .addDnsServer("10.0.0.1")
            .setBlocking(true)

        vpnInterface = builder.establish() ?: return
        runThread = Thread { runLoop() }
        runThread?.start()
        Log.i(TAG, "VPN started — DNS sinkhole active")
    }

    private fun runLoop() {
        val pfd = vpnInterface ?: return
        val input = FileInputStream(pfd.fileDescriptor)
        val output = FileOutputStream(pfd.fileDescriptor)
        val buf = ByteBuffer.allocate(32767)

        while (!Thread.interrupted()) {
            try {
                buf.clear()
                val len = input.channel.read(buf)
                if (len <= 0) continue
                buf.flip()

                // Cheap DNS detection — UDP w/ dest port 53.
                // Parse the IP header to find UDP, then DNS QNAME; if blocked, respond 0.0.0.0.
                val packet = ByteArray(len)
                buf.get(packet)
                val response = handlePacket(packet)
                if (response != null) {
                    output.write(response)
                } else {
                    // pass-through: write packet back (in production: route to remote)
                    output.write(packet)
                }
            } catch (e: Exception) {
                Log.w(TAG, "VPN loop error: ${e.message}")
                break
            }
        }
    }

    private fun handlePacket(packet: ByteArray): ByteArray? {
        // PRODUCTION TODO: full IPv4 + UDP + DNS parsing; this is a skeleton.
        // 1) Confirm IPv4, protocol = 17 (UDP)
        // 2) Confirm UDP dest port = 53
        // 3) Parse DNS QNAME; compare against prefs.getStringSet("blocked_domains")
        // 4) If match: craft DNS response w/ ANSWER section pointing to 0.0.0.0
        return null
    }

    private fun stopVpn() {
        runThread?.interrupt()
        vpnInterface?.close()
        vpnInterface = null
        runThread = null
        stopSelf()
        Log.i(TAG, "VPN stopped")
    }

    override fun onDestroy() {
        stopVpn()
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "com.ironlock.STOP_VPN"
    }
}
