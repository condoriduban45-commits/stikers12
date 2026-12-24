# Informe final — TikTok / WhatsApp Sticker Pro (Versión Web)

Fecha: **23 de diciembre de 2026** · Backup previo: `backups/sticker-pro_2026-12-23_1956.zip`.

## 1. Cambios implementados

### Conservación de audio (FFmpeg)
- [ffmpegService.js](backend/src/services/ffmpegService.js): `probe()` ahora detecta pista de audio (`hasAudio`). En `convertVideo()`, los MP4 conservan el audio original recodificado en **AAC** (`-c:a aac -b:a 128k -ac 2 -af aresample=async=1:first_pts=0 -shortest`) cuando el video de entrada tiene sonido, y usan `-an` automáticamente cuando no tiene audio. WebP y GIF mantienen `-an` porque esos formatos no admiten pista de sonido.

### Recorte real (1 a 30 s e inicio)
- [presets.js](backend/src/utils/presets.js): rango ampliado a `MIN_DURATION = 1` y `MAX_DURATION = 30`, manteniendo `[5, 10, 15, 20, 30]` como atajos rápidos; validación `isValidStartTime()`.
- [jobService.js](backend/src/services/jobService.js): validación de `startTime >= 0`, `duration` entre `1` y `30` s, y comprobación contra `meta.duration` para rechazar fragmentos que superen la duración del video original.
- [App.jsx](frontend/src/App.jsx) y [styles.css](frontend/src/styles.css): selector de **tiempo de inicio (segundos)**, deslizador de **duración (1–30 s)**, atajos rápidos, lectura local de duración del video y badge de audio (`Audio AAC` / `Sin audio`).

### Seguridad, privacidad y dependencias
- **Privacidad por token**: [jobStore.js](backend/src/services/jobStore.js) y [server.js](backend/server.js) generan un `accessToken` de 256 bits por trabajo (guardando solo su hash SHA-256). `GET /api/jobs` global devuelve `403`. `GET /api/jobs/:id`, `/download` y `DELETE` exigen token válido.
- **Sin fuga de rutas físicas**: `sanitizeJob()` omite `output.path`, `storage` y `accessTokenHash`; `/api/health` omite la ruta física de `ffmpeg`.
- **Limpieza inmediata**: `startConversion()` elimina `req.file.path` inmediatamente cuando falla la validación (`400`).
- **Multer 2.x y vulnerabilidades**: actualizado a `multer@^2.0.0` y parcheado con `npm audit fix` (`0` vulnerabilidades en `npm audit --omit=dev`).

### Preparación para arquitectura cloud (GitHub + Neon + Vercel + Render + Cloudflare R2)
- [storageService.js](backend/src/services/storageService.js): abstracción dual (`local` en desarrollo, `r2` en producción con `@aws-sdk/client-s3` y URLs firmadas, borrando el archivo efímero local tras subir a R2).
- [jobStore.js](backend/src/services/jobStore.js): abstracción dual (`memory` en desarrollo, `postgres` en Neon cuando `DATABASE_URL` está configurada).
- Plantillas listas sin secretos: [render.yaml](render.yaml), [frontend/vercel.json](frontend/vercel.json) y [backend/.env.production.example](backend/.env.production.example).

## 2. Resultados reales de pruebas ejecutadas

- **Backend (`npm.cmd --prefix backend run check` + `node backend/test/api.test.js`)**: **23/23 superadas, 0 fallidas**:
  - MP4 con audio en **1, 2, 3, 5, 10, 15, 20 y 30 s**: duración exacta y pista de audio AAC verificada.
  - Recorte con `startTime=12`, `duration=5`: `720×1280`, `5.00 s` y audio AAC presente.
  - Fragmento fuera de rango (`startTime=30`, `duration=10` en video de `35 s`): marcado `failed` con mensaje claro.
  - MP4 sin audio de origen: convierte correctamente (`hasAudio: false`).
  - WebP animado (`512×512`, sin audio), GIF (`sin audio`) y PNG/WebP estáticos.
  - Privacidad (`GET /api/jobs` → `403`, acceso sin token → `403`, descarga con token → `200` con audio AAC verificado en el binario descargado, `DELETE` → `404` posterior).
  - Limpieza inmediata de `uploads/` tras errores `400`.
- **Frontend (`npm.cmd --prefix frontend run check` + `npm.cmd --prefix frontend run build`)**: `vite build` OK (`dist/assets/index-BqLBgESq.js`, `162.89 kB`, 0 errores).
- **Auditoría npm (`--omit=dev`)**: `0` vulnerabilidades en `backend` y `frontend`.

## 3. Pendiente de prueba en Internet / entorno externo

- Conexión real contra **Neon PostgreSQL** (`DATABASE_URL`) y **Cloudflare R2** (`R2_*`) con credenciales reales de producción.
- Despliegue en **Render** y **Vercel** con `CORS_ORIGIN` apuntando al dominio real de Vercel.
- Descarga en vivo de una URL pública de **TikTok** (se recomienda instalar `yt-dlp` en la imagen/entorno de Render si se requiere máxima tasa de éxito frente a bloqueos anti-bot).
- Revisión visual/consola en navegador Chrome con `DevToolsActivePort` activo.
