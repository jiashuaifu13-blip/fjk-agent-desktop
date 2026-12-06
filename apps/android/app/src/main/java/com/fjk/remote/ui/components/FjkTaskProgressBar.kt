package com.fjk.remote.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors

/**
 * 一条任务进度：由 fjk-task 的 progressLine 解析而来。
 * 形如：
 *   ⏳ 运行中 2m10s · 3 轮 · ≈$0.006 · fjk/task/task_xxx · 正在跑 Bash
 *   ✅ 完成 26s · 3 轮 · ≈$0.006 · fjk/task/task_xxx · 结论: …
 *   ❌ 失败(timeout) 5m · ≈$0.010 · …
 */
data class FjkTaskProgress(
    val tone: FjkStatusTone,
    val title: String,
    val detail: String
)

private val TASK_LINE_PREFIXES = listOf("⏳", "✅", "❌")

/**
 * 从消息文本里找「最后一条」进度行。只认行首 emoji，避免把正文里的引用当成进度。
 */
fun findFjkTaskProgress(texts: List<String>): FjkTaskProgress? {
    for (text in texts.asReversed()) {
        val lines = text.lines()
        for (line in lines.asReversed()) {
            val trimmed = line.trim()
            val prefix = TASK_LINE_PREFIXES.firstOrNull { trimmed.startsWith(it) } ?: continue
            val detail = trimmed.removePrefix(prefix).trim()
            if (detail.isEmpty()) continue
            return when (prefix) {
                "⏳" -> FjkTaskProgress(FjkStatusTone.Warning, "任务进行中", detail)
                "✅" -> FjkTaskProgress(FjkStatusTone.Success, "任务完成", detail)
                else -> FjkTaskProgress(FjkStatusTone.Danger, "任务失败", detail)
            }
        }
    }
    return null
}

@Composable
fun FjkTaskProgressBar(
    progress: FjkTaskProgress,
    modifier: Modifier = Modifier
) {
    val extra = LocalFjkExtraColors.current
    val (container, content) = when (progress.tone) {
        FjkStatusTone.Success -> extra.successContainer to extra.onSuccessContainer
        FjkStatusTone.Warning -> extra.warningContainer to extra.onWarningContainer
        FjkStatusTone.Danger -> extra.dangerContainer to extra.onDangerContainer
        FjkStatusTone.Neutral -> MaterialTheme.colorScheme.surfaceVariant to
            MaterialTheme.colorScheme.onSurfaceVariant
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        color = container,
        contentColor = content,
        shape = RoundedCornerShape(FjkTokens.Radius.panel)
    ) {
        Column(
            modifier = Modifier.padding(
                horizontal = FjkTokens.Spacing.sm,
                vertical = FjkTokens.Spacing.xs
            ),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(text = progress.title, style = MaterialTheme.typography.labelMedium)
            Text(
                text = progress.detail,
                style = MaterialTheme.typography.bodySmall,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
