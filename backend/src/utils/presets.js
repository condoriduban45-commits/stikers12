'use strict';
/**
 * Presets y constantes del dominio.
 * Duraciones soportadas de 1 a 30 segundos (con atajos rápidos 5/10/15/20/30) y perfiles de salida.
 */
const MIN_DURATION = 1;
const MAX_DURATION = 30;
const ALLOWED_DURATIONS = [5, 10, 15, 20, 30]; // Atajos rápidos recomendados
const ALLOWED_FORMATS = ['webp', 'mp4', 'gif', 'png'];
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MiB

const PRESETS = {
  whatsapp: {
    id: 'whatsapp',
    label: 'WhatsApp (sticker animado)',
    width: 512,
    height: 512,
    fps: 15,
    format: 'webp',
    maxDuration: 3, // WhatsApp limita stickers animados a 3 s; aquí se valida y se avisa
    videoBitrate: '1.2M',
    description: 'Cuadrado 512×512, WebP animado, 15 fps, sin audio.'
  },
  whatsapp_video: {
    id: 'whatsapp_video',
    label: 'WhatsApp / estado (video)',
    width: 720,
    height: 720,
    fps: 30,
    format: 'mp4',
    maxDuration: 30,
    videoBitrate: '2M',
    description: 'Cuadrado 720×720, MP4 H.264 + AAC.'
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok (vertical)',
    width: 720,
    height: 1280,
    fps: 30,
    format: 'mp4',
    maxDuration: 30,
    videoBitrate: '3M',
    description: 'Vertical 720×1280, MP4 H.264 + AAC.'
  },
  instagram: {
    id: 'instagram',
    label: 'Instagram / Reels (vertical)',
    width: 720,
    height: 1280,
    fps: 30,
    format: 'mp4',
    maxDuration: 30,
    videoBitrate: '3M',
    description: 'Vertical 720×1280, MP4 H.264 + AAC.'
  },
  square: {
    id: 'square',
    label: 'Cuadrado genérico',
    width: 512,
    height: 512,
    fps: 30,
    format: 'mp4',
    maxDuration: 30,
    videoBitrate: '2M',
    description: 'Cuadrado 512×512, MP4 H.264 + AAC.'
  }
};

function isAllowedDuration(d) {
  const n = Number(d);
  return Number.isFinite(n) && n >= MIN_DURATION && n <= MAX_DURATION;
}

function isValidStartTime(s) {
  if (s === undefined || s === null || s === '') return true;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0;
}

function getPreset(id) {
  return PRESETS[id] || null;
}

function sanitizeFilename(name) {
  return String(name || 'archivo')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'archivo';
}

module.exports = {
  MIN_DURATION,
  MAX_DURATION,
  ALLOWED_DURATIONS,
  ALLOWED_FORMATS,
  MAX_FILE_SIZE,
  PRESETS,
  isAllowedDuration,
  isValidStartTime,
  getPreset,
  sanitizeFilename
};
