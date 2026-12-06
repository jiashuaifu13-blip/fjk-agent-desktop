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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors
import com.fjk.remote.ui.components.FjkBrandHeader
import com.fjk.remote.ui.components.FjkEmptyState
import com.fjk.remote.ui.components.FjkSessionRow

@Composable
fun SessionListScreen(
    sessions: List<RemoteSession.SessionEntry>,
    onRefresh: () -> Unit,
    onChoose: (String) -> Unit,
    onDisconnect: () -> Unit,
    error: String? = null
) {
    val extra = LocalFjkExtraColors.current

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = FjkTokens.Spacing.lg, vertical = FjkTokens.Spacing.xl)
    ) {
        FjkBrandHeader(title = "会话列表")
        Spacer(Modifier.height(FjkTokens.Spacing.xl))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
        ) {
            Button(
                onClick = onRefresh,
                modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("刷新会话")
            }
            OutlinedButton(
                onClick = onDisconnect,
                modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("断开连接")
            }
        }

        if (!error.isNullOrBlank()) {
            Text(
                text = error,
                color = extra.danger,
                modifier = Modifier.padding(top = FjkTokens.Spacing.md),
                style = MaterialTheme.typography.bodyMedium
            )
        }

        if (sessions.isEmpty() && error.isNullOrBlank()) {
            FjkEmptyState(
                title = "暂无会话，尝试刷新",
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
            )
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentPadding = PaddingValues(vertical = FjkTokens.Spacing.md),
                verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
            ) {
                items(sessions, key = { it.key }) { session ->
                    FjkSessionRow(
                        title = session.title,
                        sessionKey = session.key,
                        onClick = { onChoose(session.key) }
                    )
                }
            }
        }
    }
}
