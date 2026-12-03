package com.fjk.remote.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.fjk.remote.net.RemoteSession

@Composable
fun SessionListScreen(
    sessions: List<RemoteSession.SessionEntry>,
    onRefresh: () -> Unit,
    onChoose: (String) -> Unit,
    onDisconnect: () -> Unit,
    error: String? = null
) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(onClick = onRefresh) { Text("刷新会话") }
            Button(onClick = onDisconnect) { Text("断开连接") }
        }
        // 会话列表为空时把错误原因显示出来，避免"暂无会话"掩盖真实失败
        if (!error.isNullOrBlank()) {
            Text(error, color = Color(0xFFB3261E), modifier = Modifier.padding(top = 12.dp))
        }
        if (sessions.isEmpty() && error.isNullOrBlank()) Text("暂无会话，尝试刷新")
        LazyColumn {
            items(sessions, key = { it.key }) { session ->
                Column(Modifier.fillMaxWidth().clickable { onChoose(session.key) }.padding(vertical = 14.dp)) {
                    Text(session.title)
                    Text(session.key)
                }
                HorizontalDivider()
            }
        }
    }
}
