package com.fjk.remote.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.ui.components.FjkPressButton
import com.fjk.remote.ui.components.FjkErrorNotice
import com.fjk.remote.ui.components.FjkMessageBubble
import com.fjk.remote.ui.components.LocalFjkRestoringChat
import com.fjk.remote.ui.components.fjkMessageEntrance
import com.fjk.remote.ui.components.rememberFjkMessageEntrances
import com.fjk.remote.ui.components.FjkNoticeBar
import com.fjk.remote.ui.components.FjkStatusPill
import com.fjk.remote.ui.components.FjkStatusTone
import com.fjk.remote.ui.components.FjkTaskProgressBar
import com.fjk.remote.ui.components.findFjkTaskProgress

/** Input order is the local task creation sequence; active work wins over history. */
fun visibleOutcomes(all: List<RemoteSession.TaskOutcome>, currentKey: String): List<RemoteSession.TaskOutcome> {
    val current = all.filter { it.sessionKey == currentKey }
    val active = current.filter { it.status in setOf("preparing", "awaiting_approval", "starting", "running", "unknown") }
    return (active.lastOrNull() ?: current.lastOrNull())?.let { listOf(it) } ?: emptyList()
}

@Composable
fun ChatScreen(
    sessionKey: String,
    messages: List<RemoteSession.ChatLine>,
    busy: Boolean,
    error: String?,
    approvalNotice: String? = null,
    pendingTasks: List<RemoteSession.PendingTask> = emptyList(),
    taskOutcomes: List<RemoteSession.TaskOutcome> = emptyList(),
    onRetryTask: (String) -> Unit = {},
    onCancelTask: (String) -> Unit = {},
    onDecidePending: (RemoteSession.PendingTask, Boolean) -> Unit = { _, _ -> },
    onBack: () -> Unit,
    onSend: (String) -> Unit,
    onAbort: () -> Unit
) {
    var draft by remember(sessionKey) { mutableStateOf("") }
    val scroll = rememberLazyListState()
    // The first openSession runs through the existing guarded/busy path.
    // Suppress history even when the first snapshot is empty.
    var openingHistory by remember(sessionKey) { mutableStateOf(true) }
    var observedOpeningBusy by remember(sessionKey) { mutableStateOf(busy) }
    val restoring = LocalFjkRestoringChat.current
    val entrances = rememberFjkMessageEntrances(
        sessionKey = sessionKey,
        identities = messages.map { it.identity },
        suppressNew = openingHistory || restoring
    )
    val taskProgress = remember(messages) { findFjkTaskProgress(messages.map { it.text }) }

    SideEffect {
        if (openingHistory) {
            if (busy) observedOpeningBusy = true
            if (!busy && (observedOpeningBusy || messages.isNotEmpty())) openingHistory = false
        }
    }

    LaunchedEffect(messages.size, messages.lastOrNull()?.text) {
        if (messages.isNotEmpty()) scroll.animateScrollToItem(messages.lastIndex)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .imePadding()
            .padding(horizontal = FjkTokens.Spacing.md, vertical = FjkTokens.Spacing.sm),
        verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
        ) {
            OutlinedButton(
                onClick = onBack,
                modifier = Modifier.height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("会话列表")
            }
            FjkPressButton(
                onClick = onAbort,
                modifier = Modifier.height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("停止生成")
            }
        }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = MaterialTheme.colorScheme.surface,
            shape = RoundedCornerShape(FjkTokens.Radius.panel)
        ) {
            Text(
                text = sessionKey,
                modifier = Modifier.padding(
                    horizontal = FjkTokens.Spacing.md,
                    vertical = FjkTokens.Spacing.sm
                ),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall
            )
        }

        if (!approvalNotice.isNullOrBlank()) {
            FjkNoticeBar(text = approvalNotice)
        }

        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            state = scroll,
            contentPadding = PaddingValues(vertical = FjkTokens.Spacing.xs),
            verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
        ) {
            items(messages, key = { it.identity }) { line ->
                val isUser = line.role == "user"
                FjkMessageBubble(
                    roleLabel = if (isUser) "我" else "助手",
                    message = line.text,
                    isUser = isUser,
                    modifier = Modifier.fjkMessageEntrance(entrances[line.identity])
                )
            }
            items(pendingTasks) { task ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(FjkTokens.Radius.panel)
                ) {
                    Column(Modifier.padding(FjkTokens.Spacing.sm), verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.xxs)) {
                        Text(
                            text = if (task.mayModifyFiles) "Claude 任务待确认 · 可改文件" else "Claude 任务待确认 · 只读",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = task.prompt,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = "${task.workDir} · 预算 $" + "%.2f".format(task.budgetUsd) + " · " + task.mode,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)) {
                            FjkPressButton(onClick = { onDecidePending(task, false) }) { Text("拒绝") }
                            FjkPressButton(onClick = { onDecidePending(task, true) }) { Text("允许") }
                        }
                    }
                }
            }
            items(visibleOutcomes(taskOutcomes, sessionKey)) { task ->
                Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(FjkTokens.Radius.panel)) {
                    Column(Modifier.padding(FjkTokens.Spacing.sm)) {
                        Text(when (task.status) {
                            "preparing" -> "任务准备中"
                            "awaiting_approval" -> "任务待批准"
                            "starting", "running" -> "任务运行中"
                            "completed" -> "任务完成"
                            "failed", "create_failed" -> "任务失败"
                            "cancelled" -> "任务已取消"
                            else -> "任务状态待同步"
                        })
                        Text(task.prompt.ifBlank { task.taskId.takeLast(8) })
                        if (task.summary.isNotBlank()) Text(task.summary)
                        if (task.taskId.isNotBlank() && task.status in setOf("preparing", "awaiting_approval", "starting", "running", "unknown")) {
                            FjkPressButton(onClick = { onCancelTask(task.taskId) }) { Text("取消") }
                        }
                        if (task.status in setOf("completed", "failed")) Text("花费 $${task.cost} · ${task.elapsedMs / 1000} 秒 · ${task.branch}")
                        if (task.status in setOf("create_failed", "unknown") && task.taskId.isBlank()) {
                            FjkPressButton(onClick = { onRetryTask(task.requestId) }) { Text("重试") }
                        }
                    }
                }
            }
        }

        if (busy) {
            FjkStatusPill(
                label = "请求发送中…",
                tone = FjkStatusTone.Warning
            )
        }

        if (!error.isNullOrBlank()) {
            FjkErrorNotice(text = "错误：$error")
        }

        if (taskProgress != null) {
            FjkTaskProgressBar(progress = taskProgress)
        }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = MaterialTheme.colorScheme.surface,
            shape = RoundedCornerShape(FjkTokens.Radius.card)
        ) {
            Row(
                modifier = Modifier.padding(FjkTokens.Spacing.sm),
                horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("输入消息") },
                    maxLines = 4,
                    keyboardOptions = KeyboardOptions.Default,
                    shape = RoundedCornerShape(FjkTokens.Radius.field)
                )
                FjkPressButton(
                    onClick = {
                        val message = draft.trim()
                        if (message.isNotEmpty()) {
                            draft = ""
                            openingHistory = false // UI animation gate only.
                            onSend(message)
                        }
                    },
                    enabled = draft.isNotBlank() && !busy,
                    modifier = Modifier.height(FjkTokens.Size.buttonHeight),
                    shape = RoundedCornerShape(FjkTokens.Radius.button)
                ) {
                    Text("发送")
                }
            }
        }
    }
}
