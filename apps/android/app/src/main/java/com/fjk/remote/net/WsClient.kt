package com.fjk.remote.net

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

/** WebSocket transport only; never attaches an Origin header. */
class WsClient(
    private val scope: CoroutineScope,
    private val opened: () -> Unit,
    private val received: (String) -> Unit,
    private val lost: (String) -> Unit
) {
    private val client = OkHttpClient.Builder()
        .pingInterval(25, TimeUnit.SECONDS)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private val lock = Any()
    private var socket: WebSocket? = null
    private var endpoint: String? = null
    private var reconnectJob: Job? = null
    private var generation = 0L
    private var stopped = true
    private var failures = 0

    fun connect(url: String) {
        synchronized(lock) {
            stopped = false
            endpoint = url
            failures = 0
            generation++
            reconnectJob?.cancel()
            socket?.cancel()
            socket = null
            openLocked(generation)
        }
    }

    private fun openLocked(epoch: Long) {
        val url = endpoint ?: return
        val request = Request.Builder().url(url).build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (isActive(epoch)) opened.invoke() else webSocket.close(1000, "superseded")
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                if (isActive(epoch)) received(text)
            }
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                // Protocol is text-only; ignore binary frames.
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                disconnected(epoch, "WebSocket closed ($code): $reason")
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                disconnected(epoch, "WebSocket unavailable: ${t.message ?: t.javaClass.simpleName}")
            }
        })
    }

    private fun isActive(epoch: Long): Boolean = synchronized(lock) {
        !stopped && epoch == generation
    }

    private fun disconnected(epoch: Long, reason: String) {
        synchronized(lock) {
            if (stopped || epoch != generation) return
            socket = null
            lost(reason)
            failures += 1
            val waitMs = min(30_000L, 1000L shl min(failures - 1, 5)) + Random.nextLong(0, 400)
            reconnectJob?.cancel()
            reconnectJob = scope.launch {
                delay(waitMs)
                synchronized(lock) {
                    if (!stopped && epoch == generation) openLocked(epoch)
                }
            }
        }
    }

    fun send(text: String): Boolean = synchronized(lock) { !stopped && socket?.send(text) == true }

    fun close() {
        synchronized(lock) {
            stopped = true
            generation++
            reconnectJob?.cancel()
            reconnectJob = null
            socket?.close(1000, "client closed")
            socket = null
            endpoint = null
        }
    }

    fun shutdown() {
        close()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }
}
