'use strict';
const { spawn } = require('child_process');
const fs = require('fs');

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
 * Obtiene duración, dimensiones y presencia de pista de audio parseando `ffmpeg -i`
 * (no depende de ffprobe, que no viene en ffmpeg-static).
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
      if (!durMatch && !dimMatch) {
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

/** Filtro de escala/corte: rellena el lienzo destino (pad) sin deformar. */
function scalePadFilter(preset) {
  const { width: W, height: H } = preset;
  return `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${preset.fps}`;
}

/**
 * Convierte / recorta un video desde `startTime` con duración `duration` (1-30 s).
 * - WebP y GIF mantienen `-an` (no soportan pista de audio).
 * - MP4 conserva el audio original en AAC cuando `hasAudio` es true y mantiene sincronización.
 */
async function convertVideo({ inputPath, outputPath, preset, duration, startTime = 0, format, hasAudio = false }) {
  const effectiveFormat = format || preset.format;
  const filter = scalePadFilter(preset);
  const ss = String(Math.max(0, Number(startTime) || 0));
  const dur = String(duration);

  if (effectiveFormat === 'webp') {
    return runFfmpeg([
      '-y', '-ss', ss, '-t', dur,
      '-i', inputPath,
      '-vf', filter,
      '-an', '-loop', '0',
      '-c:v', 'libwebp', '-lossless', '0', '-q:v', '70', outputPath
    ]);
  }
  if (effectiveFormat === 'gif') {
    return runFfmpeg([
      '-y', '-ss', ss, '-t', dur,
      '-i', inputPath,
      '-vf', `${filter},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4`,
      '-an', outputPath
    ]);
  }

  // mp4: conserva audio en AAC sincronizado si el origen tiene audio; si no, usa -an.
  const args = [
    '-y', '-ss', ss, '-t', dur,
    '-i', inputPath,
    '-vf', filter,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-b:v', preset.videoBitrate,
    '-r', String(preset.fps)
  ];
  if (hasAudio) {
    args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-af', 'aresample=async=1:first_pts=0', '-shortest');
  } else {
    args.push('-an');
  }
  args.push(outputPath);
  return runFfmpeg(args);
}

/** Imagen -> sticker estático (PNG) o WebP de un solo fotograma. */
async function imageToSticker({ inputPath, outputPath, preset }) {
  const filter = `scale=${preset.width}:${preset.height}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${preset.width}:${preset.height}:(ow-iw)/2:(oh-ih)/2:color=black`;
  if (outputPath.endsWith('.webp')) {
    return runFfmpeg(['-y', '-i', inputPath, '-vf', filter, '-frames:v', '1', '-c:v', 'libwebp', '-q:v', '70', outputPath]);
  }
  return runFfmpeg(['-y', '-i', inputPath, '-vf', filter, '-frames:v', '1', '-update', '1', outputPath]);
}

async function isFfmpegAvailable() {
  try {
    await runFfmpeg(['-version']);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = { getFfmpegPath, runFfmpeg, probe, convertVideo, imageToSticker, isFfmpegAvailable, scalePadFilter };
