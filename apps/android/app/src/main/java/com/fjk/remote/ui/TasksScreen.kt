package com.fjk.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.ui.components.FjkBrandHeader
import com.fjk.remote.ui.components.FjkCopyButton
import com.fjk.remote.ui.components.FjkEmptyState
import com.fjk.remote.ui.components.FjkPressButton

@Composable
fun TasksScreen(
    tasks: List<RemoteSession.TaskSummary>,
    busy: Boolean,
    error: String?,
    onRefresh: () -> Unit,
    onBack: () -> Unit,
    onContinue: (String, String, Boolean) -> Unit = { _, _, _ -> }
) {
    var expandedId by remember { mutableStateOf<String?>(null) }
    var continuing by remember { mutableStateOf<RemoteSession.TaskSummary?>(null) }
    var continuationPrompt by remember { mutableStateOf("") }
    var allowEdits by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().padding(horizontal = FjkTokens.Spacing.lg, vertical = FjkTokens.Spacing.xl)) {
        FjkBrandHeader(title = "任务")
        Spacer(Modifier.height(FjkTokens.Spacing.md))
        Row(horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)) {
            FjkPressButton(onClick = onRefresh, enabled = !busy, modifier = Modifier.weight(1f)) { Text(if (busy) "刷新中…" else "刷新") }
            OutlinedButton(onClick = onBack, modifier = Modifier.weight(1f)) { Text("会话列表") }
        }
        if (!error.isNullOrBlank()) Text("读取任务失败：$error", color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = FjkTokens.Spacing.sm))
        if (tasks.isEmpty() && error.isNullOrBlank()) {
            FjkEmptyState(title = if (busy) "正在读取任务…" else "暂无任务", modifier = Modifier.weight(1f).fillMaxWidth())
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(vertical = FjkTokens.Spacing.md),
                verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
            ) {
                items(tasks, key = { it.taskId }) { task ->
                    val expanded = expandedId == task.taskId
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(FjkTokens.Radius.panel),
                        onClick = { expandedId = if (expanded) null else task.taskId }
                    ) {
                        Column(Modifier.padding(FjkTokens.Spacing.md), verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.xs)) {
                            Text(statusLabel(task.status), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                            Text((if (expanded) task.fullPrompt else task.prompt).ifBlank { "（无提示词）" }, maxLines = if (expanded) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis)
                            Text("${duration(task.elapsedMs)} · $${"%.4f".format(task.cost)} · ${task.branch ?: "无分支"}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (expanded) {
                                Text("工作目录：${task.workFolder}", style = MaterialTheme.typography.bodySmall)
                                FjkCopyButton(text = task.fullPrompt, label = "复制提示词")
                                FjkCopyButton(text = task.taskId, label = "复制任务 ID")
                                FjkCopyButton(text = task.workFolder, label = "复制工作目录")
                                Text("权限模式：${task.permissionMode}", style = MaterialTheme.typography.bodySmall)
                                Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(FjkTokens.Radius.field)) {
                                    Text(task.tail.ifBlank { "（暂无日志）" }, modifier = Modifier.fillMaxWidth().heightIn(max = FjkTokens.Size.logPanelMaxHeight).verticalScroll(rememberScrollState()).padding(FjkTokens.Spacing.sm), fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                                }
                                if (task.tail.isNotBlank()) FjkCopyButton(text = task.tail, label = "复制日志")
                                FjkPressButton(onClick = { continuing = task; continuationPrompt = ""; allowEdits = false }) { Text("继续这个任务") }
                            }
                        }
                    }
                }
            }
        }
    }
    continuing?.let { task ->
        AlertDialog(
            onDismissRequest = { continuing = null },
            title = { Text("继续这个任务") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)) {
                    Text("续跑会复用原 Claude 会话和工作区，并需要在手机上重新批准。")
                    OutlinedTextField(value = continuationPrompt, onValueChange = { continuationPrompt = it }, label = { Text("本轮要继续做什么") }, minLines = 3)
                    Row(horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.xs)) {
                        Checkbox(checked = allowEdits, onCheckedChange = { allowEdits = it })
                        Text("允许修改文件", modifier = Modifier.padding(top = FjkTokens.Spacing.md))
                    }
                }
            },
            confirmButton = { FjkPressButton(onClick = { onContinue(task.taskId, continuationPrompt, allowEdits); continuing = null }, enabled = continuationPrompt.isNotBlank()) { Text("创建待批准任务") } },
            dismissButton = { OutlinedButton(onClick = { continuing = null }) { Text("取消") } }
        )
    }
}

private fun statusLabel(status: String): String = when (status) {
    "starting", "running" -> "运行中"
    "awaiting_approval" -> "待批准"
    "completed" -> "完成"
    "failed", "create_failed" -> "失败"
    "cancelled", "denied" -> "已取消"
    else -> status
}

private fun duration(milliseconds: Long): String {
    val seconds = (milliseconds.coerceAtLeast(0) / 1000)
    return if (seconds >= 60) "${seconds / 60}分${seconds % 60}秒" else "${seconds}秒"
}
