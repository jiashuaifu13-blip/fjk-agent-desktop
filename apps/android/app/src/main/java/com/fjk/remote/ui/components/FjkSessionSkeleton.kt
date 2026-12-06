package com.fjk.remote.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import com.fjk.remote.theme.FjkTokens

/** Noninteractive, static placeholder; no shimmer or indeterminate loop. */
@Composable
fun FjkSessionSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(vertical = FjkTokens.Spacing.md),
        verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
    ) {
        repeat(FjkTokens.Skeleton.rows) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(FjkTokens.Radius.card),
                color = MaterialTheme.colorScheme.surface
            ) {
                Column(
                    modifier = Modifier.padding(FjkTokens.Spacing.lg),
                    verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.sm)
                ) {
                    Box(Modifier.fillMaxWidth(FjkTokens.Skeleton.titleWidth)
                        .height(FjkTokens.Spacing.md)
                        .clip(RoundedCornerShape(FjkTokens.Radius.pill))
                        .background(MaterialTheme.colorScheme.surfaceVariant))
                    Box(Modifier.fillMaxWidth(FjkTokens.Skeleton.subtitleWidth)
                        .height(FjkTokens.Spacing.sm)
                        .clip(RoundedCornerShape(FjkTokens.Radius.pill))
                        .background(MaterialTheme.colorScheme.surfaceVariant))
                }
            }
        }
    }
}
