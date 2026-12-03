package com.fjk.remote.net

import com.fjk.remote.data.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Chat mutations and batch timers are confined to Main; transport callbacks are queued there. */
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
    private var connectionEpoch = 0L
    private var runRevision = 0L
    @Volatile private var transportTicket = 0L
    @Volatile private var acceptingTransport = false
    private var anonymousId = UUID.randomUUID().toString()
    private lateinit var protocol: GatewayProtocol
    private val socket: WsClient

    private val batcher = DeltaBatcher(
        schedule = { ms, action ->
            val job = scope.launch(Dispatchers.Main) { delay(ms); action() }
            val cancel: () -> Unit = { job.cancel() }
            cancel
        },
        publish = ::publishDeltas
    )

    init {
        socket = WsClient(scope,
            opened = { postTransport {
                _state.value = State.HANDSHAKING
                protocol.transportOpen()
            } },
            received = { text -> postTransport { protocol.receive(text) } },
            lost = { reason -> postTransport {
                batcher.flush()
                connectionEpoch++
                historyEpoch++
                clearRun()
                protocol.transportClosed(reason)
                _state.value = State.CONNECTING
                _error.value = reason
            } }
        )
        protocol = GatewayProtocol(scope,
            write = { socket.send(it) },
            token = { tokens.gatewayToken.orEmpty() },
            onReady = {
                _state.value = State.READY
                _error.value = null
                val epoch = connectionEpoch
                scope.launch(Dispatchers.Main) {
                    try {
                        refreshSessions()
                        if (epoch == connectionEpoch) currentKey?.let { subscribe(it) }
                    } catch (e: CancellationException) { throw e }
                    catch (e: Exception) { if (epoch == connectionEpoch) _error.value = e.message }
                }
            },
            onEvent = ::handleEvent,
            onError = { _error.value = it }
        )
    }

    // Always enqueue: WsClient can call lost while holding its own lock.
    private fun postTransport(action: () -> Unit) {
        val ticket = transportTicket
        if (!acceptingTransport) return
        scope.launch(Dispatchers.Main) {
            if (acceptingTransport && ticket == transportTicket) action()
        }
    }

    // Existing Compose callers invoke connect/disconnect on Main.
    fun connect() {
        val device = tokens.deviceToken
        val gateway = tokens.gatewayToken
        if (device.isNullOrBlank() || gateway.isNullOrBlank()) {
            _error.value = "请先填写 Gateway Token 并完成配对"
            return
        }
        batcher.flush()
        acceptingTransport = false
        transportTicket++
        connectionEpoch++
        historyEpoch++
        clearRun()
        socket.close()
        protocol.transportClosed("transport replaced")
        _error.value = null
        _state.value = State.CONNECTING
        val url = "https://fjksp.cn/remote/client".toHttpUrl().newBuilder()
            .addQueryParameter("token", device).build().toString().replaceFirst("https://", "wss://")
        acceptingTransport = true
        socket.connect(url)
    }

    fun disconnect() {
        acceptingTransport = false
        transportTicket++
        connectionEpoch++
        historyEpoch++
        batcher.flush()
        socket.close()
        protocol.transportClosed("client disconnected")
        _state.value = State.DISCONNECTED
        _approvals.value = emptyList()
        clearRun()
    }

    suspend fun refreshSessions() = withContext(Dispatchers.Main.immediate) {
        val epoch = connectionEpoch
        val response = protocol.request("sessions.list")
        if (epoch != connectionEpoch) return@withContext
        val array = response.optJSONArray("sessions") ?: JSONArray()
        _sessions.value = buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                val key = item.optString("key")
                if (key.isNotBlank()) add(SessionEntry(key, item.optString("displayName")
                    .ifBlank { item.optString("label") }.ifBlank { key }))
            }
        }
    }

    suspend fun openSession(key: String) = withContext(Dispatchers.Main.immediate) {
        batcher.flush()
        currentKey = key
        val expected = ++historyEpoch
        _chat.value = emptyList()
        clearRun()
        subscribe(key)
        if (expected != historyEpoch || currentKey != key) return@withContext
        val history = protocol.request("chat.history", JSONObject().put("sessionKey", key).put("limit", 100))
        if (expected != historyEpoch || currentKey != key) return@withContext
        val items = history.optJSONArray("messages") ?: JSONArray()
        val previous = buildList {
            for (i in 0 until items.length()) {
                val m = items.optJSONObject(i) ?: continue
                val role = m.optString("role", "assistant")
                if (role !in setOf("assistant", "user")) continue
                val text = extractText(m.opt("content")).ifBlank { extractText(m.opt("message")) }
                if (text.isNotBlank()) add(ChatLine(role, text, m.optString("id").ifBlank { UUID.randomUUID().toString() }))
            }
        }
        // Preserve deltas received while history was in flight. Prefer live rows for matching IDs.
        batcher.flush()
        val live = _chat.value
        val liveIds = live.mapTo(hashSetOf()) { it.identity }
        setChat(previous.filterNot { it.identity in liveIds } + live)
    }

    private suspend fun subscribe(key: String) {
        val expected = historyEpoch
        try {
            protocol.request("sessions.messages.subscribe", JSONObject().put("key", key).put("includeApprovals", true))
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            if (expected != historyEpoch || currentKey != key) return
            _error.value = "审批订阅不可用（需设备配对），聊天不受影响"
            protocol.request("sessions.messages.subscribe", JSONObject().put("key", key).put("includeApprovals", false))
        }
    }

    suspend fun sendChat(text: String) = withContext(Dispatchers.Main.immediate) {
        val key = currentKey ?: error("请先选择会话")
        require(text.isNotBlank()) { "消息不能为空" }
        batcher.flush()
        val epoch = historyEpoch
        val revision = runRevision
        setChat(_chat.value + ChatLine("user", text))
        val result = protocol.request("chat.send", JSONObject().put("sessionKey", key)
            .put("message", text).put("idempotencyKey", UUID.randomUUID().toString()), 30_000)
        val run = result.optString("runId")
        if (epoch == historyEpoch && revision == runRevision && run.isNotBlank()) activeRunId = run
    }

    suspend fun abortChat() = withContext(Dispatchers.Main.immediate) {
        val key = currentKey ?: return@withContext
        val epoch = historyEpoch
        val revision = runRevision
        batcher.flush()
        val params = JSONObject().put("sessionKey", key)
        activeRunId?.let { params.put("runId", it) }
        protocol.request("chat.abort", params)
        if (epoch == historyEpoch) {
            batcher.flush()
            if (revision == runRevision) clearRun()
        }
    }

    suspend fun resolveApproval(id: String, allow: Boolean) = withContext(Dispatchers.Main.immediate) {
        protocol.request("exec.approval.resolve", JSONObject().put("id", id)
            .put("decision", if (allow) "allow-once" else "deny"))
        _approvals.value = _approvals.value.filterNot { it.id == id }
    }

    private fun clearRun() {
        activeRunId = null
        runRevision++
        anonymousId = UUID.randomUUID().toString()
    }

    private fun handleEvent(frame: GatewayFrame.Event) {
        _events.tryEmit(frame)
        val p = frame.payload
        when (frame.name) {
            "session.approval", "exec.approval.requested" -> {
                val inner = p.optJSONObject("request") ?: p.optJSONObject("approval") ?: p
                val id = inner.optString("id").ifBlank { p.optString("id") }
                if (id.isNotBlank() && _approvals.value.none { it.id == id }) {
                    val key = p.optString("sessionKey").ifBlank { inner.optString("sessionKey") }
                    val title = inner.optString("command").ifBlank { inner.optString("description") }.ifBlank { "执行审批请求" }
                    _approvals.value = _approvals.value + Approval(id, title, key.takeIf { it.isNotBlank() })
                }
            }
            "exec.approval.resolved" -> {
                val id = p.optString("id")
                _approvals.value = _approvals.value.filterNot { it.id == id }
            }
        }
        if (currentKey == null) return
        val key = p.optString("sessionKey").ifBlank { p.optString("key") }
        if (key.isNotBlank() && key != currentKey) return
        val run = p.optString("runId")
        if (frame.name == "agent") {
            val data = p.optJSONObject("data")
            val stream = p.optString("stream")
            val phase = data?.optString("phase").orEmpty()
            if (stream == "lifecycle" && phase in setOf("end", "error")) {
                batcher.flush()
                if (run.isBlank() || activeRunId == null || activeRunId == run) clearRun()
                return
            }
            if (run.isNotBlank() && activeRunId != run) {
                activeRunId = run
                runRevision++
            }
            if (stream == "assistant") {
                // A whitespace-only delta is real text; do not use ifBlank here.
                val delta = data?.opt("delta") as? String
                    ?: data?.opt("text") as? String ?: ""
                batcher.append(run.ifBlank { activeRunId ?: anonymousId }, delta)
            }
            return
        }
        if (frame.name !in setOf("chat", "session.message", "sessions.message", "session.messages", "message")) return
        val state = p.optString("state")
        val terminal = state in setOf("final", "aborted", "error")
        if (!terminal && run.isNotBlank() && activeRunId != run) {
            activeRunId = run
            runRevision++
        }
        val message = p.optJSONObject("message") ?: p
        if (message.optString("role", "assistant") == "assistant") {
            val content = message.opt("content")
            val messageText = message.opt("text")
            val id = message.optString("id").ifBlank { run }.ifBlank { activeRunId ?: anonymousId }
            val isDelta = state == "delta" && (content == null || content == JSONObject.NULL) &&
                (messageText == null || messageText == JSONObject.NULL)
            if (isDelta) {
                batcher.append(id, extractText(p.opt("delta")))
            } else {
                val text = extractText(content).ifEmpty { extractText(messageText) }.ifEmpty { extractText(p.opt("delta")) }
                if (text.isNotEmpty()) {
                    batcher.flush()
                    val rows = _chat.value.toMutableList()
                    val index = rows.indexOfLast { it.role == "assistant" && it.identity == id }
                    if (index < 0) rows.add(ChatLine("assistant", text, id))
                    else rows[index] = rows[index].copy(text = text)
                    setChat(rows)
                }
            }
        }
        if (terminal) {
            batcher.flush()
            if (run.isBlank() || activeRunId == null || activeRunId == run) clearRun()
        }
    }

    private fun publishDeltas(batch: Map<String, String>) {
        val rows = _chat.value.toMutableList()
        for ((id, delta) in batch) {
            val index = rows.indexOfLast { it.role == "assistant" && it.identity == id }
            if (index < 0) rows.add(ChatLine("assistant", delta, id))
            else rows[index] = rows[index].copy(text = rows[index].text + delta)
        }
        setChat(rows)
    }

    private fun setChat(rows: List<ChatLine>) {
        _chat.value = rows.takeLast(200)
    }

    private fun extractText(value: Any?): String = when (value) {
        is String -> value
        is JSONArray -> buildString {
            for (i in 0 until value.length()) when (val block = value.opt(i)) {
                is String -> append(block)
                is JSONObject -> if (block.optString("type") == "text") append(block.optString("text"))
            }
        }
        is JSONObject -> value.optString("text")
        else -> ""
    }
}
