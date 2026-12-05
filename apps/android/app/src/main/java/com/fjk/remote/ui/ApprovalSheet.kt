package com.fjk.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fjk.remote.net.RemoteSession
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ApprovalSheet(
    approval: RemoteSession.Approval,
    onDecision: (id: String, allow: Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    // 审批大约 38 秒后失效，显示倒计时避免用户在过期卡片上反复点。
    var now by remember(approval.id) { mutableLongStateOf(System.currentTimeMillis()) }
    val expires = approval.expiresAtMs
    if (expires != null && expires > 0) {
        LaunchedEffect(approval.id) {
            while (true) {
                now = System.currentTimeMillis()
                if (expires - now <= 0L) break
                delay(1000)
            }
        }
    }
    val remaining = expires?.let { ((it - now) / 1000).coerceAtLeast(0) }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(20.dp)) {
            Text("远程执行审批")
            Text(approval.title)
            if (!approval.sessionKey.isNullOrBlank()) Text("会话：${approval.sessionKey}")
            if (remaining != null) {
                Text(if (remaining > 0) "剩余 ${remaining} 秒" else "已过期，请让电脑端重新发起")
            }
            Text("请确认是否允许本次执行；允许仅生效一次。")
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = { onDecision(approval.id, false) }) { Text("拒绝") }
                Button(
                    onClick = { onDecision(approval.id, true) },
                    enabled = remaining == null || remaining > 0
                ) { Text("允许一次") }
            }
        }
    }
}
