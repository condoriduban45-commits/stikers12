package com.stickerpro.provider

import android.content.ContentProvider
import android.content.ContentValues
import android.content.UriMatcher
import android.content.res.AssetFileDescriptor
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import com.stickerpro.model.StickerPack
import com.stickerpro.model.StickerProviderContract

/**
 * ContentProvider oficial compatible con WhatsApp Stickers y Sticker Sounds:
 *  - content://com.stickerpro.provider/metadata
 *  - content://com.stickerpro.provider/metadata/{identifier}
 *  - content://com.stickerpro.provider/stickers/{identifier}
 *  - content://com.stickerpro.provider/stickers_asset/{identifier}/{file_name}
 */
class StickerContentProvider : ContentProvider() {

    private lateinit var store: StickerPackStore

    override fun onCreate(): Boolean {
        store = StickerPackStore(requireNotNull(context))
        return true
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? {
        return when (matcher.match(uri)) {
            METADATA -> buildMetadataCursor(store.listPacks())
            METADATA_ITEM -> {
                val id = uri.lastPathSegment ?: return null
                val pack = store.getPack(id) ?: return null
                buildMetadataCursor(listOf(pack))
            }
            STICKERS -> {
                val id = uri.lastPathSegment ?: return null
                val pack = store.getPack(id) ?: return null
                val cursor = MatrixCursor(STICKER_COLUMNS)
                pack.stickers.forEach { s ->
                    cursor.addRow(arrayOf<Any?>(s.imageFileName, s.emojis.joinToString(","), s.soundFileName))
                }
                cursor
            }
            else -> throw IllegalArgumentException("URI desconocida: $uri")
        }
    }

    override fun openAssetFile(uri: Uri, mode: String): AssetFileDescriptor? {
        if (matcher.match(uri) != STICKERS_ASSET) {
            throw IllegalArgumentException("URI de asset inválida: $uri")
        }
        val segments = uri.pathSegments
        if (segments.size < 3) return null
        val identifier = segments[segments.size - 2]
        val fileName = segments[segments.size - 1]
        return store.openStickerAsset(identifier, fileName)
    }

    override fun getType(uri: Uri): String? = when (matcher.match(uri)) {
        METADATA -> "vnd.android.cursor.dir/vnd.${StickerProviderContract.AUTHORITY}.${StickerProviderContract.METADATA}"
        METADATA_ITEM -> "vnd.android.cursor.item/vnd.${StickerProviderContract.AUTHORITY}.${StickerProviderContract.METADATA}"
        STICKERS -> "vnd.android.cursor.dir/vnd.${StickerProviderContract.AUTHORITY}.${StickerProviderContract.STICKERS}"
        STICKERS_ASSET -> {
            val name = uri.lastPathSegment?.lowercase().orEmpty()
            when {
                name.endsWith(".opus") -> "audio/ogg"
                name.endsWith(".m4a") -> "audio/mp4"
                name.endsWith(".png") -> "image/png"
                else -> "image/webp"
            }
        }
        else -> null
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri =
        throw UnsupportedOperationException("Proveedor de solo lectura")

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int =
        throw UnsupportedOperationException("Proveedor de solo lectura")

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int =
        throw UnsupportedOperationException("Proveedor de solo lectura")

    private fun buildMetadataCursor(packs: List<StickerPack>): MatrixCursor {
        val cursor = MatrixCursor(METADATA_COLUMNS)
        packs.forEach { p ->
            cursor.addRow(
                arrayOf<Any?>(
                    p.identifier,
                    p.name,
                    p.publisher,
                    p.trayImageFile,
                    p.androidPlayStoreLink,
                    p.iosAppStoreLink,
                    p.publisherEmail,
                    p.publisherWebsite,
                    p.privacyPolicyWebsite,
                    p.licenseAgreementWebsite,
                    p.imageDataVersion,
                    if (p.avoidCache) 1 else 0,
                    if (p.animatedStickerPack) 1 else 0
                )
            )
        }
        return cursor
    }

    companion object {
        private const val METADATA = 1
        private const val METADATA_ITEM = 2
        private const val STICKERS = 3
        private const val STICKERS_ASSET = 4

        private val matcher = UriMatcher(UriMatcher.NO_MATCH).apply {
            addURI(StickerProviderContract.AUTHORITY, StickerProviderContract.METADATA, METADATA)
            addURI(StickerProviderContract.AUTHORITY, "${StickerProviderContract.METADATA}/*", METADATA_ITEM)
            addURI(StickerProviderContract.AUTHORITY, "${StickerProviderContract.STICKERS}/*", STICKERS)
            addURI(StickerProviderContract.AUTHORITY, "${StickerProviderContract.STICKERS_ASSET}/*/*", STICKERS_ASSET)
        }

        private val METADATA_COLUMNS = arrayOf(
            "sticker_pack_identifier",
            "sticker_pack_name",
            "sticker_pack_publisher",
            "sticker_pack_icon",
            "android_play_store_link",
            "ios_app_store_link",
            "publisher_email",
            "publisher_website",
            "privacy_policy_website",
            "license_agreement_website",
            "image_data_version",
            "avoid_cache",
            "animated_sticker_pack"
        )

        private val STICKER_COLUMNS = arrayOf(
            "sticker_file_name",
            "sticker_emoji",
            "sticker_sound_file_name"
        )
    }
}
