'use strict';
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { convertToWhatsAppStickerWebp, extractWhatsAppStickerOpus, imageToSticker, probe } = require('./ffmpegService');
const {
  MIN_DURATION, MAX_DURATION, MAX_INPUT_WINDOW_SECONDS,
  getPreset, isAllowedDuration, isValidStartTime, sanitizeFilename
} = require('../utils/presets');
const { saveOutput, deleteOutput } = require('./storageService');
const { hashToken, verifyToken, saveJob, getJobById, deleteJobById, deleteExpiredJobs } = require('./jobStore');

async function createJob(input, { outputDir } = {}) {
  const id = crypto.randomUUID();
  const accessToken = crypto.randomBytes(32).toString('hex');
  const job = {
    id,
    accessTokenHash: hashToken(accessToken),
    status: 'queued', // queued | processing | completed | failed
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    input: {
      originalName: input.originalName,
      kind: input.kind, // 'video' | 'image'
      startTime: input.startTime ?? 0,
      duration: input.duration ?? null,
      preset: 'whatsapp',
      format: 'webp'
    },
    output: null,
    storage: null,
    error: null,
    warning: null,
    sourceDuration: null
  };
  await saveJob(job, {
    onEvict: (old) => {
      if (old?.storage) deleteOutput({ storage: old.storage, outputDir }).catch(() => {});
    }
  });
  return { job, accessToken };
}

function sanitizeJob(job) {
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    input: job.input,
    output: job.output
      ? {
          file: job.output.file,
          format: job.output.format,
          sizeBytes: job.output.sizeBytes,
          width: job.output.width,
          height: job.output.height,
          duration: job.output.duration,
          animated: Boolean(job.output.animated),
          fps: job.output.fps ?? null,
          hasAudio: Boolean(job.output.hasAudio),
          downloadUrl: job.output.downloadUrl,
          audio: job.output.audio || null,
          packUrl: job.output.packUrl || null
        }
      : null,
    error: job.error,
    warning: job.warning || null,
    sourceDuration: job.sourceDuration
  };
}

async function touch(job) {
  job.updatedAt = new Date().toISOString();
  await saveJob(job);
}

async function processJob(job, { inputPath, outputDir }) {
  let webpPath = null;
  let opusPath = null;
  try {
    job.status = 'processing';
    await touch(job);

    const startTime = Number(job.input.startTime || 0);
    const base = `${sanitizeFilename(job.input.originalName)}-${job.id.slice(0, 8)}`;
    webpPath = path.join(outputDir, `${base}.webp`);

    let animated = false;
    let fps = null;
    let audioInfo = null;
    let audioKey = null;

    if (job.input.kind === 'image') {
      await imageToSticker({ inputPath, outputPath: webpPath });
    } else {
      const meta = await probe(inputPath);
      job.sourceDuration = meta.duration;
      await touch(job);

      if (meta.duration !== null) {
        if (startTime >= meta.duration) {
          throw new Error(`El tiempo de inicio (${startTime} s) supera la duración original del video (${meta.duration.toFixed(2)} s).`);
        }
        if (startTime + job.input.duration > meta.duration + 0.05) {
          throw new Error(
            `El fragmento (${startTime} s a ${(startTime + job.input.duration).toFixed(1)} s) supera la duración del video original (${meta.duration.toFixed(2)} s).`
          );
        }
      }

      // 1. Conversión a WebP animado 512x512 <= 500 KB
      const webpRes = await convertToWhatsAppStickerWebp({
        inputPath,
        outputPath: webpPath,
        startTime,
        duration: job.input.duration
      });
      animated = true;
      fps = webpRes.fps;

      // 2. Extracción y codificación oficial Ogg Opus (.opus <= 256 KB, <= 10 s) si hay audio
      if (meta.hasAudio) {
        opusPath = path.join(outputDir, `${base}.opus`);
        const opusRes = await extractWhatsAppStickerOpus({
          inputPath,
          outputPath: opusPath,
          startTime,
          duration: job.input.duration
        });
        const opusProbe = await probe(opusPath).catch(() => ({ duration: job.input.duration, hasAudio: true }));
        const savedOpus = await saveOutput({
          localPath: opusPath,
          key: `${job.id}/${path.basename(opusPath)}`,
          format: 'opus',
          outputDir
        });
        audioKey = savedOpus.key;
        audioInfo = {
          file: path.basename(opusPath),
          format: 'opus',
          sizeBytes: opusRes.sizeBytes,
          bitrate: opusRes.bitrate,
          duration: opusProbe.duration ?? job.input.duration,
          downloadUrl: `/api/jobs/${job.id}/audio`
        };
      }
    }

    if (!fs.existsSync(webpPath)) throw new Error('FFmpeg no generó el sticker WebP de salida.');
    const webpStat = fs.statSync(webpPath);

    const savedWebp = await saveOutput({
      localPath: webpPath,
      key: `${job.id}/${path.basename(webpPath)}`,
      format: 'webp',
      outputDir
    });

    job.status = 'completed';
    job.storage = {
      driver: savedWebp.driver,
      key: savedWebp.key,
      audioKey
    };
    job.output = {
      file: path.basename(webpPath),
      format: 'webp',
      sizeBytes: webpStat.size,
      width: 512,
      height: 512,
      duration: job.input.kind === 'image' ? null : job.input.duration,
      animated,
      fps,
      hasAudio: Boolean(audioInfo),
      downloadUrl: `/api/jobs/${job.id}/download`,
      audio: audioInfo,
      packUrl: `/api/jobs/${job.id}/pack`
    };
    await touch(job);
    return job;
  } catch (err) {
    if (webpPath && fs.existsSync(webpPath)) try { fs.unlinkSync(webpPath); } catch (_) {}
    if (opusPath && fs.existsSync(opusPath)) try { fs.unlinkSync(opusPath); } catch (_) {}
    job.status = 'failed';
    job.error = err.message || String(err);
    await touch(job);
    return job;
  } finally {
    if (inputPath && fs.existsSync(inputPath)) {
      try { fs.unlinkSync(inputPath); } catch (_) {}
    }
  }
}

