# Informe de auditoría técnica — TikTok / WhatsApp Sticker Pro

Fecha: **23 de diciembre de 2026**  
Alcance: Auditoría completa del código fuente recibido en `TIKTOK_WHATSAPP_STICKER_PRO_FINAL.zip` antes de realizar modificaciones, seguida de las reparaciones verificadas.

## 1. Hallazgos reales de la auditoría inicial

La revisión directa del código fuente demostró que los informes previos incluidos en el ZIP no reflejaban varios fallos críticos y funcionalidades ausentes:

| Área | Hallazgo encontrado en el ZIP original | Severidad | Corrección aplicada |
|---|---|---|---|
| **Android SDK (`StickerInstaller.kt`)** | Importaba `android.content.pm.StickerManager` y llamaba a `installStickerPack(...)`. **Esta clase y método no existen en el SDK de Android** (API 30 ni 35). | Crítica | Eliminado `StickerManager`. Implementado el `Intent` oficial de WhatsApp `com.whatsapp.intent.action.ENABLE_STICKER_PACK` con validación previa de WhatsApp / WhatsApp Business. |
| **ContentProvider Android** | Usaba `call("loadStickerPack")` y materializaba URIs `file://` en `cacheDir` (provoca `FileUriExposedException` en API 24+ y no cumple el contrato de WhatsApp). Además, `AndroidManifest.xml` tenía `readPermission="android.permission.INTERNET"`, `REQUEST_INSTALL_PACKAGES` innecesario y carecía de `<queries>`. | Crítica | Reescrito `StickerContentProvider.kt` según el contrato oficial de WhatsApp (`metadata`, `metadata/*`, `stickers/*`, `stickers_asset/*/*`, `openAssetFile`, `getType`), `noCompress` para `.webp`/`.png` y `<queries>` para `com.whatsapp` y `com.whatsapp.w4b`. |
| **Assets Android** | `1.png`, `2.png`, `3.png`, `tray.png` medían 70 bytes (placeholders 1×1 px) y `4.webp` medía 16 bytes. | Alta | Sustituidos por assets reales generados con FFmpeg: `tray.png` de 96×96 px, 3 stickers estáticos WebP 512×512 (`com.stickerpro.pack.basico`) y 3 stickers animados WebP 512×512 &lt; 500 KiB (`com.stickerpro.pack.animado`). |
| **Recursos Android (`mipmap-anydpi`)** | `ic_launcher.xml` usaba `<adaptive-icon>` en `mipmap-anydpi/` con `minSdk = 24`, provocando fallo real de `aapt` al compilar. | Alta | Movido a `mipmap-anydpi-v26/` y añadido fallback `mipmap-mdpi/ic_launcher.png`. |
| **Gradle Wrapper** | Faltaban `gradle-wrapper.jar` y `gradle-wrapper.properties`; `gradlew.bat` era un stub de 4 líneas. | Alta | Generado Gradle Wrapper 8.7 real (`gradle-wrapper.jar`, `gradle-wrapper.properties`, `gradlew`, `gradlew.bat`). |
| **Procesamiento de enlaces TikTok** | No existía ningún endpoint ni UI para procesar enlaces de TikTok; solo había subida de archivos locales. | Alta | Implementado `backend/src/services/tiktokService.js` + `POST /api/tiktok` (protección anti-SSRF, soporte `yt-dlp` opcional + resolvedor Node puro) y pestaña **Enlace de TikTok** en React. |
| **Frontend React (`App.jsx`) y `preview.html`** | Sin `lucide-react`; usaba símbolos y emojis decorativos (`✦`, `●`, `⚠`, `✓`, `✅`, `⚠️`). | Media | Instalado `lucide-react` y reemplazados todos los símbolos/emojis decorativos por iconos SVG profesionales de Lucide. |
| **Preparación para producción** | `CORS_ORIGIN=*` sin lista blanca, sin rate limiting, sin limpieza de temporales `uploads/`/`outputs/`, sin validación UUID en `:id`, sin cabeceras HSTS/Referrer/Permissions. | Alta | Añadido rate limiting por IP, limpieza en `finally` + TTL periódico, validación UUID y `path.resolve`, CORS configurable por lista, `trust proxy` y cabeceras de seguridad. |
| **Scripts Windows (`.ps1`)** | Llamaban a `npm` directamente, lo que falla en Windows cuando `ExecutionPolicy` bloquea `npm.ps1`. | Media | Actualizados a `npm.cmd` en `instalar.ps1`, `compilar.ps1`, `probar.ps1`, `iniciar.ps1` y `verificar.ps1`. |

## 2. Conclusión de auditoría

Todas las deficiencias detectadas fueron corregidas sobre el código real, manteniendo intacto el motor FFmpeg de recortes exactos (5, 10, 15, 20 y 30 s) que ya funcionaba correctamente.
