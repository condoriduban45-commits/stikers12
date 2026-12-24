package com.stickerpro.provider

import android.content.Context
import android.content.pm.PackageManager
import android.content.res.AssetFileDescriptor
import android.graphics.Bitmap
import com.stickerpro.model.Sticker
import com.stickerpro.model.StickerPack
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lee `assets/sticker_packs.json` y expone los packs y sus AssetFileDescriptor
 * según el protocolo oficial de WhatsApp Stickers.
 */
class StickerPackStore(private val context: Context) {

    private var cachedPacks: List<StickerPack>? = null

    fun listPacks(): List<StickerPack> {
        cachedPacks?.let { return it }
        val json = context.assets.open("sticker_packs.json").bufferedReader().use { it.readText() }
        val root = JSONObject(json)
        val arr = root.optJSONArray("sticker_packs") ?: JSONArray()
        val list = mutableListOf<StickerPack>()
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
        return context.assets.openFd("stickers/$identifier/$fileName")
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
                emojis = emojis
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
