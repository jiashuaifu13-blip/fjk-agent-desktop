package com.fjk.remote.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class PairingClient {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()

    data class Pairing(val deviceToken: String, val deviceId: String)

    suspend fun pair(code: String): Pairing = withContext(Dispatchers.IO) {
        require(Regex("^[0-9]{6}$").matches(code)) { "配对码必须为 6 位数字" }
        val body = JSONObject().put("code", code).put("label", "android")
            .toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val request = Request.Builder()
            .url("https://fjksp.cn/remote/pair")
            .post(body)
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IOException("配对失败 (HTTP ${response.code})")
            val json = JSONObject(text)
            val token = json.optString("token")
            if (token.isBlank()) throw IOException("配对响应缺少设备 token")
            Pairing(token, json.optString("deviceId"))
        }
    }
}
