package com.fjk.remote.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors

@Composable
fun FjkMessageBubble(
    roleLabel: String,
    message: String,
    isUser: Boolean,
    modifier: Modifier = Modifier
) {
    val extra = LocalFjkExtraColors.current
    val bubbleColor: Color = if (isUser) extra.bubbleUser else extra.bubbleAssistant
    val horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = horizontalArrangement
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth(FjkTokens.Size.messageMaxWidthFraction)
                .clip(RoundedCornerShape(FjkTokens.Radius.bubble))
                .background(bubbleColor)
                .padding(
                    horizontal = FjkTokens.Spacing.md,
                    vertical = FjkTokens.Spacing.sm
                ),
            verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.xs)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = roleLabel,
                    color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.labelMedium
                )
                FjkCopyButton(text = message)
            }
            Text(
                text = message,
                color = MaterialTheme.colorScheme.onSurface,
                style = MaterialTheme.typography.bodyLarge
            )
        }
    }
}