/** Valida la entrada de una conversión de sticker oficial de WhatsApp. */
function validateConversion({ file, fields }) {
  const errors = [];
  if (!file) errors.push('Falta el archivo (campo "file").');
  const preset = getPreset(fields.preset || 'whatsapp');
  if (!preset) errors.push(`Preset no soportado: "${fields.preset}". Use "whatsapp".`);

  const format = String(fields.format || 'webp').toLowerCase();
  if (format !== 'webp') {
    errors.push(`Formato no permitido para stickers de WhatsApp: "${fields.format}". Solo se genera WebP + Opus.`);
  }

  let isImage = false;
  let isVideo = false;
  if (file) {
    const mime = file.mimetype || '';
    const ext = path.extname(file.originalname || '').toLowerCase();
    isImage = mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
    isVideo = mime.startsWith('video/') || ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.3gp'].includes(ext);
    if (!isImage && !isVideo) errors.push(`Tipo de archivo no soportado: "${mime || ext}".`);
    if (isImage && fields.kind === 'video') errors.push('El archivo es una imagen; use kind=image.');
  }

  let duration = Number(fields.duration ?? 5);
  if (!isImage) {
    if (!isAllowedDuration(duration)) {
      errors.push(`Duración no permitida: "${fields.duration}". El sticker WhatsApp debe durar entre ${MIN_DURATION} y ${MAX_DURATION} segundos.`);
    }
  } else {
    duration = 1;
  }

  if (!isValidStartTime(fields.startTime)) {
    errors.push(`Tiempo de inicio inválido: "${fields.startTime}". Debe ser un número >= 0.`);
  }
  const startTime = Number(fields.startTime || 0);
  if (!isImage && startTime + duration > MAX_INPUT_WINDOW_SECONDS + 0.05 && fields.enforceWindow20 === 'true') {
    errors.push(`La ventana de recorte debe estar dentro de los ${MAX_INPUT_WINDOW_SECONDS} s seleccionados.`);
  }

  if (errors.length) return { ok: false, errors };
  const kind = isImage ? 'image' : 'video';
  return { ok: true, kind, preset: 'whatsapp', format: 'webp', duration, startTime };
}

async function cleanupExpiredJobs(cutoffMs, outputDir) {
  const cutoffIso = new Date(Date.now() - cutoffMs).toISOString();
  const expired = await deleteExpiredJobs(cutoffIso);
  for (const job of expired) {
    if (job?.storage) await deleteOutput({ storage: job.storage, outputDir });
  }
}

module.exports = {
  createJob,
  processJob,
  validateConversion,
  sanitizeJob,
  verifyToken,
  getJob: getJobById,
  deleteJobRecord: deleteJobById,
  cleanupExpiredJobs
};
