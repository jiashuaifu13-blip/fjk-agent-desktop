package com.fjk.remote.ui.components

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.fjk.remote.theme.LocalFjkExtraColors
import com.fjk.remote.theme.FjkTokens

@Composable
fun FjkNoticeBar(
    text: String,
    modifier: Modifier = Modifier
) {
    FjkNoticeSurface(
        text = text,
        modifier = modifier,
        container = MaterialTheme.colorScheme.surfaceVariant,
        content = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

@Composable
fun FjkErrorNotice(text: String, modifier: Modifier = Modifier) {
    val colors = LocalFjkExtraColors.current
    FjkNoticeSurface(text, modifier, colors.dangerContainer, colors.onDangerContainer)
}

@Composable
private fun FjkNoticeSurface(
    text: String,
    modifier: Modifier,
    container: Color,
    content: Color
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = container,
        contentColor = content,
        shape = RoundedCornerShape(FjkTokens.Radius.panel)
    ) {
        Text(
            text = text,
            modifier = Modifier.padding(
                horizontal = FjkTokens.Spacing.md,
                vertical = FjkTokens.Spacing.sm
            ),
            style = MaterialTheme.typography.bodySmall
        )
    }
}
