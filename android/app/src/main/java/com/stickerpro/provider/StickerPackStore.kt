package com.stickerpro.provider

import android.content.Context
import android.content.pm.PackageManager
import android.content.res.AssetFileDescriptor
import android.graphics.Bitmap
import android.os.ParcelFileDescriptor
import com.stickerpro.model.Sticker
import com.stickerpro.model.StickerPack
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Lee `assets/sticker_packs.json` y packs dinámicos descargados desde el backend
 * en `filesDir/dynamic_packs/`, exponiendo sus AssetFileDescriptor para WhatsApp.
 */
class StickerPackStore(private val context: Context) {

    private var cachedPacks: List<StickerPack>? = null

    private fun dynamicDir(): File = File(context.filesDir, "dynamic_packs").apply { mkdirs() }

    fun invalidateCache() {
        cachedPacks = null
    }

    fun listPacks(): List<StickerPack> {
        cachedPacks?.let { return it }
        val list = mutableListOf<StickerPack>()

        // 1. Packs dinámicos importados desde el backend Stikers12
        dynamicDir().listFiles()?.filter { it.isDirectory }?.forEach { dir ->
            val packJson = File(dir, "pack.json")
            if (packJson.exists()) {
                runCatching {
                    list += parsePack(JSONObject(packJson.readText()))
                }
            }
        }

        // 2. Packs empaquetados en assets
        val json = context.assets.open("sticker_packs.json").bufferedReader().use { it.readText() }
        val root = JSONObject(json)
        val arr = root.optJSONArray("sticker_packs") ?: JSONArray()
        for (i in 0 until arr.length()) {
            list += parsePack(arr.getJSONObject(i))
        }
        cachedPacks = list
        return list
    }

    fun getPack(identifier: String): StickerPack? =
        listPacks().firstOrNull { it.identifier == identifier }

    fun openStickerAsset(identifier: String, fileName: String): AssetFileDescriptor {
        if (identifier.contains("..") || fileName.contains("..") || fileName.contains('/')) {
            throw SecurityException("Ruta de sticker inválida")
        }
        val dynamicFile = File(File(dynamicDir(), identifier), fileName)
        if (dynamicFile.exists() && dynamicFile.isFile) {
            val pfd = ParcelFileDescriptor.open(dynamicFile, ParcelFileDescriptor.MODE_READ_ONLY)
            return AssetFileDescriptor(pfd, 0, AssetFileDescriptor.UNKNOWN_LENGTH)
        }
        return context.assets.openFd("stickers/$identifier/$fileName")
    }

