'use strict';
/**
 * Stikers12 — Backend oficial de Stickers animados WebP + sonido Opus para WhatsApp
 * Node.js + Express + FFmpeg + Neon PostgreSQL + Backblaze B2 (S3 API).
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const {
  MIN_DURATION, MAX_DURATION, MAX_INPUT_WINDOW_SECONDS, ALLOWED_DURATIONS,
  ALLOWED_FORMATS, MAX_FILE_SIZE, WHATSAPP_LIMITS, PRESETS,
  isAllowedDuration, isValidStartTime
} = require('./src/utils/presets');
const {
  createJob, processJob, validateConversion, sanitizeJob,
  verifyToken, getJob, deleteJobRecord, cleanupExpiredJobs
} = require('./src/services/jobService');
const { probe, isFfmpegAvailable } = require('./src/services/ffmpegService');
const { validateTikTokUrl, downloadTikTokVideo } = require('./src/services/tiktokService');
const { getStorageDriver, getDownloadTarget, deleteOutput } = require('./src/services/storageService');
const { getDbDriver, saveJob } = require('./src/services/jobStore');

const app = express();
const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, 'uploads'));
const OUTPUT_DIR = path.resolve(process.env.OUTPUT_DIR || path.join(__dirname, 'outputs'));
const FILE_TTL_MS = Number(process.env.FILE_TTL_MS || 60 * 60 * 1000);
const CLEANUP_INTERVAL_MS = Number(process.env.CLEANUP_INTERVAL_MS || 15 * 60 * 1000);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60 * 1000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 60);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));

const rawOrigins = (process.env.CORS_ORIGIN || '*').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({
  origin: rawOrigins.includes('*')
    ? '*'
    : (origin, cb) => {
        if (!origin || rawOrigins.includes(origin)) return cb(null, true);
        return cb(Object.assign(new Error('Origen no permitido por CORS'), { status: 403 }));
      }
}));
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

const rateHits = new Map();
function pruneRateHits(now = Date.now()) {
  for (const [ip, entry] of rateHits.entries()) {
    if (now > entry.resetAt) rateHits.delete(ip);
  }
}
function rateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  if (rateHits.size > 5000) pruneRateHits(now);
  const entry = rateHits.get(ip);
  if (!entry || now > entry.resetAt) {
    rateHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `Demasiadas solicitudes. Reintente en ${retryAfter} s.` });
  }
  return next();
}

function removeTempFile(filePath) {
  if (filePath && fs.existsSync(filePath)) {
    try { fs.unlinkSync(filePath); } catch (_) {}
  }
}

function cleanupExpiredFiles() {
  pruneRateHits();
  const cutoff = Date.now() - FILE_TTL_MS;
  for (const dir of [UPLOAD_DIR, OUTPUT_DIR]) {
    let entries = [];
    try { entries = fs.readdirSync(dir); } catch { continue; }
    for (const name of entries) {
      if (name === '.gitkeep') continue;
      const full = path.join(dir, name);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && st.mtimeMs < cutoff) fs.unlinkSync(full);
      } catch (_) {}
    }
  }
  cleanupExpiredJobs(FILE_TTL_MS, OUTPUT_DIR).catch(() => {});
}
const cleanupTimer = setInterval(cleanupExpiredFiles, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`);
    }
  }),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (/^(video|image)\//.test(file.mimetype)) return cb(null, true);
    return cb(Object.assign(new Error('Tipo de archivo no soportado'), { status: 400 }));
  }
});

async function startConversion(req, res) {
  if (!req.file) return res.status(400).json({ error: 'Falta el archivo (campo "file").' });
  const v = validateConversion({ file: req.file, fields: req.body });
  if (!v.ok) {
    removeTempFile(req.file.path);
    return res.status(400).json({ error: 'Datos inválidos', errors: v.errors });
  }
  const { job, accessToken } = await createJob({
    originalName: req.file.originalname,
    kind: v.kind,
    startTime: v.startTime,
    duration: v.duration,
    preset: v.preset,
    format: v.format
  }, { outputDir: OUTPUT_DIR });

  processJob(job, { inputPath: req.file.path, outputDir: OUTPUT_DIR }).catch((e) =>
    console.error(`[job ${job.id}] error no controlado:`, e)
  );
  return res.status(202).json({
    jobId: job.id,
    accessToken,
    status: job.status,
    message: 'Conversión de sticker WhatsApp en cola.'
  });
}

function extractToken(req) {
  const headerToken = req.headers['x-job-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (typeof req.query?.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  return '';
}

async function loadAuthorizedJob(req, res) {
  if (!UUID_RE.test(req.params.id)) {
    res.status(404).json({ error: 'Trabajo no encontrado' });
    return null;
  }
  const job = await getJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Trabajo no encontrado' });
    return null;
  }
  const token = extractToken(req);
  if (!verifyToken(job, token)) {
    res.status(403).json({ error: 'Acceso denegado: token de trabajo inválido o ausente.' });
    return null;
  }
  return job;
}

// ---------- Rutas ----------
app.get('/api/health', async (_req, res) => {
  const ffmpegOk = await isFfmpegAvailable();
  res.status(ffmpegOk ? 200 : 503).json({
    ok: ffmpegOk,
    service: 'sticker-pro-backend',
    version: '2.0.0',
    mode: 'whatsapp-sticker-sound',
    ffmpegAvailable: ffmpegOk,
    storageDriver: getStorageDriver(),
    dbDriver: getDbDriver(),
    minDuration: MIN_DURATION,
    maxDuration: MAX_DURATION,
    maxInputWindowSeconds: MAX_INPUT_WINDOW_SECONDS,
    limits: WHATSAPP_LIMITS,
    durations: ALLOWED_DURATIONS,
    formats: ALLOWED_FORMATS,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/presets', (_req, res) => res.json({ presets: Object.values(PRESETS) }));
app.get('/api/durations', (_req, res) => res.json({
  min: MIN_DURATION,
  max: MAX_DURATION,
  maxInputWindowSeconds: MAX_INPUT_WINDOW_SECONDS,
  durations: ALLOWED_DURATIONS
}));
app.get('/api/formats', (_req, res) => res.json({ formats: ALLOWED_FORMATS }));

app.post('/api/convert', rateLimit, upload.single('file'), startConversion);
app.post('/api/sticker', rateLimit, upload.single('file'), startConversion);
app.post('/api/trim', rateLimit, upload.single('file'), startConversion);

app.post('/api/tiktok', rateLimit, async (req, res) => {
  const { url, duration, startTime: rawStart = 0, format: rawFormat = 'webp' } = req.body || {};
  let validUrl;
  try {
    validUrl = validateTikTokUrl(url);
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }
  const dur = Number(duration ?? 5);
  if (!isAllowedDuration(dur)) {
    return res.status(400).json({
      error: `Duración no permitida: "${duration}". El sticker WhatsApp debe durar entre ${MIN_DURATION} y ${MAX_DURATION} segundos.`
    });
  }
  if (!isValidStartTime(rawStart)) {
    return res.status(400).json({ error: `Tiempo de inicio inválido: "${rawStart}".` });
  }
  const startTime = Number(rawStart || 0);
  const format = String(rawFormat || 'webp').toLowerCase();
  if (format !== 'webp') {
    return res.status(400).json({ error: `Formato no permitido: "${format}". Solo se genera sticker WebP + Opus.` });
  }

  const { job, accessToken } = await createJob({
    originalName: validUrl,
    kind: 'video',
    startTime,
    duration: dur,
    preset: 'whatsapp',
    format: 'webp'
  }, { outputDir: OUTPUT_DIR });

  (async () => {
    try {
      job.status = 'processing';
      job.updatedAt = new Date().toISOString();
      await saveJob(job);
      const dl = await downloadTikTokVideo(validUrl, UPLOAD_DIR);
      job.input.originalName = dl.title ? `${dl.title}.mp4` : 'tiktok.mp4';
      await processJob(job, { inputPath: dl.filePath, outputDir: OUTPUT_DIR });
    } catch (err) {
      job.status = 'failed';
      job.error = err.message || 'No se pudo procesar el enlace de TikTok.';
      job.updatedAt = new Date().toISOString();
      await saveJob(job);
    }
  })();

  return res.status(202).json({
    jobId: job.id,
    accessToken,
    status: job.status,
    message: 'Descarga de TikTok y conversión a sticker WhatsApp en cola.'
  });
});

app.post('/api/probe', rateLimit, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Falta el archivo (campo "file").' });
  try {
    const meta = await probe(req.file.path);
    res.json({
      file: req.file.originalname,
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      hasAudio: meta.hasAudio
    });
  } catch (err) {
    res.status(422).json({ error: err.message });
  } finally {
    removeTempFile(req.file?.path);
  }
});

app.get('/api/jobs', (_req, res) => {
  return res.status(403).json({
    error: 'El listado global de trabajos está deshabilitado por privacidad. Consulte /api/jobs/:id con su token.'
  });
});

app.get('/api/jobs/:id', async (req, res) => {
  const job = await loadAuthorizedJob(req, res);
  if (!job) return;
  res.json({ job: sanitizeJob(job) });
});

app.get('/api/jobs/:id/download', async (req, res) => {
  const job = await loadAuthorizedJob(req, res);
  if (!job) return;
  if (job.status !== 'completed' || !job.output) {
    return res.status(409).json({ error: `El trabajo no está listo (estado: ${job.status})` });
  }
  const target = await getDownloadTarget({
    storage: job.storage,
    fileName: job.output.file,
    outputDir: OUTPUT_DIR
  });
  if (!target) {
    return res.status(410).json({ error: 'El sticker WebP ya no existe' });
  }
  if (target.type === 'redirect') {
    return res.redirect(302, target.url);
  }
  return res.download(target.path, target.fileName);
});

app.get('/api/jobs/:id/audio', async (req, res) => {
  const job = await loadAuthorizedJob(req, res);
  if (!job) return;
  if (job.status !== 'completed' || !job.output) {
    return res.status(409).json({ error: `El trabajo no está listo (estado: ${job.status})` });
  }
  if (!job.output.audio || !job.storage?.audioKey) {
    return res.status(404).json({ error: 'Este sticker no contiene pista de audio.' });
  }
  const target = await getDownloadTarget({
    storage: { driver: job.storage.driver, key: job.storage.audioKey },
    fileName: job.output.audio.file,
    outputDir: OUTPUT_DIR
  });
  if (!target) {
    return res.status(410).json({ error: 'El archivo de audio Opus ya no existe' });
  }
  if (target.type === 'redirect') {
    return res.redirect(302, target.url);
  }
  return res.download(target.path, target.fileName);
});

app.get('/api/jobs/:id/pack', async (req, res) => {
  const job = await loadAuthorizedJob(req, res);
  if (!job) return;
  if (job.status !== 'completed' || !job.output) {
    return res.status(409).json({ error: `El trabajo no está listo (estado: ${job.status})` });
  }
  const token = extractToken(req);
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.get('host');
  const baseUrl = `${proto}://${host}`;
  res.json({
    identifier: `com.stickerpro.pack.${job.id.slice(0, 8)}`,
    name: `Stikers12 · ${job.input.originalName.slice(0, 24)}`,
    publisher: 'Stikers12',
    animated_sticker_pack: Boolean(job.output.animated),
    sticker: {
      image_file: '1.webp',
      emojis: ['✨', '🎵'],
      sound_file: job.output.audio ? '1.opus' : '',
      downloadUrl: `${baseUrl}${job.output.downloadUrl}?token=${encodeURIComponent(token)}`,
      audioDownloadUrl: job.output.audio
        ? `${baseUrl}${job.output.audio.downloadUrl}?token=${encodeURIComponent(token)}`
        : null
    }
  });
});

app.delete('/api/jobs/:id', async (req, res) => {
  const job = await loadAuthorizedJob(req, res);
  if (!job) return;
  if (job.storage) {
    await deleteOutput({ storage: job.storage, outputDir: OUTPUT_DIR });
  }
  await deleteJobRecord(req.params.id);
  res.json({ deleted: true, id: req.params.id });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta de API no encontrada' }));
app.get('/', (_req, res) => res.json({ service: 'sticker-pro-backend', mode: 'whatsapp-sticker-sound', docs: '/api/health' }));

app.use((err, req, res, _next) => {
  removeTempFile(req?.file?.path);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Archivo demasiado grande (máx. ${MAX_FILE_SIZE / 1048576} MiB)` });
  const status = err.status || 500;
  console.error(err);
  res.status(status).json({ error: err.message || 'Error interno del servidor' });
});

if (require.main === module) {
  app.listen(PORT, HOST, () => console.log(`Sticker Pro backend en http://${HOST}:${PORT}`));
}
module.exports = app;
