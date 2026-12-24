'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { MAX_FILE_SIZE } = require('../utils/presets');

const TIKTOK_HOST_RE = /^(?:www\.|m\.|vm\.|vt\.)?tiktok\.com$/i;
const PRIVATE_IP_RE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.|::1$|fc00:|fe80:)/i;

/**
 * Valida que la URL pertenezca exclusivamente a dominios públicos de TikTok
 * para evitar ataques SSRF.
 */
function validateTikTokUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw Object.assign(new Error('URL de TikTok inválida.'), { status: 400 });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('Solo se permiten URLs http/https de TikTok.'), { status: 400 });
  }
  if (!TIKTOK_HOST_RE.test(parsed.hostname)) {
    throw Object.assign(new Error('El enlace debe pertenecer a tiktok.com (www, vm, vt o m).'), { status: 400 });
  }
  return parsed.toString();
}

function assertSafeDownloadUrl(rawUrl) {
  const u = new URL(rawUrl);
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('Protocolo de descarga no permitido.');
  }
  if (u.hostname === 'localhost' || u.hostname === '0.0.0.0' || u.hostname.endsWith('.local') || PRIVATE_IP_RE.test(u.hostname)) {
    throw new Error('Destino de descarga bloqueado por seguridad.');
  }
  return u.toString();
}

function hasYtDlp() {
  const bin = process.env.YTDLP_PATH || 'yt-dlp';
  return new Promise((resolve) => {
    const child = spawn(bin, ['--version'], { windowsHide: true });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 ? bin : null));
  });
}

function downloadWithYtDlp(bin, url, outPath, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [
      '--no-playlist',
      '--max-filesize', String(MAX_FILE_SIZE),
      '-f', 'mp4/best[ext=mp4]/best',
      '-o', outPath,
      url
    ], { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('yt-dlp superó el tiempo límite de descarga.'));
    }, timeoutMs);
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
        resolve({ title: 'tiktok-video', author: null, source: 'yt-dlp' });
      } else {
        reject(new Error(`yt-dlp falló (${code}): ${stderr.slice(-500)}`));
      }
    });
  });
}

async function resolveShortUrl(url) {
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
    }
  });
  const finalUrl = res.url || url;
  validateTikTokUrl(finalUrl);
  const html = await res.text().catch(() => '');
  return { finalUrl, html };
}

function extractVideoUrlFromHtml(html) {
  if (!html) return null;
  const match = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    const data = JSON.parse(match[1]);
    const detail = data?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
    const playAddr = detail?.video?.playAddr || detail?.video?.downloadAddr;
    if (typeof playAddr === 'string' && playAddr.startsWith('http')) {
      return {
        videoUrl: playAddr,
        title: detail?.desc || 'tiktok-video',
        author: detail?.author?.uniqueId || null
      };
    }
  } catch { /* fallback to API */ }
  return null;
}

async function resolveViaTikWm(url) {
  const apiRes = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(15000),
    headers: { 'Accept': 'application/json', 'User-Agent': 'StickerPro/1.0' }
  });
  if (!apiRes.ok) throw new Error(`Servicio de resolución TikTok respondió HTTP ${apiRes.status}`);
  const json = await apiRes.json();
  if (json?.code !== 0 || !json?.data) {
    throw new Error(json?.msg || 'TikTok no devolvió un video público descargable.');
  }
  const videoUrl = json.data.hdplay || json.data.play || json.data.wmplay;
  if (!videoUrl) throw new Error('No se encontró un flujo MP4 descargable para este enlace.');
  return {
    videoUrl,
    title: json.data.title || 'tiktok-video',
    author: json.data.author?.unique_id || null
  };
}

async function streamDownloadMp4(videoUrl, outPath) {
  const safeUrl = assertSafeDownloadUrl(videoUrl);
  const res = await fetch(safeUrl, {
    signal: AbortSignal.timeout(45000),
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0' }
  });
  if (!res.ok || !res.body) {
    throw new Error(`No se pudo descargar el video de TikTok (HTTP ${res.status}).`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new Error('TikTok devolvió una página HTML/JSON en lugar del flujo de video (posible bloqueo anti-bot).');
  }
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > MAX_FILE_SIZE) {
    throw new Error(`El video supera el límite de ${MAX_FILE_SIZE / 1048576} MiB.`);
  }
  let downloaded = 0;
  const nodeStream = Readable.fromWeb(res.body);
  nodeStream.on('data', (chunk) => {
    downloaded += chunk.length;
    if (downloaded > MAX_FILE_SIZE) {
      nodeStream.destroy(new Error(`El video supera el límite de ${MAX_FILE_SIZE / 1048576} MiB.`));
    }
  });
  await pipeline(nodeStream, fs.createWriteStream(outPath));
  if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
    throw new Error('El archivo descargado desde TikTok está vacío o no es un video válido.');
  }
}

/**
 * Descarga un video público de TikTok a `destDir` y devuelve `{ filePath, title, author, source }`.
 */
async function downloadTikTokVideo(rawUrl, destDir) {
  const validUrl = validateTikTokUrl(rawUrl);
  const outPath = path.join(destDir, `tiktok-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);

  const ytDlp = await hasYtDlp();
  if (ytDlp) {
    try {
      const meta = await downloadWithYtDlp(ytDlp, validUrl, outPath);
      return { filePath: outPath, ...meta };
    } catch (e) {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      // Si yt-dlp falla, intentamos el extractor Node puro antes de abortar.
    }
  }

  let resolved;
  try {
    const { finalUrl, html } = await resolveShortUrl(validUrl);
    resolved = await resolveViaTikWm(finalUrl).catch(() => null);
    if (!resolved) resolved = extractVideoUrlFromHtml(html);
    if (!resolved) {
      throw new Error('No fue posible extraer el video de TikTok (puede ser privado, eliminado o bloqueado por anti-bot). Suba el MP4 manualmente.');
    }
    await streamDownloadMp4(resolved.videoUrl, outPath);
    return {
      filePath: outPath,
      title: resolved.title,
      author: resolved.author,
      source: 'node-resolver'
    };
  } catch (err) {
    if (fs.existsSync(outPath)) {
      try { fs.unlinkSync(outPath); } catch (_) {}
    }
    throw err;
  }
}

module.exports = {
  validateTikTokUrl,
  extractVideoUrlFromHtml,
  downloadTikTokVideo
};