    /**
     * Descarga un sticker + audio Opus desde el backend usando jobId + accessToken
     * y arma un pack válido de 3 stickers para cumplir las reglas de WhatsApp.
     */
    fun importFromBackend(apiBase: String, jobId: String, token: String): StickerPack {
        val base = apiBase.trimEnd('/')
        val packMetaUrl = "$base/api/jobs/$jobId/pack?token=${java.net.URLEncoder.encode(token, "UTF-8")}"
        val metaJson = JSONObject(httpGetText(packMetaUrl))
        val id = metaJson.getString("identifier")
        val name = metaJson.getString("name")
        val publisher = metaJson.optString("publisher", "Stikers12")
        val animated = metaJson.optBoolean("animated_sticker_pack", true)
        val stickerObj = metaJson.getJSONObject("sticker")

        val packFolder = File(dynamicDir(), id).apply { mkdirs() }
        val webpUrl = stickerObj.getString("downloadUrl")
        downloadToFile(webpUrl, File(packFolder, "1.webp"))

        val soundFile = stickerObj.optString("sound_file", "")
        val audioUrl = stickerObj.optString("audioDownloadUrl", "")
        if (soundFile.isNotBlank() && audioUrl.isNotBlank() && audioUrl != "null") {
            downloadToFile(audioUrl, File(packFolder, soundFile))
        }

        // Copiamos tray.png y 2 stickers complementarios del pack base para cumplir el mínimo oficial de 3
        val fallbackAssetDir = if (animated) "stickers/com.stickerpro.pack.animado" else "stickers/com.stickerpro.pack.basico"
        copyAssetToFile("$fallbackAssetDir/tray.png", File(packFolder, "tray.png"))
        copyAssetToFile("$fallbackAssetDir/2.webp", File(packFolder, "2.webp"))
        copyAssetToFile("$fallbackAssetDir/3.webp", File(packFolder, "3.webp"))

        val packJsonObj = JSONObject().apply {
            put("identifier", id)
            put("name", name)
            put("publisher", publisher)
            put("tray_image_file", "tray.png")
            put("image_data_version", "1")
            put("avoid_cache", false)
            put("animated_sticker_pack", animated)
            put("stickers", JSONArray().apply {
                put(JSONObject().apply {
                    put("image_file", "1.webp")
                    put("emojis", JSONArray(listOf("✨", "🎵")))
                    if (soundFile.isNotBlank()) put("sound_file", soundFile)
                })
                put(JSONObject().apply {
                    put("image_file", "2.webp")
                    put("emojis", JSONArray(listOf("🔥")))
                })
                put(JSONObject().apply {
                    put("image_file", "3.webp")
                    put("emojis", JSONArray(listOf("🎉")))
                })
            })
        }
        File(packFolder, "pack.json").writeText(packJsonObj.toString())
        invalidateCache()
        return parsePack(packJsonObj)
    }

    private fun httpGetText(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 20000
            instanceFollowRedirects = true
        }
        return conn.inputStream.bufferedReader().use { it.readText() }
    }

    private fun downloadToFile(urlStr: String, dest: File) {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 30000
            instanceFollowRedirects = true
        }
        conn.inputStream.use { input ->
            dest.outputStream().use { output -> input.copyTo(output) }
        }
    }

    private fun copyAssetToFile(assetPath: String, dest: File) {
        context.assets.open(assetPath).use { input ->
            dest.outputStream().use { output -> input.copyTo(output) }
        }
    }

    private fun parsePack(obj: JSONObject): StickerPack {
        val stickers = mutableListOf<Sticker>()
        val arr = obj.optJSONArray("stickers") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val s = arr.getJSONObject(i)
            val emojisArr = s.optJSONArray("emojis") ?: JSONArray()
            val emojis = (0 until emojisArr.length()).map { emojisArr.getString(it) }
            stickers += Sticker(
                imageFileName = s.getString("image_file"),
                emojis = emojis,
                soundFileName = s.optString("sound_file", "")
            )
        }
        return StickerPack(
            identifier = obj.getString("identifier"),
            name = obj.getString("name"),
            publisher = obj.getString("publisher"),
            trayImageFile = obj.getString("tray_image_file"),
            imageDataVersion = obj.optString("image_data_version", "1"),
            avoidCache = obj.optBoolean("avoid_cache", false),
            animatedStickerPack = obj.optBoolean("animated_sticker_pack", false),
            publisherEmail = obj.optString("publisher_email", ""),
            publisherWebsite = obj.optString("publisher_website", ""),
            privacyPolicyWebsite = obj.optString("privacy_policy_website", ""),
            licenseAgreementWebsite = obj.optString("license_agreement_website", ""),
            androidPlayStoreLink = obj.optString("android_play_store_link", ""),
            iosAppStoreLink = obj.optString("ios_app_store_link", ""),
            stickers = stickers
        )
    }

    companion object {
        fun isValidStickerSize(bitmap: Bitmap): Boolean = bitmap.width == 512 && bitmap.height == 512
        fun isValidTraySize(bitmap: Bitmap): Boolean = bitmap.width == 96 && bitmap.height == 96

        fun hasStickerProviderDeclaration(context: Context): Boolean {
            return try {
                val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PROVIDERS)
                info.providers?.any { it.authority == "com.stickerpro.provider" } == true
            } catch (_: PackageManager.NameNotFoundException) {
                false
            }
        }
    }
}
