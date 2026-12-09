package com.fjk.remote.net

import android.os.SystemClock
import android.util.Log
import com.fjk.remote.data.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Chat mutations and batch timers are confined to Main; transport callbacks are queued there. */
class RemoteSession(private val scope: CoroutineScope, private val tokens: TokenStore) {
    enum class State { DISCONNECTED, CONNECTING, HANDSHAKING, READY }
    data class SessionEntry(val key: String, val title: String)
    data class ChatLine(val role: String, val text: String, val identity: String = UUID.randomUUID().toString())
    data class Approval(val id: String, val title: String, val sessionKey: String?, val expiresAtMs: Long? = null)

    private val _state = MutableStateFlow(State.DISCONNECTED)
    val state = _state.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error = _error.asStateFlow()
    private val _sessions = MutableStateFlow<List<SessionEntry>>(emptyList())
    val sessions = _sessions.asStateFlow()
    private val _chat = MutableStateFlow<List<ChatLine>>(emptyList())
    val chat = _chat.asStateFlow()
    data class TaskOutcome(val requestId: String, val prompt: String, val sessionKey: String,
        val taskId: String = "", val status: String = "preparing", val summary: String = "",
        val cost: Double = 0.0, val elapsedMs: Long = 0, val branch: String = "")
    data class TaskSummary(
        val taskId: String,
        val status: String,
        val prompt: String,
        val fullPrompt: String,
        val createdAt: String,
        val endedAt: String?,
        val elapsedMs: Long,
        val cost: Double,
        val branch: String?,
        val workFolder: String,
        val permissionMode: String,
        val tail: String
    )
    suspend fun taskList(limit: Int = 20): List<TaskSummary> = withContext(Dispatchers.IO) {
        require(limit in 1..50) { "任务列表数量必须为 1 到 50" }
        val result = invokeTask("fjk_task_list", JSONObject().put("limit", limit))
        val tasks = result.optJSONArray("tasks") ?: return@withContext emptyList()
        buildList {
            for (index in 0 until tasks.length()) {
                val item = tasks.optJSONObject(index) ?: continue
                add(TaskSummary(
                    taskId = item.optString("taskId"), status = item.optString("status"),
                    prompt = item.optString("prompt"), fullPrompt = item.optString("fullPrompt", item.optString("prompt")), createdAt = item.optString("createdAt"),
                    endedAt = item.optString("endedAt").takeIf { it.isNotBlank() && it != "null" },
                    elapsedMs = item.optLong("elapsedMs"), cost = item.optDouble("cost", 0.0),
                    branch = item.optString("branch").takeIf { it.isNotBlank() && it != "null" },
                    workFolder = item.optString("workFolder"), permissionMode = item.optString("permissionMode"),
                    tail = item.optString("tail")
                ))
            }
        }
    }
    private val taskRequests = runCatching { JSONObject(tokens.taskRequests ?: "{}") }.getOrDefault(JSONObject())
    private val _taskOutcomes = MutableStateFlow<Map<String, TaskOutcome>>(buildMap {
        for (id in taskRequests.keys()) {
            val item = taskRequests.getJSONObject(id)
            put(id, TaskOutcome(id, item.getString("prompt"), item.getString("sessionKey"), item.optString("taskId"), "unknown"))
        }
    })
    val taskOutcomes = _taskOutcomes.asStateFlow()
    suspend fun cancelTask(taskId: String) {
        invokeTask("fjk_task_cancel", JSONObject().put("taskId", taskId))
        refreshTaskOutcomes()
    }

    suspend fun continueTask(taskId: String, prompt: String, allowEdits: Boolean) = withContext(Dispatchers.Main.immediate) {
        require(prompt.isNotBlank()) { "续跑说明不能为空" }
        val result = invokeTask("fjk_task_continue", JSONObject()
            .put("taskId", taskId)
            .put("prompt", prompt.trim())
            .put("permissionMode", if (allowEdits) "acceptEdits" else "plan"))
        check(result.optString("status") == "awaiting_approval") { "续跑任务未进入待批准状态" }
        val requestId = UUID.randomUUID().toString()
        val key = currentKey.orEmpty()
        taskRequests.put(requestId, JSONObject().put("prompt", prompt.trim()).put("sessionKey", key).put("taskId", result.optString("taskId")))
        tokens.taskRequests = taskRequests.toString()
        _taskOutcomes.value = _taskOutcomes.value + (requestId to TaskOutcome(
            requestId = requestId, prompt = prompt.trim(), sessionKey = key,
            taskId = result.optString("taskId"), status = result.optString("status")
        ))
        result.optString("taskId")
    }

