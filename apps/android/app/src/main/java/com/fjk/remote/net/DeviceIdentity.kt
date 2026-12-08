package com.fjk.remote.net

import android.content.Context
import android.util.Base64
import net.i2p.crypto.eddsa.EdDSAPrivateKey
import net.i2p.crypto.eddsa.EdDSAPublicKey
import net.i2p.crypto.eddsa.spec.EdDSANamedCurveTable
import net.i2p.crypto.eddsa.spec.EdDSAPrivateKeySpec
import net.i2p.crypto.eddsa.spec.EdDSAPublicKeySpec
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature

/**
 * 网关设备身份：Ed25519 密钥对 + deviceId（纯 Java 实现，不依赖系统 JCA）。
 *
 * 为什么不用系统 JCA：本机（HUAWEI MAA-AN10 / Android 16）实测
 *   - 平台没有任何 provider 提供 Ed25519 签名（AndroidKeyStore / BC / AndroidOpenSSL 全 NoSuchAlgorithm）；
 *   - 默认 KeyPairGenerator("Ed25519") 会静默返回 EC 密钥（SPKI 91 字节）。
 * 因此改用 net.i2p.crypto:eddsa（Apache-2.0，纯 Java）。
 *
 * 契约（OpenClaw 2026.11.6 实测）：
 *   deviceId  = sha256(原始 32 字节公钥 A).hex
 *   publicKey = base64url(A)
 *   signature = base64url(Ed25519.sign(payload))
 *   payload   = "v3|deviceId|clientId|clientMode|role|scopes(逗号)|signedAtMs|token|nonce|platform|deviceFamily"
 */
object DeviceIdentity {
    private const val PREFS = "device_identity_v3"
    private const val KEY_SEED = "seed_b64"
    private const val KEY_A = "public_a_b64"

    @Volatile private var privateKey: EdDSAPrivateKey? = null
    @Volatile private var publicA: ByteArray? = null
    @Volatile private var deviceId: String? = null
    @Volatile private var appContext: Context? = null

    val id: String? get() = deviceId

    fun ensure(context: Context) {
        if (deviceId != null) return
        synchronized(this) {
            if (deviceId != null) return
            val app = context.applicationContext
            appContext = app
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val curve = EdDSANamedCurveTable.getByName("Ed25519")
            val seedB64 = prefs.getString(KEY_SEED, null)
            val aB64 = prefs.getString(KEY_A, null)

            var a: ByteArray
            var priv: EdDSAPrivateKey
            if (seedB64 != null && aB64 != null) {
                val seed = Base64.decode(seedB64, Base64.NO_WRAP)
                priv = EdDSAPrivateKey(EdDSAPrivateKeySpec(seed, curve))
                a = Base64.decode(aB64, Base64.NO_WRAP)
            } else {
                val seed = ByteArray(32).also { SecureRandom().nextBytes(it) }
                priv = EdDSAPrivateKey(EdDSAPrivateKeySpec(seed, curve))
                a = priv.a.toByteArray()
                prefs.edit()
                    .putString(KEY_SEED, Base64.encodeToString(seed, Base64.NO_WRAP))
                    .putString(KEY_A, Base64.encodeToString(a, Base64.NO_WRAP))
                    .apply()
            }
            privateKey = priv
            publicA = a
            deviceId = sha256Hex(a)
            writeFile(app, "device-id.txt", deviceId!! + "\n" + "i2p-eddsa")
        }
    }

    fun deviceBlock(
        nonce: String,
        token: String,
        clientId: String,
        clientMode: String,
        role: String,
        scopes: List<String>,
        platform: String,
        deviceFamily: String
    ): JSONObject? {
        val priv = privateKey ?: return null
        val a = publicA ?: return null
        val id = deviceId ?: return null
        val signedAt = System.currentTimeMillis()
        val payload = listOf(
            "v3", id, clientId, clientMode, role,
            scopes.joinToString(","), signedAt.toString(), token, nonce,
            platform.trim().lowercase(), deviceFamily.trim().lowercase()
        ).joinToString("|")
        return try {
            // 直接使用 i2p 的 EdDSAEngine，避免依赖系统 provider 注册。
            val engine = net.i2p.crypto.eddsa.EdDSAEngine()
            engine.initSign(priv)
            engine.update(payload.toByteArray(Charsets.UTF_8))
            val sig = engine.sign()
            writeFile(appContext, "device-sign-ok.txt", "i2p-eddsa " + sig.size)
            JSONObject()
                .put("id", id)
                .put("publicKey", b64url(a))
                .put("signature", b64url(sig))
                .put("signedAt", signedAt)
                .put("nonce", nonce)
        } catch (e: Exception) {
            writeFile(appContext, "device-sign-fail.txt", e.stackTraceToString())
            null
        }
    }

    /** 调试落盘（仅本地诊断用）。 */
    fun debug(name: String, text: String) { writeFile(appContext, name, text) }

    private fun writeFile(app: Context?, name: String, text: String) {
        if (app == null) return
        runCatching { File(app.filesDir, name).writeText(text) }
    }

    private fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun b64url(bytes: ByteArray): String =
        Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
}
