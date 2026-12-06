package com.fjk.remote.ui.components

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.fjk.remote.theme.FjkTokens

@Composable
fun FjkNoticeBar(
    text: String,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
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