    suspend fun refreshTaskOutcomes() = withContext(Dispatchers.Main.immediate) {
        for ((id, task) in _taskOutcomes.value.toMap()) {
            if (task.taskId.isBlank() || task.status in setOf("completed", "failed", "cancelled", "denied")) continue
            try {
                val result = invokeTask("fjk_task_pending", JSONObject().put("taskId", task.taskId))
                val updated = task.copy(status = result.getString("status"),
                    summary = result.optString("summary"), cost = result.optDouble("costUsd", 0.0),
                    elapsedMs = result.optLong("elapsedMs"), branch = result.optString("branch"))
                val current = _taskOutcomes.value[id] ?: continue
                // Ignore stale responses and publish only visible task content changes.
                if (current != task) continue
                if (current.taskId != updated.taskId || current.status != updated.status || current.summary != updated.summary) {
                    _taskOutcomes.value = _taskOutcomes.value + (id to updated)
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { _error.value = e.message }
        }
    }

    private suspend fun invokeTask(name: String, args: JSONObject): JSONObject {
        val response = protocol.request("tools.invoke", JSONObject().put("name", name).put("args", args))
        val output = response.optJSONObject("output") ?: error("任务响应缺失")
        val details = output.optJSONObject("details") ?: run {
            val content = output.optJSONArray("content")
            JSONObject(content?.optJSONObject(0)?.optString("text") ?: output.optString("content"))
        }
        if (details.has("error")) error(details.optString("code") + ": " + details.optString("error"))
        return details
    }

    suspend fun retryTask(requestId: String) = withContext(Dispatchers.Main.immediate) {
        val item = taskRequests.getJSONObject(requestId)
        val old = _taskOutcomes.value.getValue(requestId)
        _taskOutcomes.value = _taskOutcomes.value + (requestId to old.copy(status = "preparing", summary = ""))
        try {
            val result = invokeTask("fjk_task_create", JSONObject().put("requestId", requestId).put("prompt", item.getString("prompt")))
            item.put("taskId", result.getString("taskId"))
            tokens.taskRequests = taskRequests.toString()
            _taskOutcomes.value = _taskOutcomes.value + (requestId to old.copy(taskId = result.getString("taskId"), status = result.getString("status")))
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            _taskOutcomes.value = _taskOutcomes.value + (requestId to old.copy(status = "create_failed", summary = e.message.orEmpty()))
            throw e
        }
    }

    private fun taskPrompt(text: String): String? {
        val normalized = text.replace('\u3000', ' ').trim()
        val match = Regex("^(?:/task\\s+|派活[：:]\\s*|让\\s+Claude(?:\\s+Code)?\\s+)(.+)$", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)).matchEntire(normalized)
        return match?.groupValues?.get(1)?.trim()?.takeIf { it.isNotEmpty() }
    }
    private val _approvals = MutableStateFlow<List<Approval>>(emptyList())
    val approvals = _approvals.asStateFlow()
    private val _events = MutableSharedFlow<GatewayFrame.Event>(extraBufferCapacity = 64)
    val events = _events.asSharedFlow()

    // 审批订阅的附带提示，与 _error（真正的业务错误）分开，避免把降级说明伪装成故障。
    private val _approvalNotice = MutableStateFlow<String?>(null)
    val approvalNotice = _approvalNotice.asStateFlow()

    // 仅主线程访问；串行化本实例发出的订阅请求，防止迟到的降级覆盖新订阅。
    private val approvalSubscribeMutex = kotlinx.coroutines.sync.Mutex()
    private var approvalSubscribeAttempt = 0L
    private var approvalSubscribeFirstFailure: Exception? = null
    private var approvalSubscribeFallbackFailure: Exception? = null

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
    private var attempt: Long? = null
    private var receivedAtNs: Long = 0L
    private val perf = ChatPerfTracker { sample ->
        val json = JSONObject().put("event", "chat.perf").put("traceId", sample.traceId)
            .put("outcome", sample.outcome)
            .put("enqueueMs", sample.enqueueMs ?: JSONObject.NULL)
            .put("ackMs", sample.ackMs ?: JSONObject.NULL)
            .put("ttftMs", sample.ttftMs ?: JSONObject.NULL)
            .put("uiFirstMs", sample.uiFirstMs ?: JSONObject.NULL)
            .put("batchMs", sample.batchMs ?: JSONObject.NULL)
            .put("totalMs", sample.totalMs ?: JSONObject.NULL)
        Log.i("FJK_PERF", json.toString())
    }
    private fun nowNs() = SystemClock.elapsedRealtimeNanos()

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
            opened = { id -> postTransport {
                attempt = id
                _state.value = State.HANDSHAKING
                protocol.transportOpen()
            } },
            received = { id, text, at -> postTransport {
                if (attempt == id) {
                    receivedAtNs = at
                    observeResponse(text, at)
                    protocol.receive(text)
                }
            } },
            lost = { id, reason, permanent -> postTransport {
                if (attempt == null || attempt == id) {
                    batcher.flush()
                    perf.endAll("disconnected", nowNs())
                    attempt = null
                    connectionEpoch++
                    historyEpoch++
                    clearRun()
                    // 断线不清空审批：重连后由 syncPendingApprovals() 与网关校正。
                    resetApprovalSubscriptionNotice()
                    protocol.transportClosed(reason)
                    _state.value = if (permanent) State.DISCONNECTED else State.CONNECTING
                    _error.value = reason
                }
            } }
        )
        protocol = GatewayProtocol(scope,
            write = { text ->
                val at = nowNs()
                val accepted = attempt?.let { socket.send(it, text) } == true
                if (accepted) observeWrite(text, at)
                accepted
            },
            token = { tokens.gatewayToken.orEmpty() },
            onReady = ready@{
                val id = attempt ?: return@ready
                if (!socket.beginRestore(id)) return@ready
                _error.value = null
                val epoch = connectionEpoch
                // Keep the cached list visible. Restore the chat before accepting new sends.
                scope.launch(Dispatchers.Main) {
                    try {
                        currentKey?.let { loadSession(it, preserveCache = true) }
                        if (epoch == connectionEpoch && attempt == id && socket.markReady(id)) _state.value = State.READY
                    } catch (_: TimeoutCancellationException) {
                        if (epoch == connectionEpoch && attempt == id) socket.fail(id, "会话恢复超时，正在重试")
                    } catch (e: CancellationException) { throw e }
                    catch (_: Exception) {
                        if (epoch == connectionEpoch && attempt == id) socket.fail(id, "会话恢复失败，正在重试")
                    }
                }
                scope.launch(Dispatchers.Main) {
                    try { refreshSessions() }
                    catch (_: TimeoutCancellationException) { if (epoch == connectionEpoch) _error.value = "会话列表刷新超时" }
                    catch (e: CancellationException) { throw e }
                    catch (_: Exception) { if (epoch == connectionEpoch) _error.value = "会话列表刷新失败" }
                }
            },
            onEvent = ::handleEvent,
            // Existing protocol callbacks can complete after a transport closes.
            // The per-attempt watchdog owns retries; do not restart from an unscoped error.
            onError = { if (_state.value == State.HANDSHAKING) _error.value = "Gateway 握手未完成，请检查凭证或稍后重试" }
        )
    }

    private fun observeWrite(text: String, at: Long) {
        if (!text.contains("chat.send")) return
        val obj = runCatching { JSONObject(text) }.getOrNull() ?: return
        if (obj.optString("method") != "chat.send") return
        val id = obj.optJSONObject("params")?.optString("idempotencyKey").orEmpty()
        val rpcId = obj.optString("id")
        if (id.isNotBlank() && rpcId.isNotBlank()) perf.sent(id, rpcId, at)
    }

    private fun observeResponse(text: String, at: Long) {
        if (!perf.hasRpc() || !text.contains("\"res\"")) return
        val obj = runCatching { JSONObject(text) }.getOrNull() ?: return
        if (obj.optString("type") != "res") return
        val result = obj.optJSONObject("result") ?: obj.optJSONObject("payload")
        perf.ack(obj.optString("id"), result?.optString("runId"), obj.optBoolean("ok"), at)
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
        perf.endAll("transport_replaced", nowNs())
        attempt = null
        currentKey = null
        _chat.value = emptyList()
        _sessions.value = emptyList()
        _approvals.value = emptyList()
        resetApprovalSubscriptionNotice()
        acceptingTransport = false
        transportTicket++
        connectionEpoch++
        historyEpoch++
        clearRun()
        socket.close()
        protocol.transportClosed("transport replaced")
        _error.value = null
        _state.value = State.CONNECTING
        // 设备令牌改走 Authorization 头（见 WsClient.connect 的 bearer 参数），
        // URL 里不再带 token，避免出现在 nginx access log 里。
        val url = "wss://fjksp.cn/remote/client"
        acceptingTransport = true
        socket.connect(url, device)
    }

    fun disconnect() {
        acceptingTransport = false
        transportTicket++
        connectionEpoch++
        historyEpoch++
        batcher.flush()
        perf.endAll("client_disconnected", nowNs())
        attempt = null
        currentKey = null
        _chat.value = emptyList()
        _sessions.value = emptyList()
        _error.value = null
        socket.close()
        protocol.transportClosed("client disconnected")
        _state.value = State.DISCONNECTED
        _approvals.value = emptyList()
        resetApprovalSubscriptionNotice()
        clearRun()
    }

    fun shutdown() { disconnect(); socket.shutdown() }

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
        check(_state.value == State.READY) { "连接恢复中，请稍后操作" }
        loadSession(key, preserveCache = false)
    }

    private suspend fun loadSession(key: String, preserveCache: Boolean) {
        batcher.flush()
        if (!preserveCache && currentKey != key) perf.endAll("session_changed", nowNs())
        currentKey = key
        resetApprovalSubscriptionNotice()
        val expected = ++historyEpoch
        if (!preserveCache) _chat.value = emptyList()
        val baseline = _chat.value.associateBy { it.identity }
        clearRun()
        subscribe(key)
        if (expected != historyEpoch || currentKey != key) return
        val history = protocol.request("chat.history", JSONObject().put("sessionKey", key).put("limit", 100))
        if (expected != historyEpoch || currentKey != key) return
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
        // On reconnect, server history replaces the stale cached snapshot.
        // Keep only live changes made during this fetch. IDs may differ between
        // history and live events; the local assistant must verify this on-device.
        val live = _chat.value.filter { !preserveCache || baseline[it.identity] != it }
        val liveIds = live.mapTo(hashSetOf()) { it.identity }
        setChat((previous.filterNot { it.identity in liveIds } + live).distinctBy { it.identity })
        syncPendingApprovals()
    }

    private suspend fun subscribe(key: String): Unit = withContext(Dispatchers.Main.immediate) {
        val expected = historyEpoch
        if (currentKey != key) return@withContext
        val attempt = ++approvalSubscribeAttempt

        fun isCurrent(): Boolean =
            expected == historyEpoch && currentKey == key && attempt == approvalSubscribeAttempt

        approvalSubscribeMutex.lock()
        try {
            if (!isCurrent()) return@withContext
            _approvalNotice.value = null
            approvalSubscribeFirstFailure = null
            approvalSubscribeFallbackFailure = null

            try {
                protocol.request(
                    "sessions.messages.subscribe",
                    JSONObject().put("key", key).put("includeApprovals", true)
                )
            } catch (e: CancellationException) {
                throw e
            } catch (first: Exception) {
                if (!isCurrent()) return@withContext
                approvalSubscribeFirstFailure = first

                try {
                    // 网关 schema 把 includeApprovals 定义为常量 true：
                    // 普通订阅必须完全省略该字段，传 false 会报 must be equal to constant。
                    protocol.request(
                        "sessions.messages.subscribe",
                        JSONObject().put("key", key)
                    )
                } catch (e: CancellationException) {
                    throw e
                } catch (second: Exception) {
                    if (!isCurrent()) return@withContext
                    approvalSubscribeFallbackFailure = second
                    _approvalNotice.value = "审批和普通消息订阅均未成功，请检查连接后重试。"
                    if (_error.value.isNullOrBlank()) {
                        _error.value = "消息订阅失败，请检查连接后重试"
                    }
                    // 不抛异常：普通订阅失败不应阻断聊天调用链。
                    return@withContext
                }

                if (!isCurrent()) return@withContext
                val reason = first.message.orEmpty()
                val permissionFailure = reason.contains("includeApprovals", ignoreCase = true) &&
                    (reason.contains("paired device", ignoreCase = true) ||
                        reason.contains("operator.approvals", ignoreCase = true) ||
                        reason.contains("operator.admin", ignoreCase = true))
                _approvalNotice.value = if (permissionFailure) {
                    "审批订阅不可用（设备或权限限制），普通消息订阅已恢复。"
                } else {
                    "审批订阅未成功，已降级为普通消息订阅。"
                }
                return@withContext
            }

            if (!isCurrent()) return@withContext
            _approvalNotice.value = null
            approvalSubscribeFirstFailure = null
            approvalSubscribeFallbackFailure = null
        } finally {
            approvalSubscribeMutex.unlock()
        }
    }

    /** 会话切换、断线、重连时清理审批提示与记录，避免旧结果污染新连接。 */
    private fun resetApprovalSubscriptionNotice() {
        ++approvalSubscribeAttempt
        _approvalNotice.value = null
        approvalSubscribeFirstFailure = null
        approvalSubscribeFallbackFailure = null
    }

    suspend fun sendChat(text: String) {
        val started = nowNs()
        withContext(Dispatchers.Main.immediate) {
            check(_state.value == State.READY) { "连接恢复中，请稍后发送" }
            val key = currentKey ?: error("请先选择会话")
            require(text.isNotBlank()) { "消息不能为空" }
            val task = taskPrompt(text)
            if (task != null) {
                val requestId = UUID.randomUUID().toString()
                taskRequests.put(requestId, JSONObject().put("prompt", task).put("sessionKey", key))
                tokens.taskRequests = taskRequests.toString()
                _taskOutcomes.value = _taskOutcomes.value + (requestId to TaskOutcome(requestId, task, key))
                retryTask(requestId)
                return@withContext
            }
            batcher.flush()
            val epoch = historyEpoch
            val revision = runRevision
            val traceId = UUID.randomUUID().toString()
            perf.start(traceId, key, started)
            scope.launch(Dispatchers.Main) {
                delay(600_000)
                perf.fail(traceId, "observation_timeout", nowNs())
            }
            setChat(_chat.value + ChatLine("user", text))
            try {
                val result = protocol.request("chat.send", JSONObject().put("sessionKey", key)
                    .put("message", text).put("idempotencyKey", traceId), 30_000)
                val run = result.optString("runId")
                if (epoch == historyEpoch && revision == runRevision && run.isNotBlank()) activeRunId = run
            } catch (e: Exception) {
                perf.fail(traceId, "rpc_failed_or_unknown", nowNs())
                // Never replay: the PC may already have executed this request.
                throw e
            }
        }
    }

    suspend fun abortChat() = withContext(Dispatchers.Main.immediate) {
        check(_state.value == State.READY) { "连接恢复中，请稍后操作" }
        val key = currentKey ?: return@withContext
        val epoch = historyEpoch
        val revision = runRevision
        batcher.flush()
        val params = JSONObject().put("sessionKey", key)
        val abortRun = activeRunId
        abortRun?.let { params.put("runId", it) }
        protocol.request("chat.abort", params)
        if (abortRun != null) perf.terminal(abortRun, key, "abort_ack", nowNs())
        if (epoch == historyEpoch) {
            batcher.flush()
            if (revision == runRevision) clearRun()
        }
    }

    data class PendingTask(
        val taskId: String,
        val approvalId: String,
        val digest: String,
        val prompt: String,
        val workDir: String,
        val mode: String,
        val budgetUsd: Double,
        val mayModifyFiles: Boolean
    )

    /** 读取待批准的 fjk 任务（走插件只读工具，需要本机签名设备身份）。 */
    suspend fun pendingTasks(): List<PendingTask> = withContext(Dispatchers.IO) {
        val params = org.json.JSONObject().put("name", "fjk_task_pending").put("args", org.json.JSONObject())
        val res = try { protocol.request("tools.invoke", params) } catch (e: CancellationException) { throw e } catch (e: Exception) { DeviceIdentity.debug("pending-error.txt", e.toString()); return@withContext emptyList() }
        DeviceIdentity.debug("pending-raw.txt", res.toString().take(1500))
        val out = res.optJSONObject("output") ?: return@withContext emptyList()
        val details = out.optJSONObject("details") ?: org.json.JSONObject(out.optString("content"))
        val arr = details.optJSONArray("tasks") ?: return@withContext emptyList()
        DeviceIdentity.debug("pending-count.txt", arr.length().toString())
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            PendingTask(
                taskId = o.optString("taskId"),
                approvalId = o.optString("approvalId"),
                digest = o.optString("digest"),
                prompt = o.optString("prompt"),
                workDir = o.optString("workFolder"),
                mode = o.optString("permissionMode"),
                budgetUsd = o.optDouble("budgetUsd", 0.0),
                mayModifyFiles = o.optBoolean("mayModifyFiles", false)
            )
        }
    }

    /** 批准/拒绝一个待办任务；失败抛出异常由调用方提示。 */
    suspend fun decidePendingTask(task: PendingTask, allow: Boolean): Boolean = withContext(Dispatchers.IO) {
        val args = org.json.JSONObject()
            .put("taskId", task.taskId)
            .put("approvalId", task.approvalId)
            .put("digest", task.digest)
        val params = org.json.JSONObject()
            .put("name", if (allow) "fjk_task_approve" else "fjk_task_deny")
            .put("args", args)
        val res = protocol.request("tools.invoke", params)
        val out = res.optJSONObject("output") ?: return@withContext false
        val details = out.optJSONObject("details") ?: org.json.JSONObject(out.optString("content"))
        val accepted = details.optString("approvalState") == if (allow) "approved" else "denied"
        if (accepted && allow) invokeTask("fjk_task_run", JSONObject().put("taskId", task.taskId))
        accepted
    }
    suspend fun resolveApproval(id: String, allow: Boolean) = withContext(Dispatchers.Main.immediate) {
        try {
            protocol.request("exec.approval.resolve", JSONObject().put("id", id)
                .put("decision", if (allow) "allow-once" else "deny"))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // 已过期/已在桌面处理/断线：本地卡必须移除，避免用户反复点击一个不存在的审批。
            _approvals.value = _approvals.value.filterNot { it.id == id }
            _error.value = "审批处理失败（可能已过期或已在别处处理）"
            return@withContext
        }
        _approvals.value = _approvals.value.filterNot { it.id == id }
    }

    /**
     * 断线重连或切换会话后，用网关的待办审批列表校正本地卡片。
     * 卡片只存在于内存，不重拉就会在重连后消失（桌面端仍挂着）。
     */
    private suspend fun syncPendingApprovals() = withContext(Dispatchers.Main.immediate) {
        val key = currentKey ?: return@withContext
        val expected = historyEpoch
        val raw = try {
            protocol.requestAny("exec.approval.list")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return@withContext
        }
        if (expected != historyEpoch || currentKey != key) return@withContext
        val array = raw as? JSONArray ?: return@withContext
        val pending = buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                if (item.optString("approvalKind").ifBlank { "exec" } != "exec") continue
                val id = item.optString("id")
                if (id.isBlank()) continue
                val sessionKey = item.optString("sessionKey")
                if (sessionKey.isNotBlank() && sessionKey != key) continue
                val command = item.optString("command").ifBlank { item.optString("request") }
                add(
                    Approval(
                        id = id,
                        title = command.ifBlank { "执行审批请求" },
                        sessionKey = sessionKey.takeIf { it.isNotBlank() },
                        expiresAtMs = item.optLong("expiresAtMs").takeIf { it > 0 }
                    )
                )
            }
        }
        _approvals.value = pending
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
                    val expires = inner.optLong("expiresAtMs").takeIf { it > 0 }
                        ?: p.optLong("expiresAtMs").takeIf { it > 0 }
                    _approvals.value = _approvals.value + Approval(id, title, key.takeIf { it.isNotBlank() }, expires)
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
                perf.terminal(run, key, if (phase == "end") "completed" else "error", receivedAtNs)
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
                if (delta.isNotEmpty()) perf.firstText(run, key, receivedAtNs)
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
                val delta = extractText(p.opt("delta"))
                if (delta.isNotEmpty()) perf.firstText(run, key, receivedAtNs)
                batcher.append(id, delta)
            } else {
                val text = extractText(content).ifEmpty { extractText(messageText) }.ifEmpty { extractText(p.opt("delta")) }
                if (text.isNotEmpty()) {
                    batcher.flush()
                    val rows = _chat.value.toMutableList()
                    val index = rows.indexOfLast { it.role == "assistant" && it.identity == id }
                    if (index < 0) rows.add(ChatLine("assistant", text, id))
                    else rows[index] = rows[index].copy(text = text)
                    setChat(rows)
                    perf.uiPublished(run, key, nowNs())
                }
            }
        }
        if (terminal) {
            batcher.flush()
            perf.terminal(run, key, when (state) { "final" -> "completed"; "aborted" -> "aborted"; else -> "error" }, receivedAtNs)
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
        val at = nowNs()
        for (id in batch.keys) perf.uiPublished(id, currentKey, at)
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
