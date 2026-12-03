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
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fjk.remote.net.RemoteSession

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ApprovalSheet(
    approval: RemoteSession.Approval,
    onDecision: (id: String, allow: Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(20.dp)) {
            Text("远程执行审批")
            Text(approval.title)
            if (!approval.sessionKey.isNullOrBlank()) Text("会话：${approval.sessionKey}")
            Text("请确认是否允许本次执行；允许仅生效一次。")
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = { onDecision(approval.id, false) }) { Text("拒绝") }
                Button(onClick = { onDecision(approval.id, true) }) { Text("允许一次") }
            }
        }
    }
}
