# Guía de despliegue a producción — TikTok / WhatsApp Sticker Pro (Web)

Arquitectura oficial: **GitHub** (código) + **Neon** (PostgreSQL) + **Cloudflare R2** (almacenamiento temporal) + **Render** (Backend Node.js + FFmpeg) + **Vercel** (Frontend React/Vite).

> [!IMPORTANT]
> Nunca incluya credenciales reales, tokens ni archivos `.env` en GitHub. Configure todos los secretos únicamente en los paneles de **Render** y **Vercel**.

---

## 1. Estado actual de cada integración

| Plataforma | Estado actual | Detalle |
|---|---|---|
| **GitHub** | **Pendiente de conectar y subir** | Repositorio `https://github.com/condoriduban45-commits/stikers12.git` verificado (público, rama `main`, vacío). `.gitignore` actualizado. Sin `.git` local aún. |
| **Neon (PostgreSQL)** | **Implementada / Pendiente de configurar y probar** | `backend/src/services/jobStore.js` implementa `pg.Pool` con SSL y crea automáticamente la tabla `sticker_jobs` e índice `idx_sticker_jobs_created_at` al primer uso. |
| **Cloudflare R2** | **Implementada / Pendiente de configurar y probar** | `backend/src/services/storageService.js` sube salidas con `@aws-sdk/client-s3`, borra el archivo efímero local, sirve descargas con URLs firmadas (15 min) y elimina objetos por TTL/`DELETE`. |
| **Render (Backend)** | **Implementada / Pendiente de configurar y probar** | `render.yaml` listo (`rootDir: backend`, `npm ci --omit=dev`, `node server.js`, `/api/health`). Incluye `ffmpeg-static` para Linux x64. |
| **Vercel (Frontend)** | **Implementada / Pendiente de configurar y probar** | `frontend/vercel.json` listo (SPA rewrite + cabeceras de seguridad). Usa `VITE_API_URL` en compilación (`npm run build`). |

---

## 2. Orden recomendado para la publicación

1. **GitHub**: inicializar Git local, verificar `git status` (sin `.env` ni `.zip`), conectar `origin` y hacer `push` a `main`.
2. **Neon**: crear proyecto/base de datos y copiar la cadena `DATABASE_URL`.
3. **Cloudflare R2**: crear bucket temporal, regla Lifecycle de 1 día y token S3 (`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`).
4. **Render**: crear Web Service desde el repositorio GitHub (o Blueprint `render.yaml`), cargar variables de Neon + R2, desplegar y obtener la URL pública (`https://tu-backend.onrender.com`).
5. **Vercel**: importar el repositorio GitHub con `Root Directory = frontend`, configurar `VITE_API_URL` con la URL de Render, desplegar y obtener la URL (`https://tu-app.vercel.app`).
6. **Render (CORS)**: actualizar `CORS_ORIGIN` en Render con la URL exacta de Vercel (`https://tu-app.vercel.app`) y reiniciar/redesplegar si aplica.

---

## 3. Paso 1 — GitHub (Repositorio)

Repositorio destino: `https://github.com/condoriduban45-commits/stikers12.git` (rama `main`, actualmente vacío).

### Comandos seguros para conectar y subir (cuando autorice hacerlo)

```powershell
# 1. Inicializar en la raíz del proyecto con rama main
git init -b main

# 2. Verificar que NO aparezcan .env, backups/*.zip, node_modules/ ni android/app/build/
git status

# 3. Conectar remoto oficial
git remote add origin https://github.com/condoriduban45-commits/stikers12.git
git remote -v

# 4. Primer commit y subida a main
git add .
git status
git commit -m "feat: preparacion web lista para produccion (Neon, R2, Render, Vercel)"
git push -u origin main
```

---

## 4. Paso 2 — Neon (PostgreSQL)

### Qué obtener desde Neon
1. Cree un proyecto en Neon (región cercana a su servicio de Render, ej. `us-east-2` o `eu-central-1`).
2. En **Dashboard → Connection Details**, seleccione **Node.js** / **Connection string** (con `sslmode=require`).

### Cómo funciona en el código
- `backend/src/services/jobStore.js` detecta `process.env.DATABASE_URL`.
- Si existe, usa `pg.Pool` con SSL (`rejectUnauthorized: false`) y ejecuta automáticamente `CREATE TABLE IF NOT EXISTS sticker_jobs (...)` al primer acceso. No necesita migraciones manuales.
- Los trabajos sobreviven a reinicios del backend en Render porque su estado y `storage` (clave de R2) quedan persistidos en `sticker_jobs`.

### Variable requerida (en Render)
- `DATABASE_URL`: cadena de conexión completa de Neon (`postgresql://...sslmode=require`).

---

## 5. Paso 3 — Cloudflare R2 (Almacenamiento temporal)

