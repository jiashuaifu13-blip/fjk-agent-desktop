package com.fjk.remote.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import com.fjk.remote.theme.FjkTokens

/** UI-only hint: reconnect restoration must not animate historical messages. */
val LocalFjkRestoringChat = staticCompositionLocalOf { false }

/**
 * Owned by the screen, outside LazyColumn. An animation is started at insertion,
 * not when a recycled/offscreen item enters composition. Text is never a key.
 * Seen IDs survive removal/reinsertion for the lifetime of this session screen.
 */
@Composable
fun rememberFjkMessageEntrances(
    sessionKey: String,
    identities: List<String>,
    suppressNew: Boolean
): Map<String, Animatable<Float, AnimationVector1D>> {
    val seen = remember(sessionKey) { identities.toMutableSet() }
    val result = LinkedHashMap<String, Animatable<Float, AnimationVector1D>>(identities.size)
    for (identity in identities) {
        key(sessionKey, identity) {
            val progress = remember {
                Animatable(if (!suppressNew && identity !in seen) 0f else 1f)
            }
            LaunchedEffect(Unit) {
                if (progress.value < 1f) {
                    progress.animateTo(
                        1f,
                        tween(FjkTokens.Motion.messageEnterMs, easing = LinearOutSlowInEasing)
                    )
                }
            }
            result[identity] = progress
        }
    }
    SideEffect { seen.addAll(identities) }
    return result
}

fun Modifier.fjkMessageEntrance(progress: Animatable<Float, AnimationVector1D>?): Modifier =
    graphicsLayer {
        val fraction = progress?.value ?: 1f
        alpha = fraction
        translationY = FjkTokens.Motion.messageOffset.toPx() * (1f - fraction)
    }
