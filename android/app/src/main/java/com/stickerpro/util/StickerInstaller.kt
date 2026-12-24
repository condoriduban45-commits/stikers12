package com.stickerpro.util

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.widget.Toast
import com.stickerpro.model.StickerPack
import com.stickerpro.model.StickerProviderContract
import com.stickerpro.provider.StickerPackStore

/**
 * Envía el Intent oficial `com.whatsapp.intent.action.ENABLE_STICKER_PACK`
 * a WhatsApp o WhatsApp Business para importar el pack desde nuestro ContentProvider.
 */
object StickerInstaller {

    fun install(activity: Activity, store: StickerPackStore, packId: String) {
        val pack = store.getPack(packId)
        if (pack == null) {
            Toast.makeText(activity, "Pack no encontrado: $packId", Toast.LENGTH_SHORT).show()
            return
        }
        val errors = StickerPack.validate(pack)
        if (errors.isNotEmpty()) {
            Toast.makeText(activity, errors.first(), Toast.LENGTH_LONG).show()
            return
        }

        val targetPkg = resolveWhatsAppPackage(activity)
        if (targetPkg == null) {
            Toast.makeText(
                activity,
                "WhatsApp no está instalado en este dispositivo.",
                Toast.LENGTH_LONG
            ).show()
            return
        }

        val intent = Intent(StickerProviderContract.ACTION_ENABLE_STICKER_PACK).apply {
            setPackage(targetPkg)
            putExtra(StickerProviderContract.EXTRA_STICKER_PACK_ID, pack.identifier)
            putExtra(StickerProviderContract.EXTRA_STICKER_PACK_AUTHORITY, StickerProviderContract.AUTHORITY)
            putExtra(StickerProviderContract.EXTRA_STICKER_PACK_NAME, pack.name)
        }

        try {
            activity.startActivityForResult(intent, REQUEST_ADD_STICKER_PACK)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(
                activity,
                "No se pudo abrir WhatsApp para importar el pack.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun resolveWhatsAppPackage(activity: Activity): String? {
        val pm = activity.packageManager
        for (pkg in listOf(
            StickerProviderContract.WHATSAPP_PACKAGE,
            StickerProviderContract.WHATSAPP_BUSINESS_PACKAGE
        )) {
            if (isPackageInstalled(pm, pkg)) return pkg
        }
        return null
    }

    private fun isPackageInstalled(pm: PackageManager, pkg: String): Boolean =
        try {
            pm.getPackageInfo(pkg, 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }

    const val REQUEST_ADD_STICKER_PACK = 200
}
