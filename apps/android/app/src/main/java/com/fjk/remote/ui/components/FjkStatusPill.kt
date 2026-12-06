package com.fjk.remote.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.graphics.luminance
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

    val darkPolarity = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val animatedContainer = key(darkPolarity) {
        animateColorAsState(
            targetValue = container,
            animationSpec = tween(FjkTokens.Motion.statusColorMs, easing = FastOutSlowInEasing),
            label = "fjk-status-container"
        )
    }
    // Foregrounds are kept opaque and switch with the semantic tone; animate
    // the background only. Within each theme the semantic foregrounds share
    // the same light/dark polarity, preserving readable intermediate frames.
    Surface(
        modifier = modifier,
        color = animatedContainer.value,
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
