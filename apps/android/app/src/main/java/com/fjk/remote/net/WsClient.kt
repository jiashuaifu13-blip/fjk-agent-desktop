package com.fjk.remote.net

import android.os.SystemClock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlin.random.Random

/** One monotonically increasing attempt ID per socket, not per reconnect loop. */
class WsClient(
    private val scope: CoroutineScope,
    private val opened: (Long) -> Unit,
    private val received: (Long, String, Long) -> Unit,
    private val lost: (Long, String, Boolean) -> Unit
) {
    private val client = OkHttpClient.Builder()
        .pingInterval(25, TimeUnit.SECONDS)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private val lock = Any()
    private var socket: WebSocket? = null
    private var endpoint: String? = null
    private var bearer: String? = null
    private var retry: Job? = null
    private var watchdog: Job? = null
    private var generation = 0L
    private var stopped = true
    private var open = false
    private var ready = false
    private var failures = 0

    fun connect(url: String, bearer: String? = null) = synchronized(lock) {
        stopLocked()
        stopped = false
        failures = 0
        endpoint = url
        this.bearer = bearer
        openLocked()
    }

    private fun openLocked() {
        val url = endpoint ?: return
        val epoch = ++generation
        open = false
        ready = false
        // Bound both HTTP upgrade and the full Gateway challenge/connect phase.
        armWatchdog(epoch, 25_000, "中继连接超时")
        // 设备令牌走 Authorization 头，不再拼进 URL（URL 会进 nginx access log）。
        // 重连走的也是这里，因此 header 会随每次 openLocked 一起重建。
        val request = Request.Builder().url(url).apply {
            bearer?.let { header("Authorization", "Bearer $it") }
        }.build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) = synchronized(lock) {
                if (!current(epoch)) { webSocket.cancel(); return@synchronized }
                open = true
                armWatchdog(epoch, 20_000, "Gateway 握手超时")
                opened(epoch)
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                val at = SystemClock.elapsedRealtimeNanos()
                synchronized(lock) { if (current(epoch) && open) received(epoch, text, at) }
            }
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = Unit
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                fail(epoch, "WebSocket closed ($code)", false)
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                fail(epoch, "WebSocket closed ($code)", false)
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                // Do not log Throwable.message: it may contain the token-bearing URL.
                val status = response?.code
                fail(epoch, when (status) {
                    401, 403 -> "中继鉴权失败，请检查配对或凭证"
                    409 -> "另一设备正在连接，等待释放"
                    503 -> "PC Agent 暂时离线，正在重试"
                    null -> "网络连接中断，正在重试"
                    else -> "中继 HTTP $status，正在重试"
                }, status == 401 || status == 403)
            }
        })
    }

    private fun current(epoch: Long) = !stopped && epoch == generation

    private fun armWatchdog(epoch: Long, ms: Long, reason: String) {
        watchdog?.cancel()
        watchdog = scope.launch {
            delay(ms)
            synchronized(lock) { if (current(epoch) && !ready) failLocked(epoch, reason, false) }
        }
    }

    /** Gateway accepted connect; bound the subsequent subscription/history recovery. */
    fun beginRestore(epoch: Long): Boolean = synchronized(lock) {
        if (!current(epoch) || !open) return@synchronized false
        armWatchdog(epoch, 70_000, "会话恢复超时")
        true
    }

    /** Only handshake plus session restoration resets the exponential backoff. */
    fun markReady(epoch: Long): Boolean = synchronized(lock) {
        if (!current(epoch) || !open) return@synchronized false
        ready = true
        failures = 0
        watchdog?.cancel()
        watchdog = null
        true
    }

    fun fail(epoch: Long, reason: String, permanent: Boolean = false) = synchronized(lock) {
        failLocked(epoch, reason, permanent)
    }

    private fun failLocked(epoch: Long, reason: String, permanent: Boolean) {
        if (!current(epoch)) return
        // Invalidate before cancel: duplicate onClosing/onFailure cannot schedule retries.
        val fence = ++generation
        open = false
        ready = false
        watchdog?.cancel(); watchdog = null
        retry?.cancel(); retry = null
        socket?.cancel(); socket = null
        stopped = permanent
        lost(epoch, reason, permanent)
        if (permanent) return
        val shift = min(failures, 5)
        failures = min(failures + 1, 6)
        val waitMs = min(30_000L, 1000L shl shift) + Random.nextLong(0, 400)
        retry = scope.launch {
            delay(waitMs)
            synchronized(lock) { if (!stopped && generation == fence) openLocked() }
        }
    }

    fun send(epoch: Long, text: String): Boolean = synchronized(lock) {
        current(epoch) && open && socket?.send(text) == true
    }

    private fun stopLocked() {
        stopped = true
        generation++
        ready = false; open = false
        retry?.cancel(); retry = null
        watchdog?.cancel(); watchdog = null
        socket?.cancel(); socket = null
        endpoint = null
        bearer = null
    }

    fun close() = synchronized(lock) { stopLocked() }
    fun shutdown() {
        close()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }
}
