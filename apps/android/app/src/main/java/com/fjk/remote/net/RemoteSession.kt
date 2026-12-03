package com.fjk.remote.net

import com.fjk.remote.data.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Owns one relay connection and resubscribes after each successful gateway handshake. */
class RemoteSession(private val scope: CoroutineScope, private val tokens: TokenStore) {
    enum class State { DISCONNECTED, CONNECTING, HANDSHAKING, READY }
    data class SessionEntry(val key: String, val title: String)
    data class ChatLine(val role: String, val text: String, val identity: String = UUID.randomUUID().toString())
    data class Approval(val id: String, val title: String, val sessionKey: String?)

    private val _state = MutableStateFlow(State.DISCONNECTED)
    val state = _state.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error = _error.asStateFlow()
    private val _sessions = MutableStateFlow<List<SessionEntry>>(emptyList())
    val sessions = _sessions.asStateFlow()
    private val _chat = MutableStateFlow<List<ChatLine>>(emptyList())
    val chat = _chat.asStateFlow()
    private val _approvals = MutableStateFlow<List<Approval>>(emptyList())
    val approvals = _approvals.asStateFlow()
    private val _events = MutableSharedFlow<GatewayFrame.Event>(extraBufferCapacity = 64)
    val events = _events.asSharedFlow()

    private var currentKey: String? = null
    private var activeRunId: String? = null
    private var historyEpoch = 0L
    /** 审批订阅是否被网关拒绝（缺设备配对）；仅用于提示，不影响聊天。 */
    private var approvalUnavailable = false
    private lateinit var protocol: GatewayProtocol
    private val socket: WsClient

    init {
        socket = WsClient(scope,
            opened = {
                _state.value = State.HANDSHAKING
                protocol.transportOpen()
            },
            received = { protocol.receive(it) },
            lost = { reason ->
                protocol.transportClosed(reason)
                _state.value = State.CONNECTING
                _error.value = reason
            }
        )
        protocol = GatewayProtocol(scope,
            write = { socket.send(it) },
            token = { tokens.gatewayToken.orEmpty() },
            onReady = {
                _state.value = State.READY
                _error.value = null
                scope.launch {
                    try {
                        refreshSessions()
                        currentKey?.let { subscribe(it) }
                    } catch (e: Exception) {
                        _error.value = e.message
                    }
                }
            },
            onEvent = { handleEvent(it) },
            onError = { _error.value = it }
        )
    }

    fun connect() {
        val device = tokens.deviceToken
        val gateway = tokens.gatewayToken
        if (device.isNullOrBlank() || gateway.isNullOrBlank()) {
            _error.value = "请先填写 Gateway Token 并完成配对"
            return
        }
        _error.value = null
        _state.value = State.CONNECTING
        val url = "https://fjksp.cn/remote/client".toHttpUrl().newBuilder()
            .addQueryParameter("token", device).build()
            .toString().replaceFirst("https://", "wss://")
        socket.connect(url)
    }

    fun disconnect() {
        socket.close()
        protocol.transportClosed("client disconnected")
        _state.value = State.DISCONNECTED
        _approvals.value = emptyList()
        activeRunId = null
    }

