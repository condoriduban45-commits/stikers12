'use strict';
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { convertVideo, imageToSticker, probe } = require('./ffmpegService');
const { getPreset, isAllowedDuration, isValidStartTime, sanitizeFilename } = require('../utils/presets');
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
      preset: input.preset,
      format: input.format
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
          hasAudio: Boolean(job.output.hasAudio),
          downloadUrl: job.output.downloadUrl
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
  try {
    job.status = 'processing';
    await touch(job);

    const preset = getPreset(job.input.preset);
    if (!preset) throw new Error(`Preset desconocido: ${job.input.preset}`);

    const startTime = Number(job.input.startTime || 0);
    const base = `${sanitizeFilename(job.input.originalName)}-${job.input.duration || 'img'}s-${preset.id}-${job.id.slice(0, 8)}`;
    const ext = job.input.kind === 'image' ? (job.input.format === 'webp' ? 'webp' : 'png') : job.input.format;
    const outputPath = path.join(outputDir, `${base}.${ext}`);

    let outputHasAudio = false;
    if (job.input.kind === 'image') {
      await imageToSticker({ inputPath, outputPath, preset });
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

      const preserveAudio = ext === 'mp4' && Boolean(meta.hasAudio);
      await convertVideo({
        inputPath,
        outputPath,
        preset,
        duration: job.input.duration,
        startTime,
        format: job.input.format,
        hasAudio: preserveAudio
      });
      outputHasAudio = preserveAudio;
    }

    if (!fs.existsSync(outputPath)) throw new Error('FFmpeg no generó el archivo de salida');
    const stat = fs.statSync(outputPath);
    const outMeta = await probe(outputPath).catch(() => ({
      duration: null,
      width: preset.width,
      height: preset.height,
      hasAudio: outputHasAudio
    }));

    if (preset.id === 'whatsapp' && ext === 'webp' && stat.size > 500 * 1024) {
      const warnMsg = `El WebP pesa ${(stat.size / 1024).toFixed(0)} KiB (WhatsApp exige <= 500 KiB para stickers animados).`;
      job.warning = job.warning ? `${job.warning} ${warnMsg}` : warnMsg;
    }

    const storage = await saveOutput({
      localPath: outputPath,
      key: `${job.id}/${path.basename(outputPath)}`,
      format: ext,
      outputDir
    });

    job.status = 'completed';
    job.storage = storage;
    job.output = {
      file: path.basename(outputPath),
      format: ext,
      sizeBytes: stat.size,
      width: outMeta.width ?? preset.width,
      height: outMeta.height ?? preset.height,
      duration: outMeta.duration,
      hasAudio: ext === 'mp4' ? Boolean(outMeta.hasAudio) : false,
      downloadUrl: `/api/jobs/${job.id}/download`
    };
    await touch(job);
    return job;
  } catch (err) {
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

/** Valida la entrada de una conversión. Devuelve {ok, errors[], kind, preset, format, duration, startTime}. */
function validateConversion({ file, fields }) {
  const errors = [];
  if (!file) errors.push('Falta el archivo (campo "file").');
  const preset = getPreset(fields.preset || 'whatsapp');
  if (!preset) errors.push(`Preset desconocido: "${fields.preset}".`);
  const format = (fields.format || preset?.format || 'webp').toLowerCase();
  if (!['webp', 'mp4', 'gif', 'png'].includes(format)) errors.push(`Formato no permitido: "${fields.format}".`);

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

  let duration = Number(fields.duration);
  if (!isImage) {
    if (!isAllowedDuration(duration)) {
      errors.push(`Duración no permitida: "${fields.duration}". Debe estar entre 1 y 30 segundos.`);
    }
  } else if (!Number.isFinite(duration) || duration <= 0) {
    duration = 5;
  }

  if (!isValidStartTime(fields.startTime)) {
    errors.push(`Tiempo de inicio inválido: "${fields.startTime}". Debe ser un número >= 0.`);
  }
  const startTime = Number(fields.startTime || 0);

  if (errors.length) return { ok: false, errors };
  const kind = isImage ? 'image' : 'video';
  return { ok: true, kind, preset: preset.id, format, duration, startTime };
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
