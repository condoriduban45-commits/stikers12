# Arquitectura — TikTok / WhatsApp Sticker Pro

Fecha de consolidación: **23 de diciembre de 2026**.

## Vista general

```
┌──────────────┐   HTTP /api (proxy Vite en dev)   ┌────────────────────────┐
│  Frontend    │ ──────────────────────────────────► │  Backend Express      │
│  React+Vite  │ ◄────────────────────────────────── │  + FFmpeg             │
│  :5173       │        trabajos asíncronos          │  :4000                │
└──────────────┘                                     └───────────┬────────────┘
                                                                  │ uploads/ → outputs/
                                                                  ▼
                                                            MP4 / WebP / GIF / PNG
┌──────────────┐
│  Android     │  ContentProvider com.stickerpro.provider
│  Kotlin      │  StickerManager (API 30+) + fallback pre-30
│  (APK        │  assets/sticker_packs.json → caché file://
│   pendiente) │
└──────────────┘
```

Tres componentes independientes, comunicados por HTTP (web) y por
`ContentProvider` (Android). No hay base de datos: los trabajos viven en
memoria en el backend (limitación asumida; ver
`PREPARACION_DESPLIEGUE.md`).

## Backend (`backend/`)

| Archivo | Responsabilidad |
|---|---|
| `server.js` | Express, CORS, Multer (100 MiB), rutas `/api/*`, manejo de errores (413, 400, 404, 409, 410) |
| `src/services/ffmpegService.js` | Resolución de FFmpeg (`FFMPEG_PATH` → `ffmpeg-static` → `ffmpeg` del PATH), `probe()` parseando `ffmpeg -i` (sin depender de ffprobe), `convertVideo()`, `imageToSticker()`, filtro `scale+pad` |
| `src/services/jobService.js` | Ciclo de vida de trabajos (`queued → processing → completed/failed`), validación de entrada, nombres de salida sanitizados |
| `src/utils/presets.js` | `ALLOWED_DURATIONS = [5, 10, 15, 20, 30]`, presets `whatsapp`, `whatsapp_video`, `tiktok`, `instagram`, `square`, formatos y sanitización |
| `test/api.test.js` | Batería de **35 pruebas** con fixtures reales generados por FFmpeg |

### Flujo de una conversión

1. `POST /api/convert` (o `/api/sticker` / `/api/trim`) con `multipart/form-data`
   (`file`, `duration`, `preset`, `format`). Responde **202** con `jobId`.
2. `validateConversion()` rechaza duración no permitida, preset desconocido,
   formato no permitido o tipo de archivo no soportado con **400**.
3. `processJob()` recorta con `-ss 0 -t <duración>` y **re-codifica** (nunca
   stream-copy) aplicando `scale=…:force_original_aspect_ratio=decrease` +
   `pad=…` (sin deformar), `-an` (sin audio) y `fps` del preset.
   - WebP animado: `libwebp`, `-loop 0`, sin `-vsync/-r` (conflicto verificado).
   - MP4: `libx264`, `yuv420p`, `+faststart`, `-b:v` del preset.
   - GIF: paleta `palettegen/paletteuse`.
   - Imagen: `scale+pad` sin filtro `fps` (con un solo fotograma lo descartaba).
4. `GET /api/jobs/:id` para sondear; `GET /api/jobs/:id/download` descarga el
   resultado; `DELETE /api/jobs/:id` elimina trabajo y archivo.

### Decisiones y limitaciones conocidas

- `probe()` parsea `ffmpeg -i` porque `ffmpeg-static` no incluye ffprobe.
- Los trabajos no persisten al reiniciar (Map en memoria) y las subidas no se
  limpian automáticamente: en producción hay que añadir persistencia y un
  borrado programado (ver `PREPARACION_DESPLIEGUE.md`).
- El WebP animado se genera, pero el FFmpeg estático de esta compilación no
  lo re-decodifica para medir duración (`Duration: N/A`); se verifica
  visualmente en WhatsApp. MP4 y GIF sí se miden al centésimo.

## Frontend (`frontend/`)

React 18 + Vite 5, sin librerías extra. `src/App.jsx` gestiona subida
(arrastre/clic), chips de duración 5/10/15/20/30, presets, formato,
sondeo de trabajos y descarga. En desarrollo, Vite hace proxy de `/api`
al backend (`vite.config.js`); en producción `VITE_API_URL` apunta al
backend público. `npm run build` produce `dist/` (JS ≈ 148 kB, gzip ≈ 48 kB).

## Android (`android/`)

Kotlin, `minSdk 24`, `compileSdk/targetSdk 35`.

- `provider/StickerContentProvider.kt` — `ContentProvider` de solo lectura
  (`exported=true`) con rutas `packs`, `packs/{id}`, `stickers`,
  `stickers/{pack}` y métodos `call()`: `loadStickerPack`, `getStickerPack`,
  `listStickerPacks`.
- `provider/StickerPackStore.kt` — lee `assets/sticker_packs.json`, valida
  y materializa las imágenes en `cacheDir/stickers/` como URIs `file://`.
- `model/StickerModels.kt` — `Sticker`, `StickerPack` (validación 3–250
  stickers, ids únicos ≤ 512 caracteres) y contrato del proveedor.
- `util/StickerInstaller.kt` — `StickerManager.installStickerPack` en
  API 30+; fallback con `Intent` en versiones anteriores.
- `ui/MainActivity.kt` — lista los packs e instala el seleccionado.

**El APK no se incluye**: el wrapper no trae `gradle-wrapper.jar`
(binario). Compilar en Antigravity / Android Studio con los pasos de
`android/README.md` y `PREPARACION_DESPLIEGUE.md`. Los assets de
`assets/stickers/` son placeholders 1×1: sustituir por stickers reales
512×512 antes de publicar.

## Scripts de Windows (`scripts/` + atajos raíz)

`.ps1` (PowerShell 5.1) con su `.cmd` equivalente, y atajos en la raíz
(`setup`, `start`, `build`, `stop`, `test`, `check`): instalar, iniciar,
compilar, detener (solo por puerto), probar, verificar, backup y limpiar.
