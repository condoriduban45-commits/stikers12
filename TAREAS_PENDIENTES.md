# Lista de tareas pendientes — TikTok / WhatsApp Sticker Pro (Web)

## Antes del lanzamiento público en Internet (GitHub + Neon + Vercel + Render + R2)

- [ ] **Repositorio GitHub**: Inicializar/subir el proyecto verificando que `.env`, `backend/.env` y `frontend/.env` no se incluyan.
- [ ] **Neon (PostgreSQL)**: Crear base de datos y configurar `DATABASE_URL` en el panel de Render (`jobStore.js` creará la tabla `sticker_jobs` automáticamente).
- [ ] **Cloudflare R2**: Crear bucket temporal (recomendado añadir regla Lifecycle de borrado automático a 24 h) y configurar `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY` en Render.
- [ ] **Render (Backend)**: Conectar `render.yaml`, configurar `CORS_ORIGIN=https://tu-app.vercel.app` y verificar `GET /api/health` (`storageDriver: "r2"`, `dbDriver: "postgres"`).
- [ ] **Vercel (Frontend)**: Configurar `VITE_API_URL=https://tu-backend.onrender.com` con root `frontend/` y desplegar.
- [ ] **Pruebas en vivo tras desplegar**:
  - [ ] Probar subida MP4 + audio, recorte con `startTime` y descarga firmada desde R2.
  - [ ] Probar enlace público real de TikTok desde el servidor en la nube.
  - [ ] Revisar consola de Chrome en la URL pública de Vercel.

## Pausado (fuera de alcance web actual)

- [ ] **Android / APK**: Pausado por decisión del usuario (ver carpeta `android/`).
