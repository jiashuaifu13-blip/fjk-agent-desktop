package com.fjk.remote.net

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

sealed interface GatewayFrame {
    data class Response(val id: String, val ok: Boolean, val result: Any?, val error: JSONObject?) : GatewayFrame
    data class Event(val name: String, val payload: JSONObject) : GatewayFrame
    data class Request(val id: String, val method: String, val params: JSONObject) : GatewayFrame
}

/** Correlates RPCs, negotiates v4 only after the one-time challenge, and rejects stale epochs. */
class GatewayProtocol(
    private val scope: CoroutineScope,
    private val write: (String) -> Boolean,
    private val token: () -> String,
    private val onReady: () -> Unit,
    private val onEvent: (GatewayFrame.Event) -> Unit,
    private val onError: (String) -> Unit
) {
    private data class Pending(val epoch: Long, val deferred: CompletableDeferred<Any?>)
    private val pending = ConcurrentHashMap<String, Pending>()
    private val sequence = AtomicLong(0)
    private val lock = Any()
    private var epoch = 0L
    private var challenged = false
    private var ready = false
    private var connectId: String? = null
    private var challengeTimeout: Job? = null

    fun transportOpen() {
        synchronized(lock) {
            resetLocked("transport replaced")
            epoch++
            val thisEpoch = epoch
            challengeTimeout = scope.launch {
                delay(15_000)
                synchronized(lock) {
                    if (epoch == thisEpoch && !challenged) onError("Gateway challenge timeout")
                }
            }
        }
    }

    fun transportClosed(reason: String) {
        synchronized(lock) {
            resetLocked(reason)
            epoch++
        }
    }

    private fun resetLocked(reason: String) {
        ready = false
        challenged = false
        connectId = null
        challengeTimeout?.cancel()
        challengeTimeout = null
        pending.values.forEach { it.deferred.completeExceptionally(IOException(reason)) }
        pending.clear()
    }

    fun receive(text: String) {
        val frame = try { parseFrame(text) } catch (_: Exception) { return }
        when (frame) {
            is GatewayFrame.Event -> {
                if (frame.name == "connect.challenge") {
                    synchronized(lock) {
                        if (challenged) return
                        challenged = true
                        challengeTimeout?.cancel()
                        val gatewayToken = token()
                        if (gatewayToken.isBlank()) {
                            onError("Gateway token missing")
                            return
                        }
                        val scopes = listOf(
                            "operator.read",
                            "operator.write",
                            "operator.approvals",
                            "operator.sessions.read",
                            "operator.sessions.write",
                            "operator.admin"
                        )
                        val params = JSONObject()
                            .put("minProtocol", 4).put("maxProtocol", 4)
                            .put("caps", JSONArray().put("approvals").put("exec-approvals"))
                            .put("client", JSONObject()
                                .put("id", "gateway-client").put("displayName", "FJK Android")
                                .put("version", "0.1.0").put("mode", "backend").put("platform", "android"))
                            .put("auth", JSONObject().put("token", gatewayToken))
                            .put("role", "operator")
                            // 审批订阅实测需要 operator.admin（仅有 approvals 会被网关拒绝），
                            // 用户已明确授权手机端持有该权限；其余四项保留以兼容版本差异。
                            .put("scopes", JSONArray().apply { scopes.forEach { put(it) } })
                        // 设备身份：网关校验签名后才会把本机 deviceId 作为「可信调用来源」交给批准插件。
                        val nonce = frame.payload.optString("nonce")
                        if (nonce.isNotEmpty()) {
                            DeviceIdentity.deviceBlock(
                                nonce = nonce,
                                token = gatewayToken,
                                clientId = "gateway-client",
                                clientMode = "backend",
                                role = "operator",
                                scopes = scopes,
                                platform = "android",
                                deviceFamily = ""
                            )?.let { params.put("device", it) }
                        }
                        val id = sequence.incrementAndGet().toString()
                        connectId = id
                        val pendingConnect = CompletableDeferred<Any?>()
                        pending[id] = Pending(epoch, pendingConnect)
                        scope.launch {
                            try {
                                withTimeout(15_000) { pendingConnect.await() }
                                synchronized(lock) {
                                    if (connectId == id && challenged) {
                                        ready = true
                                        onReady()
                                    }
                                }
                            } catch (e: Exception) {
                                onError("Gateway connect failed: ${e.message ?: "unknown"}")
                            } finally {
                                pending.remove(id)
                            }
                        }
                        if (!sendFrame(id, "connect", params)) {
                            pending.remove(id)?.deferred?.completeExceptionally(IOException("Socket not open"))
                        }
                    }
                } else if (synchronized(lock) { ready }) {
                    onEvent(frame)
                }
            }
            is GatewayFrame.Response -> {
                val item = pending.remove(frame.id) ?: return
                if (item.epoch != synchronized(lock) { epoch }) return
                if (frame.ok) item.deferred.complete(frame.result ?: JSONObject())
                else {
                    val error = frame.error
                    item.deferred.completeExceptionally(IOException(
                        "${error?.optString("code", "RPC_ERROR") ?: "RPC_ERROR"}: " +
                            (error?.optString("message", "RPC rejected") ?: "RPC rejected")
                    ))
                }
            }
            is GatewayFrame.Request -> Unit
        }
    }

    suspend fun request(method: String, params: JSONObject = JSONObject(), timeoutMs: Long = 20_000): JSONObject =
        (requestAny(method, params, timeoutMs) as? JSONObject) ?: JSONObject()

    /** 返回原始结果：网关有些方法（如 exec.approval.list）返回数组而非对象。 */
    suspend fun requestAny(method: String, params: JSONObject = JSONObject(), timeoutMs: Long = 20_000): Any? {
        val (id, item) = synchronized(lock) {
            if (!ready) throw IOException("Gateway is not connected")
            val id = sequence.incrementAndGet().toString()
            val item = Pending(epoch, CompletableDeferred())
            pending[id] = item
            id to item
        }
        try {
            if (!sendFrame(id, method, params)) throw IOException("Socket not open")
            return withTimeout(timeoutMs) { item.deferred.await() }
        } finally {
            pending.remove(id)
        }
    }

    private fun sendFrame(id: String, method: String, params: JSONObject): Boolean = write(
        JSONObject().put("type", "req").put("id", id).put("method", method)
            .put("params", params).toString()
    )

    private fun parseFrame(text: String): GatewayFrame {
        val obj = JSONObject(text)
        return when (obj.optString("type")) {
            "res" -> GatewayFrame.Response(
                obj.getString("id"), obj.optBoolean("ok"),
                // 网关可能把结果放在 result，也可能放在 payload（桌面端 Rust/JS 两处都做了兼容）
                obj.opt("result") ?: obj.opt("payload"),
                obj.optJSONObject("error")
            )
            "event" -> GatewayFrame.Event(obj.getString("event"), obj.optJSONObject("payload") ?: JSONObject())
            "req" -> GatewayFrame.Request(obj.getString("id"), obj.getString("method"), obj.optJSONObject("params") ?: JSONObject())
            else -> throw IOException("Unknown gateway frame")
        }
    }
}
