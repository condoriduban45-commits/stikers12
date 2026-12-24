'use strict';
/**
 * Suite real de pruebas para Stikers12 (WhatsApp Stickers WebP 512x512 + Ogg Opus).
 * Sin mocks de FFmpeg.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const app = require('../server');
const { getFfmpegPath, probe, scalePadFilter } = require('../src/services/ffmpegService');
const { isAllowedDuration, sanitizeFilename, WHATSAPP_LIMITS } = require('../src/utils/presets');
const { validateTikTokUrl, extractVideoUrlFromHtml } = require('../src/services/tiktokService');

const TMP = path.join(__dirname, '_fixtures');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
let server;
let BASE;

function makeFixtures() {
  fs.mkdirSync(TMP, { recursive: true });
  const ff = getFfmpegPath();
  const videoWithAudio = path.join(TMP, 'sample20_audio.mp4');
  const videoSilent = path.join(TMP, 'sample20_silent.mp4');
  const image = path.join(TMP, 'foto.png');
  const bad = path.join(TMP, 'corrupt.mp4');

  if (!fs.existsSync(videoWithAudio)) {
    const r = spawnSync(ff, [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=20:size=320x240:rate=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
      videoWithAudio
    ], { stdio: 'pipe' });
    if (r.status !== 0) throw new Error('No se pudo crear fixture videoWithAudio: ' + r.stderr);
  }
  if (!fs.existsSync(videoSilent)) {
    const r = spawnSync(ff, [
      '-y', '-f', 'lavfi', '-i', 'testsrc=duration=20:size=320x240:rate=25',
      '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      videoSilent
    ], { stdio: 'pipe' });
    if (r.status !== 0) throw new Error('No se pudo crear fixture videoSilent: ' + r.stderr);
  }
  if (!fs.existsSync(image)) {
    const r = spawnSync(ff, ['-y', '-f', 'lavfi', '-i', 'color=c=magenta:s=300x200', '-frames:v', '1', image], { stdio: 'pipe' });
    if (r.status !== 0) throw new Error('No se pudo crear fixture imagen');
  }
  fs.writeFileSync(bad, 'not a real mp4 file');
  return { videoWithAudio, videoSilent, image, bad };
}

function form({ file, fields = {} }) {
  const fd = new FormData();
  if (file) fd.append('file', new Blob([fs.readFileSync(file.path)], { type: file.type }), file.name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  return fd;
}

async function waitJob(id, token) {
  for (let i = 0; i < 120; i++) {
    const r = await fetch(`${BASE}/api/jobs/${id}`, { headers: { 'x-job-token': token } });
    const b = await r.json();
    if (b.job.status === 'completed' || b.job.status === 'failed') return b.job;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`Timeout esperando trabajo ${id}`);
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e.stack || e.message}`);
  }
}

(async () => {
  console.log('Generando fixtures con FFmpeg…');
  const { videoWithAudio, videoSilent, image, bad } = makeFixtures();

  server = http.createServer(app);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  BASE = `http://127.0.0.1:${server.address().port}`;
  console.log(`Servidor de pruebas en ${BASE}\n`);

  await test('01 health responde 200, modo whatsapp-sticker-sound y rango 1..10 s (ventana 20 s)', async () => {
    const r = await fetch(`${BASE}/api/health`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(b.ok, true);
    assert.equal(b.mode, 'whatsapp-sticker-sound');
    assert.equal(b.minDuration, 1);
    assert.equal(b.maxDuration, 10);
    assert.equal(b.maxInputWindowSeconds, 20);
    assert.deepStrictEqual(b.formats, ['webp']);
  });

  await test('02 GET /api/jobs global devuelve 403 por privacidad', async () => {
    const r = await fetch(`${BASE}/api/jobs`);
    assert.equal(r.status, 403);
  });

  await test('03 rechaza MP4 como salida (400) y duraciones > 10 s (400) limpiando uploads/', async () => {
    const before = fs.readdirSync(UPLOAD_DIR).length;
    const rMp4 = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'a.mp4', type: 'video/mp4' }, fields: { duration: 5, format: 'mp4' } })
    });
    assert.equal(rMp4.status, 400);
    const r15 = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'b.mp4', type: 'video/mp4' }, fields: { duration: 15, format: 'webp' } })
    });
    assert.equal(r15.status, 400);
    const after = fs.readdirSync(UPLOAD_DIR).length;
    assert.equal(after, before);
  });

  for (const d of [1, 3, 5, 10]) {
    await test(`04 sticker WebP 512×512 + Opus de ${d} s cumple límites oficiales (<=500 KB / <=256 KB)`, async () => {
      const r = await fetch(`${BASE}/api/convert`, {
        method: 'POST',
        body: form({ file: { path: videoWithAudio, name: 'clip.mp4', type: 'video/mp4' }, fields: { duration: d, startTime: 2, format: 'webp' } })
      });
      assert.equal(r.status, 202);
      const { jobId, accessToken } = await r.json();
      const job = await waitJob(jobId, accessToken);
      assert.equal(job.status, 'completed', job.error || '');
      assert.equal(job.output.format, 'webp');
      assert.equal(job.output.width, 512);
      assert.equal(job.output.height, 512);
      assert.ok(job.output.sizeBytes <= WHATSAPP_LIMITS.maxWebpBytes, `WebP excede 500 KB: ${job.output.sizeBytes}`);
      assert.equal(job.output.hasAudio, true);
      assert.equal(job.output.audio.format, 'opus');
      assert.ok(job.output.audio.sizeBytes <= WHATSAPP_LIMITS.maxAudioBytes, `Opus excede 256 KB: ${job.output.audio.sizeBytes}`);
    });
  }

  await test('05 descarga WebP, Opus y Pack JSON con verificación real de stream Opus', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'pack.mp4', type: 'video/mp4' }, fields: { duration: 4, startTime: 8, format: 'webp' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');

    // Sin token -> 403
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}/download`)).status, 403);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}/audio`)).status, 403);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}/pack`)).status, 403);

    // Con token -> 200
    const dlWebp = await fetch(`${BASE}/api/jobs/${jobId}/download?token=${encodeURIComponent(accessToken)}`);
    assert.equal(dlWebp.status, 200);
    const webpBuf = Buffer.from(await dlWebp.arrayBuffer());
    assert.ok(webpBuf.length > 100 && webpBuf.length <= WHATSAPP_LIMITS.maxWebpBytes);

    const dlOpus = await fetch(`${BASE}/api/jobs/${jobId}/audio?token=${encodeURIComponent(accessToken)}`);
    assert.equal(dlOpus.status, 200);
    const opusBuf = Buffer.from(await dlOpus.arrayBuffer());
    assert.ok(opusBuf.length > 100 && opusBuf.length <= WHATSAPP_LIMITS.maxAudioBytes);
    const opusTmp = path.join(TMP, 'dl.opus');
    fs.writeFileSync(opusTmp, opusBuf);
    const opusMeta = await probe(opusTmp);
    assert.equal(opusMeta.hasAudio, true);
    assert.ok(/opus/i.test(opusMeta.raw), 'Debe ser codec Opus');

    const packRes = await fetch(`${BASE}/api/jobs/${jobId}/pack?token=${encodeURIComponent(accessToken)}`);
    assert.equal(packRes.status, 200);
    const pack = await packRes.json();
    assert.equal(pack.sticker.image_file, '1.webp');
    assert.equal(pack.sticker.sound_file, '1.opus');

    // DELETE limpia todo
    const del = await fetch(`${BASE}/api/jobs/${jobId}`, { method: 'DELETE', headers: { 'x-job-token': accessToken } });
    assert.equal((await del.json()).deleted, true);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}`, { headers: { 'x-job-token': accessToken } })).status, 404);
  });

  await test('06 video silencioso genera WebP sin audio (/audio -> 404)', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoSilent, name: 'silent.mp4', type: 'video/mp4' }, fields: { duration: 4, startTime: 0, format: 'webp' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.hasAudio, false);
    assert.equal(job.output.audio, null);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}/audio?token=${encodeURIComponent(accessToken)}`)).status, 404);
  });

  await test('07 imagen → sticker estático WebP 512×512', async () => {
    const r = await fetch(`${BASE}/api/sticker`, {
      method: 'POST',
      body: form({ file: { path: image, name: 'foto.png', type: 'image/png' }, fields: { format: 'webp' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.format, 'webp');
    assert.equal(job.output.animated, false);
  });

  await test('08 archivo corrupto → failed y fragmento fuera de rango → failed', async () => {
    const r1 = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: bad, name: 'bad.mp4', type: 'video/mp4' }, fields: { duration: 5, format: 'webp' } })
    });
    const j1 = await r1.json();
    const res1 = await waitJob(j1.jobId, j1.accessToken);
    assert.equal(res1.status, 'failed');

    const r2 = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'v.mp4', type: 'video/mp4' }, fields: { duration: 5, startTime: 18, format: 'webp' } })
    });
    const j2 = await r2.json();
    const res2 = await waitJob(j2.jobId, j2.accessToken);
    assert.equal(res2.status, 'failed');
  });

  await test('09 TikTok anti-SSRF, utilidades y cabeceras HTTP', async () => {
    const r = await fetch(`${BASE}/api/tiktok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:4000/api/health', duration: 5 })
    });
    assert.equal(r.status, 400);
    assert.ok(validateTikTokUrl('https://www.tiktok.com/@demo/video/123'));
    assert.throws(() => validateTikTokUrl('https://evil.example.com/v.mp4'));
    const html = '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">{"__DEFAULT_SCOPE__":{"webapp.video-detail":{"itemInfo":{"itemStruct":{"desc":"Test","author":{"uniqueId":"demo"},"video":{"playAddr":"https://v16.tiktokcdn.com/video.mp4"}}}}}}</script>';
    assert.equal(extractVideoUrlFromHtml(html).videoUrl, 'https://v16.tiktokcdn.com/video.mp4');
    assert.equal(isAllowedDuration(1), true);
    assert.equal(isAllowedDuration(10), true);
    assert.equal(isAllowedDuration(11), false);
    assert.equal(sanitizeFilename('../../etc/passwd'), 'etc-passwd');
    assert.ok(scalePadFilter({ width: 512, height: 512, fps: 15 }).includes('scale=512:512'));
  });

  console.log(`\nResultado: ${passed}/${passed + failed} superadas, ${failed} fallidas.`);
  await new Promise((res) => server.close(res));
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
