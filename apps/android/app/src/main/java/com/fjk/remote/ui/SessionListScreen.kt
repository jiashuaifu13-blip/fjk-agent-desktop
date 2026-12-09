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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import androidx.compose.ui.Modifier
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.ui.components.FjkPressButton
import com.fjk.remote.ui.components.FjkErrorNotice
import com.fjk.remote.ui.components.FjkBrandHeader
import com.fjk.remote.ui.components.FjkEmptyState
import com.fjk.remote.ui.components.FjkSessionRow
import com.fjk.remote.ui.components.FjkSessionSkeleton

@Composable
fun SessionListScreen(
    sessions: List<RemoteSession.SessionEntry>,
    onRefresh: () -> Unit,
    onTasks: () -> Unit = {},
    onChoose: (String) -> Unit,
    onDisconnect: () -> Unit,
    error: String? = null
) {
    // The network layer exposes no distinct initial-load completion signal.
    // A bounded first-entry placeholder avoids inventing a loading state.
    var initialPlaceholder by remember { mutableStateOf(sessions.isEmpty() && error.isNullOrBlank()) }
    LaunchedEffect(Unit) {
        delay(FjkTokens.Motion.initialSkeletonMs)
        initialPlaceholder = false
    }
    LaunchedEffect(sessions.isEmpty(), error) {
        if (sessions.isNotEmpty() || !error.isNullOrBlank()) initialPlaceholder = false
    }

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
            FjkPressButton(
                onClick = onRefresh,
                modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("刷新会话")
            }
            OutlinedButton(
                onClick = onTasks,
                modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) {
                Text("任务")
            }
            OutlinedButton(
                onClick = onDisconnect,
                modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                shape = RoundedCornerShape(FjkTokens.Radius.button)
            ) { Text("断开连接") }
        }

        if (!error.isNullOrBlank()) {
            FjkErrorNotice(text = error, modifier = Modifier.padding(top = FjkTokens.Spacing.md))
        }

        if (sessions.isEmpty() && error.isNullOrBlank()) {
            if (initialPlaceholder) {
                FjkSessionSkeleton(Modifier.fillMaxWidth().weight(1f))
            } else {
                FjkEmptyState(
                    title = "暂无会话，尝试刷新",
                    modifier = Modifier.fillMaxWidth().weight(1f)
                )
            }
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
