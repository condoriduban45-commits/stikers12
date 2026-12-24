'use strict';
/**
 * Presets y constantes oficiales para Stickers de WhatsApp con sonido.
 * - Ventana de entrada seleccionable: hasta 20 segundos.
 * - Duración del sticker animado WebP y audio Opus: 1 a 10 segundos.
 * - Peso máximo: 500 KB (WebP 512x512) y 256 KB (Opus .opus).
 */
const MIN_DURATION = 1;
const MAX_DURATION = 10;
const MAX_INPUT_WINDOW_SECONDS = 20;
const ALLOWED_DURATIONS = [1, 3, 5, 8, 10];
const ALLOWED_FORMATS = ['webp'];
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MiB

const WHATSAPP_LIMITS = {
  width: 512,
  height: 512,
  maxDuration: 10,
  minFrameDurationMs: 8,
  maxWebpBytes: 500 * 1024,
  maxAudioBytes: 256 * 1024
};

const PRESETS = {
  whatsapp: {
    id: 'whatsapp',
    label: 'WhatsApp · Sticker animado 512×512 + Opus',
    width: 512,
    height: 512,
    fps: 15,
    format: 'webp',
    maxDuration: 10,
    description: 'Sticker oficial 512×512 WebP animado (<= 500 KB) + audio Ogg Opus mono normalizado (<= 256 KB).'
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
  if (!id || id === 'whatsapp') return PRESETS.whatsapp;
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
  MAX_INPUT_WINDOW_SECONDS,
  ALLOWED_DURATIONS,
  ALLOWED_FORMATS,
  MAX_FILE_SIZE,
  WHATSAPP_LIMITS,
  PRESETS,
  isAllowedDuration,
  isValidStartTime,
  getPreset,
  sanitizeFilename
};
