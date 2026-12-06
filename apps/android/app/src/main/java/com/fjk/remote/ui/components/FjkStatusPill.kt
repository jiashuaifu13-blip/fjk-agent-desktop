package com.fjk.remote.ui.components

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors

enum class FjkStatusTone {
    Success,
    Warning,
    Danger,
    Neutral
}

@Composable
fun FjkStatusPill(
    label: String,
    tone: FjkStatusTone,
    modifier: Modifier = Modifier
) {
    val extra = LocalFjkExtraColors.current
    val (container, content) = when (tone) {
        FjkStatusTone.Success -> extra.successContainer to extra.onSuccessContainer
        FjkStatusTone.Warning -> extra.warningContainer to extra.onWarningContainer
        FjkStatusTone.Danger -> extra.dangerContainer to extra.onDangerContainer
        FjkStatusTone.Neutral -> MaterialTheme.colorScheme.surfaceVariant to
            MaterialTheme.colorScheme.onSurfaceVariant
    }

    Surface(
        modifier = modifier,
        color = container,
        contentColor = content,
        shape = CircleShape
    ) {
        Text(
            text = label,
            modifier = Modifier.padding(
                horizontal = FjkTokens.Spacing.md,
                vertical = FjkTokens.Spacing.xs
            ),
            style = MaterialTheme.typography.labelMedium
        )
    }
}
