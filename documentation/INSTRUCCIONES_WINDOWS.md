# Instrucciones para Windows — TikTok / WhatsApp Sticker Pro

> Entorno probado en Linux (Node v20.20.2) para el backend y el frontend.
> Estas instrucciones están pensadas para Windows 10/11 con PowerShell 5.1
> (el que viene por defecto) o PowerShell 7+. No se requiere Git ni Python.

## 1. Requisitos

| Requisito | Versión | Cómo instalarlo |
|---|---|---|
| Node.js LTS | 18 o superior (probado: 20.20.2) | <https://nodejs.org> — incluye npm |
| FFmpeg | Opcional | `winget install Gyan.FFmpeg`, o déjelo vacío: el backend descarga `ffmpeg-static` al hacer `npm install` |
| Git | Opcional | Solo para control de versiones |
| Android Studio / Antigravity | Solo para el APK | Para compilar el proyecto `android/` |

## 2. Primer arranque (un solo comando)

Descomprima el ZIP en una carpeta, por ejemplo `C:\sticker-pro`, y desde
PowerShell (o doble clic) ejecute:

```powershell
cd C:\sticker-pro
.\setup.cmd          # = .\scripts\instalar.ps1
```

Qué hace `instalar.ps1`:

1. Comprueba Node.js ≥ 18 y npm; falla con un mensaje claro si falta.
2. Instala FFmpeg con `winget` si no está y no hay binario en el PATH
   (si no, el backend usa `ffmpeg-static`).
3. Crea `backend\.env` y `frontend\.env` desde los `.env.example`
   **solo si no existen** (nunca sobrescribe un `.env` tuyo).
4. Ejecuta `npm install` en `backend\` y `frontend\`.

> Si PowerShell bloquea los scripts, la primera vez ejecute:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (una sola vez).
> Los `.cmd` usan `-ExecutionPolicy Bypass` para ese archivo concreto.

## 3. Arrancar la aplicación

```powershell
.\start.cmd          # = .\scripts\iniciar.ps1
```

Se abren dos ventanas de PowerShell: una con el backend
(<http://localhost:4000>) y otra con el frontend
(<http://localhost:5173>). El navegador se abre solo. Para comprobar que
todo responde: <http://localhost:4000/api/health>.

## 4. Usar la aplicación

1. Seleccione un video (MP4, MOV, WEBM, MKV) o una imagen (PNG, JPG, WEBP;
   máximo 100 MiB).
2. Elija la duración exacta: **5, 10, 15, 20 o 30 s** (solo para videos).
3. Elija el destino: WhatsApp (WebP 512×512), WhatsApp/estado (MP4 720×720),
   TikTok / Instagram (MP4 vertical 720×1280) o Cuadrado (MP4 512×512).
4. Elija el formato (WebP, MP4, GIF o PNG) y pulse **Convertir con FFmpeg**.
5. El trabajo se procesa de forma asíncrona: la interfaz consulta
   `GET /api/jobs/:id` hasta `completed` o `failed`, y muestra el botón
   de descarga.

**Nota sobre WhatsApp:** WhatsApp limita los stickers animados a **3 s**.
El proyecto exporta 5–30 s porque esos cortes sirven para estados, TikTok
y para precortar material; si el objetivo es un sticker animado de WhatsApp,
corte a 3 s antes de compartirlo o use el preset `whatsapp` y recorte el
resultado. La API de este proyecto solo acepta las duraciones
5/10/15/20/30 por diseño (ver `ALLOWED_DURATIONS`).

## 5. Compilar, probar y detener

```powershell
.\build.cmd         # backend (node --check) + frontend (vite build -> dist\)
.\test.cmd          # 35 pruebas del backend + build del frontend
.\check.cmd         # diagnóstico del entorno y de los puertos
.\stop.cmd          # detiene SOLO los procesos en los puertos 4000 y 5173
.\scripts\backup.cmd  # ZIP de respaldo en backups\ sin node_modules/dist
.\scripts\limpiar.cmd # limpia uploads/outputs (con -Todo también node_modules y dist)
```

`detener.ps1` **nunca** mata todos los procesos `node`: localiza los PID
con `Get-NetTCPConnection` y solo detiene los de los puertos indicados.
Para Gradle, el proyecto no usa Gradle en Windows salvo para el APK;
si alguna vez hubiera un demonio activo, deténgalo con
`gradle --stop` desde la carpeta `android\`.

## 6. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `node: no se reconoce...` | Node no instalado o PATH no actualizado | Instale Node LTS y abra una PowerShell nueva |
| `health` devuelve 503 | FFmpeg no disponible | `winget install Gyan.FFmpeg` o reinstale dependencias (`npm install` en `backend\`) |
| Puerto 4000/5173 ocupado | Otra instancia o un proceso colgado | `.\stop.cmd` y vuelva a arrancar |
| `EACCES`/`Permission denied` en `.env` | Archivo en solo lectura | Quítelo de solo lectura y re-ejecute `instalar.ps1` |
| La conversión falla con un archivo corrupto | El archivo no es un video/imagen válido | Es comportamiento esperado: el trabajo queda en `failed` con el error de FFmpeg |
| El frontend no carga `/api` | Backend caído o `VITE_API_URL` mal puesta | Deje `VITE_API_URL` vacío en desarrollo (el proxy de Vite reenvía `/api` al puerto 4000) |

## 7. Variables de entorno

Copie los `.env.example` y ajuste:

- `backend\.env`: `PORT` (4000), `HOST` (0.0.0.0), `CORS_ORIGIN` (`*` en local;
  en producción, la URL del frontend), `FFMPEG_PATH` (vacío = ffmpeg-static),
  `UPLOAD_DIR`, `OUTPUT_DIR`.
- `frontend\.env`: `VITE_API_URL` (vacío en desarrollo gracias al proxy;
  en producción, la URL pública del backend).

Nunca suba un `.env` real a un repositorio.
