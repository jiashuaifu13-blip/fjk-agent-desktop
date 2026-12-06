package com.fjk.remote.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import com.fjk.remote.theme.FjkTokens

/** One interaction source drives both Material ripple and visual press feedback. */
@Composable
fun FjkPressButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(FjkTokens.Radius.button),
    content: @Composable RowScope.() -> Unit
) {
    val source = remember { MutableInteractionSource() }
    val pressed = source.collectIsPressedAsState()
    val active = enabled && pressed.value
    val scale = animateFloatAsState(
        targetValue = if (active) FjkTokens.Motion.pressedScale else 1f,
        animationSpec = tween(
            durationMillis = if (active) FjkTokens.Motion.pressInMs else FjkTokens.Motion.pressOutMs,
            easing = FastOutSlowInEasing
        ),
        label = "fjk-button-press"
    )
    Button(
        onClick = onClick,
        modifier = modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
        },
        enabled = enabled,
        shape = shape,
        interactionSource = source,
        content = content
    )
}
