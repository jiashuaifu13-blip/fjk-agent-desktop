package com.fjk.remote.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.fjk.remote.theme.FjkTokens

@Composable
fun FjkApprovalCard(
    title: String,
    sessionKey: String?,
    remainingLabel: String?,
    expired: Boolean,
    onDeny: () -> Unit,
    onAllow: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(FjkTokens.Radius.card),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface
        )
    ) {
        Column(
            modifier = Modifier.padding(FjkTokens.Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.md)
        ) {
            Text(
                text = "远程执行审批",
                color = MaterialTheme.colorScheme.primary,
                style = MaterialTheme.typography.titleLarge
            )
            Text(
                text = title,
                color = MaterialTheme.colorScheme.onSurface,
                style = MaterialTheme.typography.bodyLarge
            )
            if (!sessionKey.isNullOrBlank()) {
                Text(
                    text = "会话：$sessionKey",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall
                )
            }
            if (!remainingLabel.isNullOrBlank()) {
                FjkStatusPill(
                    label = remainingLabel,
                    tone = if (expired) FjkStatusTone.Danger else FjkStatusTone.Warning
                )
            }
            Text(
                text = "请确认是否允许本次执行；允许仅生效一次。",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyMedium
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
            ) {
                OutlinedButton(
                    onClick = onDeny,
                    modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                    shape = RoundedCornerShape(FjkTokens.Radius.button)
                ) {
                    Text("拒绝")
                }
                Button(
                    onClick = onAllow,
                    enabled = !expired,
                    modifier = Modifier.weight(1f).height(FjkTokens.Size.buttonHeight),
                    shape = RoundedCornerShape(FjkTokens.Radius.button)
                ) {
                    Text("允许一次")
                }
            }
        }
    }
}
