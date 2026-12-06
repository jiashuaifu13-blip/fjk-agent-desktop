package com.fjk.remote.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import com.fjk.remote.theme.FjkTokens

/** Only the current destination is composed; there is no outgoing clickable page. */
@Composable
fun FjkPageEntrance(page: String, content: @Composable () -> Unit) {
    key(page) {
        val opacity = remember { Animatable(0f) }
        LaunchedEffect(Unit) {
            opacity.animateTo(1f, tween(FjkTokens.Motion.pageEnterMs, easing = LinearOutSlowInEasing))
        }
        Box(Modifier.fillMaxSize().graphicsLayer { alpha = opacity.value }) {
            content()
        }
    }
}
