package com.fjk.remote

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.fjk.remote.data.PairingClient
import com.fjk.remote.data.TokenStore
import com.fjk.remote.net.DeviceIdentity
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTheme
import com.fjk.remote.ui.ApprovalSheet
import com.fjk.remote.ui.ChatScreen
import com.fjk.remote.ui.ConnectScreen
import com.fjk.remote.ui.SessionListScreen
import com.fjk.remote.ui.TasksScreen
import com.fjk.remote.ui.components.FjkPageEntrance
import com.fjk.remote.ui.components.LocalFjkRestoringChat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = TokenStore(applicationContext)
        // 设备身份：网关 connect 需要签名设备块；首次启动生成 Ed25519 密钥并算出 deviceId。
        try {
            DeviceIdentity.ensure(applicationContext)
            android.util.Log.i("FJK_DEVICE", "deviceId=" + DeviceIdentity.id)
        } catch (e: Exception) {
            android.util.Log.e("FJK_DEVICE", "ensure failed: " + e, e)
            runCatching {
                java.io.File(filesDir, "device-id-error.txt")
                    .writeText(e.toString() + "\n" + e.stackTraceToString())
            }
        }
        setContent {
            FjkTheme {
                Surface(Modifier.fillMaxSize()) {
                    RemoteApp(store)
                }
            }
        }
    }
}

@Composable
private fun RemoteApp(tokens: TokenStore) {
    val scope = rememberCoroutineScope()
    val remote = remember(tokens) { RemoteSession(scope, tokens) }
    val pairing = remember { PairingClient() }
    DisposableEffect(remote) { onDispose { remote.shutdown() } }
    val state by remote.state.collectAsState()
    val remoteError by remote.error.collectAsState()
    val sessions by remote.sessions.collectAsState()
    val messages by remote.chat.collectAsState()
    val taskOutcomes by remote.taskOutcomes.collectAsState()
    val approvals by remote.approvals.collectAsState()
    val approvalNotice by remote.approvalNotice.collectAsState()
    var page by remember { mutableStateOf("connect") }
    var currentKey by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var uiError by remember { mutableStateOf<String?>(null) }
    var dismissedApproval by remember { mutableStateOf<String?>(null) }
    var pendingTasks by remember { mutableStateOf<List<RemoteSession.PendingTask>>(emptyList()) }
    var taskSummaries by remember { mutableStateOf<List<RemoteSession.TaskSummary>>(emptyList()) }
    LaunchedEffect(remote) {
        if (!tokens.deviceToken.isNullOrBlank() && !tokens.gatewayToken.isNullOrBlank()) remote.connect()
    }
    LaunchedEffect(state) {
        while (state == RemoteSession.State.READY) {
            pendingTasks = try { remote.pendingTasks() } catch (e: CancellationException) { throw e } catch (e: Exception) { emptyList() }
            kotlinx.coroutines.delay(4000)
        }
    }
    LaunchedEffect(state) {
        while (state == RemoteSession.State.READY) {
            kotlinx.coroutines.delay(3000)
            remote.refreshTaskOutcomes()
        }
    }
    LaunchedEffect(state) {
        if (state == RemoteSession.State.READY && page == "connect") page = "sessions"
        if (state == RemoteSession.State.DISCONNECTED) page = "connect"
    }
    val guarded: (suspend () -> Unit) -> Unit = { action ->
        scope.launch {
            busy = true
            uiError = null
            try { action() } catch (e: CancellationException) { throw e } catch (e: Exception) { uiError = e.message ?: "操作失败" }
            finally { busy = false }
        }
    }
    LaunchedEffect(page, state) {
        if (page == "tasks" && state == RemoteSession.State.READY) {
            try { taskSummaries = remote.taskList() } catch (e: CancellationException) { throw e }
            catch (e: Exception) { uiError = e.message ?: "任务列表读取失败" }
        }
    }
    Box(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalFjkRestoringChat provides (state != RemoteSession.State.READY)) {
            FjkPageEntrance(page) {
                when (page) {
                    "connect" -> ConnectScreen(
                        initialToken = remember { tokens.gatewayToken.orEmpty() },
                        hasPairing = tokens.deviceToken != null,
                        busy = busy,
                        status = when (state) {
                            RemoteSession.State.DISCONNECTED -> "未连接"
                            RemoteSession.State.CONNECTING -> "正在连接中继 / 重连中"
                            RemoteSession.State.HANDSHAKING -> "等待 Gateway v4 握手"
                            RemoteSession.State.READY -> "已连接"
                        },
                        error = uiError ?: remoteError,
                        onPair = { gateway, code ->
                            guarded {
                                val result = pairing.pair(code)
                                tokens.gatewayToken = gateway
                                tokens.deviceToken = result.deviceToken
                                remote.connect()
                            }
                        },
                        onConnect = { gateway ->
                            tokens.gatewayToken = gateway
                            remote.connect()
                        }
                    )
                    "sessions" -> SessionListScreen(
                        sessions = sessions,
                        onRefresh = { guarded { remote.refreshSessions() } },
                        onChoose = { key ->
                            if (state == RemoteSession.State.READY) {
                                currentKey = key
                                page = "chat"
                                guarded { remote.openSession(key) }
                            } else uiError = "连接恢复中，请稍后操作"
                        },
                        onTasks = { page = "tasks" },
                        onDisconnect = { remote.disconnect() },
                        error = uiError ?: remoteError
                    )
                    "tasks" -> TasksScreen(
                        tasks = taskSummaries,
                        busy = busy,
                        error = uiError ?: remoteError,
                        onRefresh = { guarded { taskSummaries = remote.taskList() } },
                        onBack = { page = "sessions" },
                        onContinue = { taskId, prompt, allowEdits -> guarded {
                            remote.continueTask(taskId, prompt, allowEdits)
                            pendingTasks = remote.pendingTasks()
                            if (currentKey.isBlank()) currentKey = sessions.firstOrNull()?.key.orEmpty()
                            if (currentKey.isNotBlank()) remote.openSession(currentKey)
                            page = "chat"
                        } }
                    )
                    "chat" -> ChatScreen(
                        sessionKey = currentKey,
                        messages = messages,
                        busy = busy || state != RemoteSession.State.READY,
                        error = uiError ?: remoteError ?: if (state != RemoteSession.State.READY) "连接恢复中…" else null,
                        approvalNotice = approvalNotice,
                        pendingTasks = pendingTasks,
                        taskOutcomes = taskOutcomes.values.filter { it.sessionKey == currentKey },
                        onRetryTask = { id -> guarded { remote.retryTask(id) } },
                        onCancelTask = { id -> guarded { remote.cancelTask(id) } },
                        onDecidePending = { task, allow ->
                            guarded {
                                val ok = remote.decidePendingTask(task, allow)
                                if (ok) {
                                    pendingTasks = pendingTasks.filterNot { it.taskId == task.taskId }
                                } else {
                                    uiError = "该任务已处理或已过期"
                                }
                                pendingTasks = try { remote.pendingTasks() } catch (e: Exception) { emptyList() }
                            }
                        },
                        onBack = { page = "sessions" },
                        onSend = { text -> guarded { remote.sendChat(text) } },
                        onAbort = { guarded { remote.abortChat() } }
                    )
                }
            }
        }
        val visible = approvals.firstOrNull { it.id != dismissedApproval }
        if (visible != null) {
            ApprovalSheet(
                approval = visible,
                onDecision = { id, allow ->
                    guarded {
                        remote.resolveApproval(id, allow)
                        dismissedApproval = null
                    }
                },
                onDismiss = { dismissedApproval = visible.id }
            )
        }
    }
}
