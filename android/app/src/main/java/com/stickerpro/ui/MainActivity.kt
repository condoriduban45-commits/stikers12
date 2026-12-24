package com.stickerpro.ui

import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.stickerpro.provider.StickerPackStore
import com.stickerpro.util.StickerInstaller

/** Pantalla principal: lista los packs e invoca la importación oficial a WhatsApp. */
class MainActivity : AppCompatActivity() {

    private lateinit var store: StickerPackStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val listView = ListView(this).apply { id = android.R.id.list }
        val button = Button(this).apply { text = "Agregar a WhatsApp" }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(listView)
            addView(button)
        }
        setContentView(root)

        store = StickerPackStore(this)
        val packs = store.listPacks()
        if (packs.isEmpty()) {
            Toast.makeText(this, "No hay packs en assets/sticker_packs.json", Toast.LENGTH_LONG).show()
            return
        }
        val adapter = ArrayAdapter(
            this,
            android.R.layout.simple_list_item_1,
            packs.map { "${it.name} (${it.stickers.size} stickers${if (it.animatedStickerPack) ", animado" else ""})" }
        )
        listView.adapter = adapter
        button.tag = packs.first().identifier
        button.text = "Agregar a WhatsApp: ${packs.first().name}"

        listView.setOnItemClickListener { _, _, position, _ ->
            button.text = "Agregar a WhatsApp: ${packs[position].name}"
            button.tag = packs[position].identifier
        }
        button.setOnClickListener {
            val id = button.tag as? String ?: packs.first().identifier
            StickerInstaller.install(this, store, id)
        }
    }
}
