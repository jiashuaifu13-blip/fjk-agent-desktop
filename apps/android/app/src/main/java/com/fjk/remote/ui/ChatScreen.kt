package com.fjk.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fjk.remote.net.RemoteSession

@Composable
fun ChatScreen(
    sessionKey: String,
    messages: List<RemoteSession.ChatLine>,
    busy: Boolean,
    error: String?,
    approvalNotice: String? = null,
    onBack: () -> Unit,
    onSend: (String) -> Unit,
    onAbort: () -> Unit
) {
    var draft by remember(sessionKey) { mutableStateOf("") }
    val scroll = rememberLazyListState()
    LaunchedEffect(messages.size, messages.lastOrNull()?.text) {
        if (messages.isNotEmpty()) scroll.animateScrollToItem(messages.lastIndex)
    }
    Column(Modifier.fillMaxSize().padding(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = onBack) { Text("会话列表") }
            Button(onClick = onAbort) { Text("停止生成") }
        }
        Text(sessionKey)
        ApprovalNoticeBar(notice = approvalNotice)
        LazyColumn(modifier = Modifier.weight(1f), state = scroll) {
            items(messages, key = { it.identity }) { line ->
                Text(
                    text = "${if (line.role == "user") "我" else "助手"}：${line.text}",
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)
                )
            }
        }
        if (busy) Text("请求发送中…")
        if (!error.isNullOrBlank()) Text("错误：$error")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                modifier = Modifier.weight(1f),
                placeholder = { Text("输入消息") },
                maxLines = 4,
                keyboardOptions = KeyboardOptions.Default
            )
            Button(onClick = {
                val message = draft.trim()
                if (message.isNotEmpty()) {
                    draft = ""
                    onSend(message)
                }
            }, enabled = draft.isNotBlank() && !busy) { Text("发送") }
        }
    }
}

/** 审批订阅降级的独立提示：灰色条，不挡输入、不弹模态框、不清聊天历史。 */
@Composable
private fun ApprovalNoticeBar(notice: String?) {
    if (notice.isNullOrBlank()) return
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
    ) {
        Text(
            text = notice,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            style = MaterialTheme.typography.bodySmall
        )
    }
}
