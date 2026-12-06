package com.fjk.remote.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.fjk.remote.theme.FjkTokens
import com.fjk.remote.theme.LocalFjkExtraColors
import com.fjk.remote.ui.components.FjkBrandHeader
import com.fjk.remote.ui.components.FjkStatusPill
import com.fjk.remote.ui.components.FjkStatusTone

@Composable
fun ConnectScreen(
    initialToken: String,
    hasPairing: Boolean,
    busy: Boolean,
    status: String,
    error: String?,
    onPair: (gatewayToken: String, code: String) -> Unit,
    onConnect: (gatewayToken: String) -> Unit
) {
    var gatewayToken by remember(initialToken) { mutableStateOf(initialToken) }
    var pairingCode by remember { mutableStateOf("") }
    val extra = LocalFjkExtraColors.current
    val statusTone = when {
        status.contains("已连接") -> FjkStatusTone.Success
        status.contains("未连接") -> FjkStatusTone.Neutral
        else -> FjkStatusTone.Warning
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = FjkTokens.Spacing.xl, vertical = FjkTokens.Spacing.xxxl),
            verticalArrangement = Arrangement.Center
        ) {
            FjkBrandHeader(title = "FJK Remote · 文本控制")
            Spacer(Modifier.height(FjkTokens.Spacing.xxl))

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(FjkTokens.Radius.card),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surface
                )
            ) {
                Column(
                    modifier = Modifier.padding(FjkTokens.Spacing.xl),
                    verticalArrangement = Arrangement.spacedBy(FjkTokens.Spacing.md)
                ) {
                    OutlinedTextField(
                        value = gatewayToken,
                        onValueChange = { gatewayToken = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("Gateway Token") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        shape = RoundedCornerShape(FjkTokens.Radius.field)
                    )

                    OutlinedTextField(
                        value = pairingCode,
                        onValueChange = {
                            if (it.length <= 6 && it.all(Char::isDigit)) pairingCode = it
                        },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("6 位配对码（10 分钟有效）") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.NumberPassword
                        ),
                        shape = RoundedCornerShape(FjkTokens.Radius.field)
                    )

                    Button(
                        onClick = { onPair(gatewayToken.trim(), pairingCode) },
                        enabled = !busy && gatewayToken.isNotBlank() && pairingCode.length == 6,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(FjkTokens.Size.connectButtonHeight),
                        shape = RoundedCornerShape(FjkTokens.Radius.button)
                    ) {
                        Text("配对并连接")
                    }

                    if (hasPairing) {
                        TextButton(
                            onClick = { onConnect(gatewayToken.trim()) },
                            enabled = !busy && gatewayToken.isNotBlank(),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("使用已保存的设备配对连接")
                        }
                    }

                    if (busy) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CircularProgressIndicator(
                                color = MaterialTheme.colorScheme.primary,
                                strokeWidth = 2.dp
                            )
                        }
                    }

                    FjkStatusPill(label = status, tone = statusTone)

                    if (!error.isNullOrBlank()) {
                        Text(
                            text = "错误：$error",
                            color = extra.danger,
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }
        }
    }
}