    suspend fun refreshSessions() {
        val json = protocol.request("sessions.list")
        val array = json.optJSONArray("sessions") ?: JSONArray()
        val list = buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                val key = item.optString("key")
                if (key.isBlank()) continue
                add(SessionEntry(key, item.optString("displayName")
                    .ifBlank { item.optString("label") }.ifBlank { key }))
            }
        }
        _sessions.value = list
    }

    suspend fun openSession(key: String) {
        currentKey = key
        historyEpoch++
        val expected = historyEpoch
        _chat.value = emptyList()
        activeRunId = null
        subscribe(key)
        val history = protocol.request("chat.history", JSONObject().put("sessionKey", key).put("limit", 100))
        if (expected != historyEpoch || currentKey != key) return
        val items = history.optJSONArray("messages") ?: JSONArray()
        _chat.value = buildList {
            for (i in 0 until items.length()) {
                val m = items.optJSONObject(i) ?: continue
                val role = m.optString("role", "assistant")
                if (role != "assistant" && role != "user") continue
                val text = extractText(m.opt("content"))
                    .ifBlank { extractText(m.opt("message")) }
                if (text.isNotBlank()) add(ChatLine(role, text, m.optString("id").ifBlank { UUID.randomUUID().toString() }))
            }
        }
    }

    private suspend fun subscribe(key: String) {
        // includeApprovals 要求"已配对设备 + operator.approvals"作用域，当前的 operator 连接
        // 不满足（网关返回 INVALID_REQUEST）。降级为不带审批订阅，保证聊天可用；
        // 审批通道后续用 device 配对解决，不要因此让整个会话报错。
        try {
            protocol.request("sessions.messages.subscribe", JSONObject()
                .put("key", key).put("includeApprovals", true))
        } catch (e: Exception) {
            approvalUnavailable = true
            _error.value = "审批订阅不可用（需设备配对），聊天不受影响"
            protocol.request("sessions.messages.subscribe", JSONObject()
                .put("key", key).put("includeApprovals", false))
        }
    }

    suspend fun sendChat(text: String) {
        val key = currentKey ?: error("请先选择会话")
        require(text.isNotBlank()) { "消息不能为空" }
        _chat.value = _chat.value + ChatLine("user", text)
        val result = protocol.request("chat.send", JSONObject()
            .put("sessionKey", key)
            .put("message", text)
            .put("idempotencyKey", UUID.randomUUID().toString()), 30_000)
        val run = result.optString("runId")
        if (run.isNotBlank()) activeRunId = run
    }

    suspend fun abortChat() {
        val key = currentKey ?: return
        val params = JSONObject().put("sessionKey", key)
        activeRunId?.let { params.put("runId", it) }
        protocol.request("chat.abort", params)
        activeRunId = null
    }

    suspend fun resolveApproval(id: String, allow: Boolean) {
        protocol.request("exec.approval.resolve", JSONObject()
            .put("id", id).put("decision", if (allow) "allow-once" else "deny"))
        _approvals.value = _approvals.value.filterNot { it.id == id }
    }

    private fun handleEvent(frame: GatewayFrame.Event) {
        _events.tryEmit(frame)
        val p = frame.payload
        if (frame.name == "session.approval" || frame.name == "exec.approval.requested") {
            val inner = p.optJSONObject("request") ?: p.optJSONObject("approval") ?: p
            val id = inner.optString("id").ifBlank { p.optString("id") }
            if (id.isNotBlank() && _approvals.value.none { it.id == id }) {
                val requestedKey = p.optString("sessionKey").ifBlank { inner.optString("sessionKey") }
                _approvals.value = _approvals.value + Approval(id,
                    inner.optString("command").ifBlank { inner.optString("description") }
                        .ifBlank { "执行审批请求" }, requestedKey.takeIf { it.isNotBlank() })
            }
        }
        if (frame.name == "exec.approval.resolved") {
            val id = p.optString("id")
            _approvals.value = _approvals.value.filterNot { it.id == id }
        }
        // 实际协议：流式内容走 event name = "agent"，payload 里带 stream/data/runId/sessionKey。
        // 依据：桌面端 GatewayChatAdapter.ts 的 processEvent（stream=assistant → data.delta）。
        if (frame.name == "agent") {
            val stream = p.optString("stream")
            val eventKey = p.optString("sessionKey")
            if (eventKey.isNotBlank() && eventKey != currentKey) return
            val eventRun = p.optString("runId")
            if (eventRun.isNotBlank()) activeRunId = eventRun
            val data = p.optJSONObject("data")
            when (stream) {
                "assistant" -> {
                    val delta = data?.optString("delta").orEmpty()
                        .ifBlank { data?.optString("text").orEmpty() }
                    if (delta.isNotEmpty()) appendAssistant(delta, eventRun)
                }
                "lifecycle" -> {
                    val phase = data?.optString("phase").orEmpty()
                    if (phase == "end" || phase == "error") activeRunId = null
                }
            }
            return
        }

        // 兼容更早的写法（若网关后续改回按消息推送）
        if (frame.name !in setOf("chat", "session.message", "sessions.message", "session.messages", "message")) return
        val key = p.optString("sessionKey").ifBlank { p.optString("key") }
        if (key.isNotBlank() && key != currentKey) return
        val runId = p.optString("runId")
        if (runId.isNotBlank()) activeRunId = runId
        val state = p.optString("state")
        if (state in setOf("final", "aborted", "error")) activeRunId = null
        val message = p.optJSONObject("message") ?: p
        val role = message.optString("role", "assistant")
        if (role != "assistant") return
        val text = extractText(message.opt("content"))
            .ifBlank { extractText(message.opt("text")) }
            .ifBlank { extractText(p.opt("delta")) }
        if (text.isBlank()) return
        val id = message.optString("id").ifBlank { runId }.ifBlank { "current-assistant" }
        val existing = _chat.value
        val index = existing.indexOfLast { it.role == "assistant" && it.identity == id }
        if (index >= 0) {
            val old = existing[index]
            val isDelta = state == "delta" && message.opt("content") == null && message.opt("text") == null
            _chat.value = existing.toMutableList().also {
                it[index] = old.copy(text = if (isDelta) old.text + text else text)
            }
        } else {
            _chat.value = existing + ChatLine("assistant", text, id)
        }
    }

    /** 把增量文本追加到当前 run 的助手消息上（同一 runId 复用同一条气泡）。 */
    private fun appendAssistant(delta: String, runId: String) {
        val id = runId.ifBlank { "current-assistant" }
        val existing = _chat.value
        val index = existing.indexOfLast { it.role == "assistant" && it.identity == id }
        if (index >= 0) {
            val old = existing[index]
            _chat.value = existing.toMutableList().also { it[index] = old.copy(text = old.text + delta) }
        } else {
            _chat.value = existing + ChatLine("assistant", delta, id)
        }
    }

    private fun extractText(value: Any?): String = when (value) {
        is String -> value
        is JSONArray -> buildString {
            for (i in 0 until value.length()) {
                val block = value.opt(i)
                when (block) {
                    is String -> append(block)
                    is JSONObject -> if (block.optString("type") == "text") append(block.optString("text"))
                }
            }
        }
        is JSONObject -> value.optString("text")
        else -> ""
    }
}
