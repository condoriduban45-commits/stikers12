'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const { WHATSAPP_LIMITS } = require('../utils/presets');

let cachedFfmpeg = null;
function getFfmpegPath() {
  if (cachedFfmpeg) return cachedFfmpeg;
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    cachedFfmpeg = process.env.FFMPEG_PATH;
    return cachedFfmpeg;
  }
  try {
    const p = require('ffmpeg-static');
    if (p && fs.existsSync(p)) { cachedFfmpeg = p; return cachedFfmpeg; }
  } catch (_) { /* sin ffmpeg-static: se usa el binario del sistema */ }
  cachedFfmpeg = 'ffmpeg';
  return cachedFfmpeg;
}

function runFfmpeg(args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const bin = getFfmpegPath();
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`FFmpeg superó el tiempo límite (${timeoutMs} ms)`));
    }, timeoutMs);
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`No se pudo iniciar FFmpeg (${bin}): ${err.message}. Instálelo o defina FFMPEG_PATH.`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ ok: true, stderr });
      else reject(new Error(`FFmpeg terminó con código ${code}: ${stderr.slice(-1200)}`));
    });
  });
}

/**
 * Obtiene duración, dimensiones y presencia de pista de audio parseando `ffmpeg -i`.
 */
async function probe(filePath) {
  const bin = getFfmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', '-i', filePath], { windowsHide: true });
    let out = '';
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('error', reject);
    child.on('close', () => {
      const durMatch = out.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
      const dimMatch = out.match(/(\d{2,5})x(\d{2,5})/);
      const hasAudio = /Stream\s+#\d+:\d+[^:]*:\s*Audio:/i.test(out);
      if (!durMatch && !dimMatch && !hasAudio) {
        return reject(new Error('Archivo no reconocido por FFmpeg (¿formato válido y completo?)'));
      }
      const duration = durMatch
        ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
        : null;
      resolve({
        duration,
        width: dimMatch ? Number(dimMatch[1]) : null,
        height: dimMatch ? Number(dimMatch[2]) : null,
        hasAudio,
        raw: out.slice(0, 4000)
      });
    });
  });
}

/** Filtro de escala/pad exacto a 512x512 para stickers de WhatsApp. */
function scalePadFilter(preset) {
  const W = preset?.width || WHATSAPP_LIMITS.width;
  const H = preset?.height || WHATSAPP_LIMITS.height;
  const fps = preset?.fps || 15;
  return `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps}`;
}

/**
 * Convierte un fragmento (<= 10 s) a WebP animado 512x512 cumpliendo:
 * - Resolución exacta 512x512
 * - Duración mínima de frame >= 8 ms (fps <= 15 => >= 66 ms/frame)
 * - Peso máximo <= 500 KB mediante optimización automática de FPS y calidad.
 */
async function convertToWhatsAppStickerWebp({ inputPath, outputPath, startTime = 0, duration = 5 }) {
  const ss = String(Math.max(0, Number(startTime) || 0));
  const dur = String(Math.min(WHATSAPP_LIMITS.maxDuration, Math.max(1, Number(duration) || 5)));

  const profiles = [
    { fps: 15, q: 70 },
    { fps: 12, q: 55 },
    { fps: 10, q: 40 },
    { fps: 8, q: 25 },
    { fps: 6, q: 18 }
  ];

  let lastSize = 0;
  for (const prof of profiles) {
    const filter = scalePadFilter({ width: 512, height: 512, fps: prof.fps });
    await runFfmpeg([
      '-y', '-ss', ss, '-t', dur,
      '-i', inputPath,
      '-vf', filter,
      '-an', '-loop', '0',
      '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(prof.q),
      '-preset', 'picture',
      '-map_metadata', '-1',
      outputPath
    ]);
    lastSize = fs.statSync(outputPath).size;
    if (lastSize <= WHATSAPP_LIMITS.maxWebpBytes) {
      return { sizeBytes: lastSize, fps: prof.fps, quality: prof.q };
    }
  }
  throw new Error(
    `El sticker WebP pesa ${(lastSize / 1024).toFixed(1)} KiB y supera el límite oficial de WhatsApp (500 KiB). Reduzca la duración.`
  );
}

/**
 * Extrae y codifica el audio oficial de WhatsApp Sticker Sounds en Ogg Opus (.opus):
 * - Mono (-ac 1), normalizado (loudnorm) y remuestreado a 48 kHz sin huecos Ogg (aresample=48000:async=1:first_pts=0)
 * - Duración <= 10 s y peso <= 256 KB
 */
async function extractWhatsAppStickerOpus({ inputPath, outputPath, startTime = 0, duration = 5 }) {
  const ss = String(Math.max(0, Number(startTime) || 0));
  const dur = String(Math.min(WHATSAPP_LIMITS.maxDuration, Math.max(1, Number(duration) || 5)));

  for (const bitrate of ['32k', '24k', '16k']) {
    await runFfmpeg([
      '-y', '-ss', ss, '-t', dur,
      '-i', inputPath,
      '-vn',
      '-ac', '1',
      '-af', 'loudnorm,aresample=48000:async=1:first_pts=0',
      '-c:a', 'libopus',
      '-b:a', bitrate,
      '-map_metadata', '-1',
      outputPath
    ]);
    const size = fs.statSync(outputPath).size;
    if (size <= WHATSAPP_LIMITS.maxAudioBytes) {
      return { sizeBytes: size, bitrate };
    }
  }
  const finalSize = fs.statSync(outputPath).size;
  throw new Error(`El audio Opus pesa ${(finalSize / 1024).toFixed(1)} KiB y supera el límite de WhatsApp (256 KiB).`);
}

/** Imagen -> sticker estático WebP 512x512 (<= 500 KB). */
async function imageToSticker({ inputPath, outputPath }) {
  const filter = 'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black';
  for (const q of [75, 55, 35]) {
    await runFfmpeg(['-y', '-i', inputPath, '-vf', filter, '-frames:v', '1', '-c:v', 'libwebp', '-q:v', String(q), '-map_metadata', '-1', outputPath]);
    if (fs.statSync(outputPath).size <= WHATSAPP_LIMITS.maxWebpBytes) return;
  }
}

async function isFfmpegAvailable() {
  try {
    await runFfmpeg(['-version']);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  getFfmpegPath,
  runFfmpeg,
  probe,
  convertToWhatsAppStickerWebp,
  extractWhatsAppStickerOpus,
  imageToSticker,
  isFfmpegAvailable,
  scalePadFilter
};
