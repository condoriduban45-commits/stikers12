package com.stickerpro

import com.stickerpro.model.Sticker
import com.stickerpro.model.StickerPack
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pruebas unitarias puras (JVM): validación de packs según reglas de WhatsApp. */
class StickerPackValidationTest {

    private fun pack(count: Int) = StickerPack(
        identifier = "com.stickerpro.test",
        name = "Test",
        publisher = "Sticker Pro",
        trayImageFile = "tray.png",
        stickers = (1..count).map { Sticker(imageFileName = "$it.webp", emojis = listOf("🔥")) }
    )

    @Test fun `pack de 3 stickers es valido`() {
        assertTrue(StickerPack.validate(pack(3)).isEmpty())
    }

    @Test fun `pack de 2 stickers es invalido`() {
        assertEquals(1, StickerPack.validate(pack(2)).size)
    }

    @Test fun `pack de 31 stickers supera el limite de WhatsApp`() {
        assertTrue(StickerPack.validate(pack(31)).isNotEmpty())
    }
}
