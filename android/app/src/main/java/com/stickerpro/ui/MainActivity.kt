package com.stickerpro.ui

import android.content.Intent
import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.stickerpro.provider.StickerPackStore
import com.stickerpro.util.StickerInstaller
import org.json.JSONObject

/**
 * Pantalla principal:
 * - Lista los packs locales y descargados desde Stikers12.
 * - Recibe deep links `stickerpro://import?jobId=...&token=...&api=...` o código JSON pegado.
 * - Envía el pack oficial a WhatsApp vía `ENABLE_STICKER_PACK`.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var store: StickerPackStore
    private lateinit var listView: ListView
    private lateinit var addButton: Button
    private var packs = listOf<com.stickerpro.model.StickerPack>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        listView = ListView(this).apply { id = android.R.id.list }
        val codeInput = EditText(this).apply {
            hint = "Opcional: pegue aquí el código JSON copiado desde la web"
        }
        val importBtn = Button(this).apply { text = "Importar desde código web" }
        addButton = Button(this).apply { text = "Agregar a WhatsApp" }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 24, 24, 24)
            addView(codeInput)
            addView(importBtn)
            addView(listView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
            addView(addButton)
        }
        setContentView(root)

        store = StickerPackStore(this)
        refreshList()

        listView.setOnItemClickListener { _, _, position, _ ->
            val p = packs[position]
            addButton.text = "Agregar a WhatsApp: ${p.name}"
            addButton.tag = p.identifier
        }
        addButton.setOnClickListener {
            val id = addButton.tag as? String ?: packs.firstOrNull()?.identifier ?: return@setOnClickListener
            StickerInstaller.install(this, store, id)
        }
        importBtn.setOnClickListener {
            val raw = codeInput.text.toString().trim()
            if (raw.isEmpty()) return@setOnClickListener
            runCatching {
                val obj = JSONObject(raw)
                importAndInstall(obj.getString("api"), obj.getString("jobId"), obj.getString("token"))
            }.onFailure {
                Toast.makeText(this, "Código inválido: ${it.message}", Toast.LENGTH_LONG).show()
            }
        }

        handleDeepLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLink(intent)
    }

    private fun refreshList() {
        packs = store.listPacks()
        val adapter = ArrayAdapter(
            this,
            android.R.layout.simple_list_item_1,
            packs.map { "${it.name} (${it.stickers.size} stickers${if (it.animatedStickerPack) ", animado" else ""})" }
        )
        listView.adapter = adapter
        packs.firstOrNull()?.let {
            addButton.tag = it.identifier
            addButton.text = "Agregar a WhatsApp: ${it.name}"
        }
    }

    private fun handleDeepLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "stickerpro" && data.host == "import") {
            val jobId = data.getQueryParameter("jobId") ?: return
            val token = data.getQueryParameter("token") ?: return
            val api = data.getQueryParameter("api") ?: return
            importAndInstall(api, jobId, token)
        }
    }

    private fun importAndInstall(api: String, jobId: String, token: String) {
        Toast.makeText(this, "Descargando sticker y audio desde Stikers12…", Toast.LENGTH_SHORT).show()
        Thread {
            runCatching {
                val pack = store.importFromBackend(api, jobId, token)
                runOnUiThread {
                    refreshList()
                    addButton.tag = pack.identifier
                    addButton.text = "Agregar a WhatsApp: ${pack.name}"
                    StickerInstaller.install(this, store, pack.identifier)
                }
            }.onFailure { err ->
                runOnUiThread {
                    Toast.makeText(this, "Error importando sticker: ${err.message}", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }
}
