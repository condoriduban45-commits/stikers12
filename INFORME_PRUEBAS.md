# Informe de pruebas reales — TikTok / WhatsApp Sticker Pro

Fecha: **23 de diciembre de 2026**  
Entorno real de ejecución: Windows 11 · Node.js `v26.14.0` · npm `11.21.3` · `ffmpeg-static@5.3.0` · Temurin JDK `17.0.21.1` · Gradle `8.7` · Android SDK `35` (`build-tools 34.0.0 / 35.0.0`).

## 1. Backend Express + FFmpeg + TikTok (`npm test`)

Comando ejecutado: `cmd /c "npm run check && npm test"` en `backend/`:

- **Sintaxis (`node --check`)**: OK (`server.js`, `ffmpegService.js`, `jobService.js`, `presets.js`).
- **Suite de integración (`test/api.test.js`)**: **40/40 superadas, 0 fallidas**.
  - `01–05`: Health, presets, durations `[5, 10, 15, 20, 30]`, formats `['webp', 'mp4', 'gif', 'png']`, lista de trabajos.
  - `06–14`: Validación de entradas (`400`/`404`), `probe` de video de 35 s, cabecera CORS (`Access-Control-Allow-Origin: *`) y `X-Content-Type-Options: nosniff`.
  - `15–19`: Conversiones exactas de **5 s, 10 s, 15 s, 20 s y 30 s** verificadas por duración medida (`±0,2 s`).
  - `20–23`: Preset `whatsapp` (WebP animado 512×512), preset `tiktok` (MP4 720×1280 de 10 s), imagen a PNG 512×512 y WebP 512×512.
  - `24–30`: Manejo de archivo corrupto (`failed`), descarga `200`, `DELETE /api/jobs/:id`, GIF 10 s, verificación sin pista de audio (`-an`).
  - `31–35`: `sanitizeFilename`, `isAllowedDuration`, `scalePadFilter`, `GET /`, `POST /api/convert` (`202`).
  - `36–40`: `POST /api/tiktok` rechaza URLs no-TikTok (anti-SSRF → `400`) y duraciones inválidas (`7 s` → `400`), `validateTikTokUrl`, `extractVideoUrlFromHtml` y cabeceras de seguridad (`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`).

## 2. Frontend React + Vite + Lucide (`npm run build`)

Comando ejecutado: `cmd /c "npm run check && npm run build"` en `frontend/`:

- `node --check vite.config.js`: OK.
- `vite build` (`vite v5.4.21`): `2257 modules transformed`, **0 errores**:
  - `dist/index.html`: `0.58 kB`
  - `dist/assets/index-Df8whu3-.css`: `4.77 kB` (gzip `1.47 kB`)
  - `dist/assets/index-DxRnstmM.js`: `159.43 kB` (gzip `52.17 kB`)

## 3. Android Kotlin + Gradle + APK (`gradlew.bat`)

Comando ejecutado en `android/`:
```powershell
.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon
```

- **Gradle Wrapper**: `gradle-wrapper.jar` (43 453 B) y `gradle-wrapper.properties` (250 B) generados con Gradle 8.7.
- **Pruebas unitarias Kotlin (`:app:testDebugUnitTest`)**: superadas (validación de reglas WhatsApp: mínimo 3, máximo 30 stickers por pack, sin duplicados).
- **Compilación APK (`:app:assembleDebug`)**: **BUILD SUCCESSFUL in 4m 57s** (42 tareas).
- **Artefacto generado**: `android/app/build/outputs/apk/debug/app-debug.apk`.
- **Assets validados**: `com.stickerpro.pack.basico` (`tray.png` 96×96, `1.webp`/`2.webp`/`3.webp` 512×512) y `com.stickerpro.pack.animado` (`tray.png` 96×96, `1.webp` 408 KB, `2.webp` 192 KB, `3.webp` 68 KB — todos < 500 KiB).

## 4. No ejecutado en este entorno (requiere dispositivo / red externa)

- Instalación del APK en un teléfono Android físico con WhatsApp instalado (no hay emulador/teléfono conectado por ADB).
- Descarga en vivo de una URL real de TikTok contra los servidores externos de TikTok (las pruebas automatizadas validaron el parser HTML, anti-SSRF y validación de entrada sin depender de red externa).
