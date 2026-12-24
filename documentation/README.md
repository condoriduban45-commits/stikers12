# TikTok / WhatsApp Sticker Pro

Convierte videos e imágenes en stickers y clips con duraciones **exactas**
de **5, 10, 15, 20 y 30 segundos**, re-codificados con FFmpeg (sin
stream-copy, sin deformar la imagen).

## Componentes

| Carpeta | Qué es |
|---|---|
| `backend/` | API Express + FFmpeg (presets WhatsApp/TikTok/Instagram, WebP, MP4, GIF, PNG) — **35/35 pruebas superadas** |
| `frontend/` | React 18 + Vite (subida, duración, preset, sondeo y descarga) |
| `android/` | Kotlin + `ContentProvider` de sticker packs (`com.stickerpro.provider`) — **APK pendiente de Antigravity** |
| `scripts/` | 8 scripts `.ps1` y sus `.cmd` (instalar, iniciar, compilar, detener, probar, verificar, backup, limpiar) |

## Arranque rápido (Windows)

```powershell
.\setup.cmd   # instalar dependencias y crear .env
.\start.cmd   # backend :4000 + frontend :5173
.\test.cmd    # 35 pruebas del backend + build del frontend
.\stop.cmd    # detener solo los puertos 4000 y 5173
```

En Linux/macOS: `cd backend && npm install && npm start` y, en otra
terminal, `cd frontend && npm install && npm run dev`.

## Documentación

- `INSTRUCCIONES_WINDOWS.md` — instalación, uso y solución de problemas
- `ARQUITECTURA.md` — diseño y decisiones
- `INFORME_AUDITORIA.md` — auditoría y defectos corregidos
- `INFORME_PRUEBAS.md` — resultado 35/35 y duraciones medidas
- `PREPARACION_DESPLIEGUE.md` — despliegue web y compilación del APK
- `INFORME_FINAL.md` — resumen de funciones, pendientes y próximos pasos
- `preview.html` — vista previa autónoma (doble clic, sin servidor)

> Nota: la carpeta original no estaba presente en el workspace al
> continuar el proyecto (23 dic 2026); este ZIP es una reconstrucción
> verificada de la especificación. Ver `INFORME_AUDITORIA.md` §1.