### Qué crear y obtener desde Cloudflare
1. En **Cloudflare Dashboard → R2 Object Storage**, cree un bucket (ej. `sticker-pro-temp`).
2. En **Bucket → Settings → Object lifecycle rules**, cree una regla para **expirar/eliminar objetos automáticamente después de 1 día (24 horas)** como respaldo de seguridad adicional al TTL del backend.
3. En **R2 → Manage R2 API Tokens → Create API token**, cree un token con permisos **Object Read & Write** limitado al bucket creado.
4. Anote:
   - **S3 API Endpoint** (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`)
   - **Bucket Name** (`sticker-pro-temp`)
   - **Access Key ID**
   - **Secret Access Key**

### Variables requeridas (en Render)
- `R2_ENDPOINT`: URL S3 de su cuenta Cloudflare R2 (sin barra final).
- `R2_BUCKET`: nombre exacto del bucket.
- `R2_ACCESS_KEY_ID`: Access Key ID del token R2.
- `R2_SECRET_ACCESS_KEY`: Secret Access Key del token R2.

> [!NOTE]
> Cuando estas 4 variables están presentes, `storageService.js` sube el resultado a R2, elimina el archivo local de Render inmediatamente, entrega descargas vía `302` a URL firmada (`expiresIn: 900` s) y borra el objeto de R2 al expirar `FILE_TTL_MS` o mediante `DELETE /api/jobs/:id`.

---

## 6. Paso 4 — Render (Backend Node.js + FFmpeg)

### Configuración en Render
1. En **Render → New → Blueprint** (usando `render.yaml`) o **New → Web Service** conectado a `condoriduban45-commits/stikers12` (rama `main`):
   - **Root Directory**: `backend`
   - **Runtime**: `Node`
   - **Build Command**: `npm ci --omit=dev`
   - **Start Command**: `node server.js`
   - **Health Check Path**: `/api/health`
2. FFmpeg se instala automáticamente mediante `ffmpeg-static` incluido en `backend/package.json` (no requiere instalación manual en Render).

### Variables de entorno a configurar en Render (Environment)

| Variable | Valor recomendado | Dónde obtenerlo |
|---|---|---|
| `NODE_ENV` | `production` | Fijo |
| `TRUST_PROXY` | `1` | Fijo (Render usa proxy inverso HTTPS) |
| `CORS_ORIGIN` | `https://tu-app.vercel.app` | URL asignada por Vercel (sin barra final) |
| `DATABASE_URL` | `postgresql://...` | Panel de Neon |
| `R2_ENDPOINT` | `https://<ID>.r2.cloudflarestorage.com` | Panel de Cloudflare R2 |
| `R2_BUCKET` | `sticker-pro-temp` | Nombre de su bucket R2 |
| `R2_ACCESS_KEY_ID` | `<access-key>` | Token API de R2 |
| `R2_SECRET_ACCESS_KEY` | `<secret-key>` | Token API de R2 |
| `UPLOAD_DIR` | `/tmp/stickerpro/uploads` | Opcional (disco temporal) |
| `OUTPUT_DIR` | `/tmp/stickerpro/outputs` | Opcional (disco temporal) |
| `FILE_TTL_MS` | `3600000` | Opcional (1 hora) |
| `RATE_LIMIT_MAX` | `60` | Opcional (peticiones/minuto por IP) |

---

## 7. Paso 5 — Vercel (Frontend React + Vite)

### Configuración en Vercel
1. En **Vercel → Add New → Project**, importe `condoriduban45-commits/stikers12`.
2. Configure los parámetros del proyecto:
   - **Framework Preset**: `Vite`
   - **Root Directory**: `frontend`
   - **Install Command**: `npm install`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. En **Environment Variables**, agregue:
   - `VITE_API_URL`: `https://tu-backend.onrender.com` (URL pública asignada por Render, **sin barra `/` al final**).
4. Haga clic en **Deploy**. `frontend/vercel.json` gestionará las rutas SPA y las cabeceras de seguridad.

---

## 8. Comprobaciones post-despliegue

1. **Salud del backend**: abra `https://tu-backend.onrender.com/api/health`. Debe devolver HTTP `200` con:
   - `"ok": true`
   - `"ffmpegAvailable": true`
   - `"storageDriver": "r2"`
   - `"dbDriver": "postgres"`
2. **Conexión Frontend ↔ Backend**: abra `https://tu-app.vercel.app`. El banner superior debe mostrar backend activo con `R2 · Neon`.
3. **Conversión MP4 con audio y recorte**: suba un MP4, seleccione `inicio > 0` y duración entre `1` y `30` s, convierta y verifique que la vista previa y la descarga funcionen con audio AAC.
4. **Privacidad**: compruebe que `GET https://tu-backend.onrender.com/api/jobs` devuelve `403`.

---

## 9. Posibles errores y soluciones

| Error | Causa probable | Solución |
|---|---|---|
| Error CORS en navegador | `CORS_ORIGIN` en Render no coincide exactamente con el dominio de Vercel | Verifique que no tenga `/` al final y coincida el protocolo `https://` |
| `storageDriver: "local"` o `dbDriver: "memory"` en `/api/health` | Falta alguna variable `R2_*` o `DATABASE_URL` en Render | Revise las 4 variables `R2_*` y `DATABASE_URL` en Render y reinicie el servicio |
| Error `403` / `SignatureDoesNotMatch` en R2 | `R2_ENDPOINT` incluye el nombre del bucket o credenciales incorrectas | Use solo `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` en `R2_ENDPOINT` |
| El primer request tarda ~30–50 s en plan gratuito de Render | Render Free duerme el servicio tras inactividad | Esperar el cold start inicial o usar plan pago / monitor periódico a `/api/health` |
| Fallo en enlace público de TikTok | Bloqueo anti-bot de TikTok o falta de `yt-dlp` | Usar la pestaña **Archivo local** o desplegar con Docker incluyendo `yt-dlp` |
