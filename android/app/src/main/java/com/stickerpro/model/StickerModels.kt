package com.stickerpro.model

/**
 * Un sticker individual dentro de un pack compatible con WhatsApp.
 * [imageFileName] es el nombre de archivo dentro de `assets/stickers/<pack_id>/`.
 */
data class Sticker(
    val imageFileName: String,
    val emojis: List<String> = emptyList(),
    val soundFileName: String = ""
)

/** Metadatos de un sticker pack según el protocolo oficial de WhatsApp Stickers. */
data class StickerPack(
    val identifier: String,
    val name: String,
    val publisher: String,
    val trayImageFile: String,
    val imageDataVersion: String = "1",
    val avoidCache: Boolean = false,
    val animatedStickerPack: Boolean = false,
    val publisherEmail: String = "",
    val publisherWebsite: String = "",
    val privacyPolicyWebsite: String = "",
    val licenseAgreementWebsite: String = "",
    val androidPlayStoreLink: String = "",
    val iosAppStoreLink: String = "",
    val stickers: List<Sticker> = emptyList()
) {
    companion object {
        const val MIN_STICKERS = 3
        const val MAX_STICKERS = 30 // Límite oficial de WhatsApp por pack
        const val MAX_ID_LEN = 128

        fun validate(pack: StickerPack): List<String> {
            val errors = mutableListOf<String>()
            if (pack.identifier.isBlank() || pack.identifier.length > MAX_ID_LEN) {
                errors += "Identificador de pack inválido"
            }
            if (pack.name.isBlank()) errors += "El nombre del pack es obligatorio"
            if (pack.publisher.isBlank()) errors += "El publisher del pack es obligatorio"
            if (pack.trayImageFile.isBlank()) errors += "Falta tray_image_file"
            if (pack.stickers.size < MIN_STICKERS) {
                errors += "WhatsApp exige al menos $MIN_STICKERS stickers por pack"
            }
            if (pack.stickers.size > MAX_STICKERS) {
                errors += "WhatsApp permite máximo $MAX_STICKERS stickers por pack"
            }
            if (pack.stickers.map { it.imageFileName }.toSet().size != pack.stickers.size) {
                errors += "Hay nombres de archivo de sticker duplicados"
            }
            if (pack.stickers.any { it.imageFileName.isBlank() }) {
                errors += "Hay stickers sin nombre de archivo"
            }
            return errors
        }
    }
}

/** Contrato oficial del ContentProvider de WhatsApp Stickers. */
object StickerProviderContract {
    const val AUTHORITY = "com.stickerpro.provider"
    const val METADATA = "metadata"
    const val STICKERS = "stickers"
    const val STICKERS_ASSET = "stickers_asset"

    const val EXTRA_STICKER_PACK_ID = "sticker_pack_id"
    const val EXTRA_STICKER_PACK_AUTHORITY = "sticker_pack_authority"
    const val EXTRA_STICKER_PACK_NAME = "sticker_pack_name"

    const val ACTION_ENABLE_STICKER_PACK = "com.whatsapp.intent.action.ENABLE_STICKER_PACK"
    const val WHATSAPP_PACKAGE = "com.whatsapp"
    const val WHATSAPP_BUSINESS_PACKAGE = "com.whatsapp.w4b"
}
