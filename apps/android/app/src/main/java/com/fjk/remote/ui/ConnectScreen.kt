package com.fjk.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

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
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("FJK Remote · 文本控制")
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            value = gatewayToken,
            onValueChange = { gatewayToken = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Gateway Token") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = pairingCode,
            onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) pairingCode = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("6 位配对码（10 分钟有效）") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword)
        )
        Spacer(Modifier.height(16.dp))
        Button(
            onClick = { onPair(gatewayToken.trim(), pairingCode) },
            enabled = !busy && gatewayToken.isNotBlank() && pairingCode.length == 6,
            modifier = Modifier.fillMaxWidth()
        ) { Text("配对并连接") }
        if (hasPairing) {
            TextButton(
                onClick = { onConnect(gatewayToken.trim()) },
                enabled = !busy && gatewayToken.isNotBlank(),
                modifier = Modifier.fillMaxWidth()
            ) { Text("使用已保存的设备配对连接") }
        }
        if (busy) CircularProgressIndicator()
        Spacer(Modifier.height(10.dp))
        Text(status)
        if (!error.isNullOrBlank()) Text("错误：$error")
    }
}
