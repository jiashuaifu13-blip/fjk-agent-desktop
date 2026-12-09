package com.fjk.remote.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** AndroidKeyStore AES-GCM key; only encrypted ciphertext is stored in private SharedPreferences. */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("secure_tokens_v1", Context.MODE_PRIVATE)
    private val alias = "fjk_remote_tokens_v1"
    private val key: SecretKey
        get() {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getKey(alias, null) as? SecretKey)?.let { return it }
            val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            generator.init(
                KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
            return generator.generateKey()
        }

    private fun save(name: String, value: String) {
        if (value.isBlank()) {
            prefs.edit().remove(name).apply()
            return
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val payload = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val edit = prefs.edit().putString(name, Base64.encodeToString(payload, Base64.NO_WRAP))
        if (name == "taskRequests") check(edit.commit()) { "任务请求保存失败" } else edit.apply()
    }

    private fun load(name: String): String? {
        val encoded = prefs.getString(name, null) ?: return null
        return try {
            val bytes = Base64.decode(encoded, Base64.NO_WRAP)
            if (bytes.size < 13) return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
        } catch (_: Exception) {
            // Key invalidated or ciphertext corrupt: fail closed, never expose ciphertext as a token.
            null
        }
    }

    var deviceToken: String?
        get() = load("device")
        set(value) = save("device", value.orEmpty())

    var gatewayToken: String?
        get() = load("gateway")
        set(value) = save("gateway", value.orEmpty())

    var taskRequests: String?
        get() = load("taskRequests")
        set(value) = save("taskRequests", value.orEmpty())
}
