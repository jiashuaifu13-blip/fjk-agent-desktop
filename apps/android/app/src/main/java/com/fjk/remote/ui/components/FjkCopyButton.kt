package com.fjk.remote.ui.components

import android.widget.Toast
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp

@Composable
fun FjkCopyButton(text: String, label: String = "复制", modifier: Modifier = Modifier) {
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    FjkPressButton(
        onClick = {
            clipboard.setText(AnnotatedString(text))
            Toast.makeText(context, "${label.removePrefix("复制")}已复制".ifBlank { "已复制" }, Toast.LENGTH_SHORT).show()
        },
        modifier = modifier.height(36.dp),
        enabled = text.isNotEmpty()
    ) {
        Text(label)
    }
}
