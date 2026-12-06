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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors
import com.fjk.remote.ui.components.FjkMessageBubble
import com.fjk.remote.ui.components.FjkNoticeBar
import com.fjk.remote.ui.components.FjkStatusPill
import com.fjk.remote.ui.components.FjkStatusTone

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
    val extra = LocalFjkExtraColors.current

    LaunchedEffect(messages.size, messages.lastOrNull()?.text) {
        if (messages.isNotEmpty()) scroll.animateScrollToItem(messages.lastIndex)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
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
            Button(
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
                    isUser = isUser
                )
            }
        }

        if (busy) {
            FjkStatusPill(
                label = "请求发送中…",
                tone = FjkStatusTone.Warning
            )
        }

        if (!error.isNullOrBlank()) {
            Text(
                text = "错误：$error",
                color = extra.danger,
                style = MaterialTheme.typography.bodySmall
            )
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
                Button(
                    onClick = {
                        val message = draft.trim()
                        if (message.isNotEmpty()) {
                            draft = ""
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
