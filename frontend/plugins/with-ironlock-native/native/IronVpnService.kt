package com.ironlock.nativemod

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

/**
 * IronLock DNS-forwarding VPN.
 *
 * STRATEGY:
 *   - The VPN tells Android "my DNS server is 94.140.14.15" via addDnsServer().
 *     Android then routes every app's DNS queries to that IP.
 *   - We addRoute() ONLY those DNS server IPs so the VPN captures DNS traffic
 *     and nothing else. Non-DNS traffic uses the regular network interface,
 *     unaffected. This keeps general internet fast and reliable.
 *   - For each captured DNS packet we re-emit the query to AdGuard Family DNS
 *     via a protect()ed UDP socket (so it bypasses our own VPN), then write
 *     the response packet back to the tun device.
 *
 * AdGuard Family Protection DNS automatically blocks:
 *   - Adult content (every well-known porn / NSFW domain)
 *   - Malware / phishing
 *   - Tracking + ads
 *
 * Known limitations:
 *   - DoH/DoT in Chrome/Firefox bypasses system DNS. User must disable
 *     "Secure DNS" in browser advanced settings for blocking to be effective.
 *   - Gambling sites are not fully blocked by AdGuard Family — that category
 *     also blocks the browser apps themselves via AccessibilityService.
 *   - IPv6 DNS not handled (rare on cellular; falls back to IPv4).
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
        try {
            val builder = Builder()
                .setSession("IronLock Family DNS")
                .addAddress("10.111.222.1", 24)
                // Tell every app on the device: your DNS server is AdGuard Family.
                .addDnsServer(UPSTREAM_DNS_1)
                .addDnsServer(UPSTREAM_DNS_2)
                // Only route traffic *to* those DNS servers through our VPN.
                // Everything else uses the normal network interface untouched.
                .addRoute(UPSTREAM_DNS_1, 32)
                .addRoute(UPSTREAM_DNS_2, 32)
                .setBlocking(true)
                .setMtu(1500)

            vpnInterface = builder.establish() ?: run {
                Log.w(TAG, "establish() returned null — VPN permission may not be granted")
                stopSelf()
                return
            }
            runThread = Thread { runLoop() }
            runThread?.start()
            Log.i(TAG, "VPN started — DNS forwarding to AdGuard Family DNS")
        } catch (e: Throwable) {
            Log.w(TAG, "startVpn failed: ${e.message}")
            stopSelf()
        }
    }

    private fun runLoop() {
        val pfd = vpnInterface ?: return
        val tunInput = FileInputStream(pfd.fileDescriptor)
        val tunOutput = FileOutputStream(pfd.fileDescriptor)
        val readBuf = ByteArray(MAX_PACKET)

        while (!Thread.interrupted()) {
            try {
                val len = tunInput.read(readBuf)
                if (len < 28) continue  // shortest IPv4+UDP+DNS header = 20+8

                // ---- Parse IPv4 header ----
                val version = (readBuf[0].toInt() shr 4) and 0x0F
                if (version != 4) continue
                val ihl = (readBuf[0].toInt() and 0x0F) * 4
                if (ihl < 20 || ihl > len) continue
                val protocol = readBuf[9].toInt() and 0xFF
                if (protocol != 17) continue  // UDP only

                // ---- UDP header ----
                val dstPort = ((readBuf[ihl + 2].toInt() and 0xFF) shl 8) or
                              (readBuf[ihl + 3].toInt() and 0xFF)
                if (dstPort != 53) continue  // DNS only

                val srcPort = ((readBuf[ihl].toInt() and 0xFF) shl 8) or
                              (readBuf[ihl + 1].toInt() and 0xFF)
                val srcIp = readBuf.copyOfRange(12, 16)
                val dstIp = readBuf.copyOfRange(16, 20)

                val payloadStart = ihl + 8
                val payloadLen = len - payloadStart
                if (payloadLen <= 0) continue

                val dnsPayload = readBuf.copyOfRange(payloadStart, payloadStart + payloadLen)

                // ---- Forward DNS query upstream ----
                val response = forwardDnsQuery(dnsPayload, dstIp) ?: continue

                // ---- Build IPv4 + UDP response packet back to the original requester ----
                val outPacket = buildDnsResponsePacket(
                    srcIp = dstIp,   // packet "from" the DNS server
                    dstIp = srcIp,   // packet "to" the original app
                    srcPort = 53,
                    dstPort = srcPort,
                    payload = response,
                )
                tunOutput.write(outPacket)
            } catch (e: Exception) {
                Log.w(TAG, "loop err: ${e.message}")
                // Don't break — keep serving subsequent packets.
            }
        }
    }

    /** Send DNS payload to AdGuard via a protected socket, return the response payload. */
    private fun forwardDnsQuery(payload: ByteArray, originalDst: ByteArray): ByteArray? {
        return try {
            val socket = DatagramSocket()
            try {
                if (!protect(socket)) {
                    Log.w(TAG, "protect() failed — query would loop back through VPN")
                    return null
                }
                socket.soTimeout = SOCKET_TIMEOUT_MS

                // Prefer the DNS server the app actually queried (so addDnsServer
                // setting is honored); fall back to primary upstream if unreachable.
                val upstreamIp = try {
                    InetAddress.getByAddress(originalDst)
                } catch (_: Throwable) {
                    InetAddress.getByName(UPSTREAM_DNS_1)
                }

                val req = DatagramPacket(payload, payload.size, upstreamIp, 53)
                socket.send(req)

                val respBuf = ByteArray(MAX_PACKET)
                val resp = DatagramPacket(respBuf, respBuf.size)
                socket.receive(resp)
                respBuf.copyOfRange(0, resp.length)
            } finally {
                socket.close()
            }
        } catch (e: Throwable) {
            Log.w(TAG, "forwardDnsQuery failed: ${e.message}")
            null
        }
    }

    /**
     * Hand-craft a complete IPv4 + UDP packet wrapping the DNS response payload.
     * Uses checksum 0 for UDP (allowed by RFC 768 over IPv4).
     */
    private fun buildDnsResponsePacket(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        payload: ByteArray,
    ): ByteArray {
        val ipHeaderLen = 20
        val udpHeaderLen = 8
        val totalLen = ipHeaderLen + udpHeaderLen + payload.size
        val buf = ByteArray(totalLen)

        // ---- IPv4 header ----
        buf[0] = 0x45                                       // version=4, IHL=5
        buf[1] = 0                                          // ToS
        buf[2] = (totalLen shr 8 and 0xFF).toByte()
        buf[3] = (totalLen and 0xFF).toByte()
        buf[4] = 0; buf[5] = 0                              // ID
        buf[6] = 0x40                                       // flags=DF
        buf[7] = 0                                          // frag offset
        buf[8] = 64                                         // TTL
        buf[9] = 17                                         // protocol = UDP
        buf[10] = 0; buf[11] = 0                            // checksum placeholder
        System.arraycopy(srcIp, 0, buf, 12, 4)
        System.arraycopy(dstIp, 0, buf, 16, 4)

        // IP header checksum
        val ipck = computeChecksum(buf, 0, ipHeaderLen)
        buf[10] = (ipck shr 8 and 0xFF).toByte()
        buf[11] = (ipck and 0xFF).toByte()

        // ---- UDP header ----
        buf[20] = (srcPort shr 8 and 0xFF).toByte()
        buf[21] = (srcPort and 0xFF).toByte()
        buf[22] = (dstPort shr 8 and 0xFF).toByte()
        buf[23] = (dstPort and 0xFF).toByte()
        val udpLen = udpHeaderLen + payload.size
        buf[24] = (udpLen shr 8 and 0xFF).toByte()
        buf[25] = (udpLen and 0xFF).toByte()
        buf[26] = 0; buf[27] = 0                            // checksum = 0 (optional over IPv4)

        // ---- Payload ----
        System.arraycopy(payload, 0, buf, ipHeaderLen + udpHeaderLen, payload.size)
        return buf
    }

    /** Standard 16-bit one's-complement IP checksum. */
    private fun computeChecksum(buf: ByteArray, offset: Int, length: Int): Int {
        var sum = 0
        var i = offset
        val end = offset + length
        while (i < end - 1) {
            sum += ((buf[i].toInt() and 0xFF) shl 8) or (buf[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) {
            sum += (buf[i].toInt() and 0xFF) shl 8
        }
        while ((sum shr 16) != 0) {
            sum = (sum and 0xFFFF) + (sum shr 16)
        }
        return sum.inv() and 0xFFFF
    }

    private fun stopVpn() {
        try { runThread?.interrupt() } catch (_: Throwable) {}
        try { vpnInterface?.close() } catch (_: Throwable) {}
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

        // AdGuard Family Protection DNS — blocks adult content, malware, ads, trackers.
        // https://adguard-dns.io/en/public-dns.html
        private const val UPSTREAM_DNS_1 = "94.140.14.15"
        private const val UPSTREAM_DNS_2 = "94.140.15.16"

        private const val MAX_PACKET = 32_767
        private const val SOCKET_TIMEOUT_MS = 5_000
    }
}
