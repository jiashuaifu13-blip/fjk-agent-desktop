package com.fjk.remote.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fjk.remote.net.RemoteSession
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.ui.components.FjkApprovalCard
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
    val remainingLabel = when {
        remaining == null -> null
        remaining > 0 -> "剩余 ${remaining} 秒"
        else -> "已过期，请让电脑端重新发起"
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
        scrimColor = MaterialTheme.colorScheme.scrim
    ) {
        FjkApprovalCard(
            title = approval.title,
            sessionKey = approval.sessionKey,
            remainingLabel = remainingLabel,
            expired = remaining != null && remaining <= 0,
            onDeny = { onDecision(approval.id, false) },
            onAllow = { onDecision(approval.id, true) },
            modifier = Modifier
                .fillMaxWidth()
                .padding(
                    horizontal = FjkTokens.Spacing.lg,
                    vertical = FjkTokens.Spacing.sm
                )
        )
    }
}
