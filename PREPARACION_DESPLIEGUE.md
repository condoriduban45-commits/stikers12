# Guía de despliegue a Internet — TikTok / WhatsApp Sticker Pro

Esta guía cubre la puesta en producción real del frontend, backend, dominio, HTTPS, seguridad, almacenamiento temporal y mantenimiento.

## 1. Requisitos de hosting

| Componente | Mínimo recomendado | Notas |
|---|---|---|
| CPU / RAM | 2 vCPU · 2 GB RAM | FFmpeg re-codifica video (H.264, WebP, GIF) |
| Disco | 20 GB SSD | Espacio temporal para `uploads/` y `outputs/` |
| Sistema | Ubuntu 22.04/24.04 LTS o Windows Server | Node.js 18+ LTS |
| Binarios | `ffmpeg-static` (incluido) o `ffmpeg` del sistema | Opcional: `yt-dlp` para mayor resiliencia con enlaces TikTok |

## 2. Variables de entorno (producción)

### Backend (`backend/.env`)

```env
PORT=4000
HOST=127.0.0.1
NODE_ENV=production
CORS_ORIGIN=https://app.tudominio.com
TRUST_PROXY=1
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=60
UPLOAD_DIR=/var/lib/stickerpro/uploads
OUTPUT_DIR=/var/lib/stickerpro/outputs
FILE_TTL_MS=3600000
CLEANUP_INTERVAL_MS=900000
MAX_JOBS=200
FFMPEG_PATH=
YTDLP_PATH=
```

### Frontend (`frontend/.env.production`)

```env
VITE_API_URL=https://api.tudominio.com
```

Compile el frontend para producción:

```bash
cd frontend
npm ci
npm run build
```

El resultado estático queda en `frontend/dist/` (listo para Nginx, Cloudflare Pages, Vercel o Netlify).

## 3. Configuración de dominio y DNS

1. Apunte el registro `A` (o `AAAA`) de `app.tudominio.com` a la IP del servidor estático/Nginx.
2. Apunte el registro `A` de `api.tudominio.com` a la IP del servidor Node.js/Nginx.
3. No exponga el puerto `4000` directamente a Internet; mantenga `HOST=127.0.0.1` detrás del proxy inverso HTTPS.

## 4. Proxy inverso y HTTPS (Nginx + Certbot)

Ejemplo de configuración Nginx para `api.tudominio.com`:

```nginx
server {
    listen 80;
    server_name api.tudominio.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name api.tudominio.com;

    ssl_certificate     /etc/letsencrypt/live/api.tudominio.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.tudominio.com/privkey.pem;

    client_max_body_size 110M;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
    }
}
```

Emitir certificado TLS gratuito con Let's Encrypt:

```bash
sudo certbot --nginx -d app.tudominio.com -d api.tudominio.com
```

Alternativa con **Caddy** (HTTPS automático):

```caddy
api.tudominio.com {
    request_body {
        max_size 110MB
    }
    reverse_proxy 127.0.0.1:4000
}
```

## 5. Arranque persistente del backend (PM2)

```bash
cd backend
npm ci --omit=dev
pm2 start server.js --name sticker-pro-api
pm2 save
pm2 startup
```

## 6. Seguridad, límites y limpieza implementados

- **Límite de subida**: 100 MiB por archivo (`multer`) y verificación de tipo MIME/extensión.
- **Rate limiting**: 60 peticiones/minuto por IP en `/api/convert`, `/api/sticker`, `/api/trim`, `/api/tiktok` y `/api/probe`.
- **Protección anti-SSRF**: `validateTikTokUrl` solo acepta dominios `tiktok.com` (`www`, `vm`, `vt`, `m`) y bloquea IPs privadas/localhost.
- **Limpieza automática**: el archivo subido se borra en el `finally` de `processJob`, y un temporizador cada 15 min elimina archivos en `uploads/` y `outputs/` con más de 1 hora (`FILE_TTL_MS`).
- **Cabeceras HTTP**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Strict-Transport-Security` sobre HTTPS.

## 7. Mantenimiento recomendado

- Monitorear `GET /api/health` cada 1–5 minutos.
- Actualizar `yt-dlp` periódicamente si se instala en el servidor (`yt-dlp -U`), ya que TikTok cambia su HTML/API con frecuencia.
- Revisar el uso de disco semanalmente y rotar logs de PM2 (`pm2 install pm2-logrotate`).
