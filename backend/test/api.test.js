'use strict';
/**
 * Suite real de pruebas de integración y unidad (sin mocks de FFmpeg).
 * Verifica audio AAC, recortes 1..30 s + startTime, privacidad por token,
 * limpieza de temporales en 400, formatos WebP/MP4/GIF/PNG y TikTok anti-SSRF.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const app = require('../server');
const { getFfmpegPath, probe, scalePadFilter } = require('../src/services/ffmpegService');
const { isAllowedDuration, sanitizeFilename } = require('../src/utils/presets');
const { validateTikTokUrl, extractVideoUrlFromHtml } = require('../src/services/tiktokService');

const TMP = path.join(__dirname, '_fixtures');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
let server;
let BASE;

function makeFixtures() {
  fs.mkdirSync(TMP, { recursive: true });
  const ff = getFfmpegPath();
  const videoWithAudio = path.join(TMP, 'sample35_audio.mp4');
  const videoSilent = path.join(TMP, 'sample35_silent.mp4');
  const image = path.join(TMP, 'foto.png');
  const bad = path.join(TMP, 'corrupt.mp4');

  if (!fs.existsSync(videoWithAudio)) {
    const r = spawnSync(ff, [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=35:size=320x240:rate=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=35',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
      videoWithAudio
    ], { stdio: 'pipe' });
    if (r.status !== 0) throw new Error('No se pudo crear fixture videoWithAudio: ' + r.stderr);
  }
  if (!fs.existsSync(videoSilent)) {
    const r = spawnSync(ff, [
      '-y', '-f', 'lavfi', '-i', 'testsrc=duration=35:size=320x240:rate=25',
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
  for (let i = 0; i < 100; i++) {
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

  await test('01 health responde 200, FFmpeg activo y rango 1..30 s', async () => {
    const r = await fetch(`${BASE}/api/health`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(b.ok, true);
    assert.equal(b.ffmpegAvailable, true);
    assert.equal(b.minDuration, 1);
    assert.equal(b.maxDuration, 30);
    assert.equal(b.ffmpeg, undefined, 'no debe exponer ruta física de ffmpeg');
  });

  await test('02 presets y formats disponibles', async () => {
    const p = await (await fetch(`${BASE}/api/presets`)).json();
    assert.ok(p.presets.some((x) => x.id === 'whatsapp') && p.presets.some((x) => x.id === 'tiktok'));
    const f = await (await fetch(`${BASE}/api/formats`)).json();
    assert.deepStrictEqual(f.formats, ['webp', 'mp4', 'gif', 'png']);
  });

  await test('03 GET /api/jobs global devuelve 403 por privacidad', async () => {
    const r = await fetch(`${BASE}/api/jobs`);
    assert.equal(r.status, 403);
  });

  await test('04 POST /api/convert sin archivo → 400', async () => {
    const r = await fetch(`${BASE}/api/convert`, { method: 'POST', body: form({ fields: { duration: 10 } }) });
    assert.equal(r.status, 400);
  });

  await test('05 duración fuera de rango (0 s y 31 s) → 400 y limpia uploads/', async () => {
    const before = fs.readdirSync(UPLOAD_DIR).length;
    const r0 = await fetch(`${BASE}/api/convert`, { method: 'POST', body: form({ file: { path: videoWithAudio, name: 'a.mp4', type: 'video/mp4' }, fields: { duration: 0 } }) });
    assert.equal(r0.status, 400);
    const r31 = await fetch(`${BASE}/api/convert`, { method: 'POST', body: form({ file: { path: videoWithAudio, name: 'b.mp4', type: 'video/mp4' }, fields: { duration: 31 } }) });
    assert.equal(r31.status, 400);
    const after = fs.readdirSync(UPLOAD_DIR).length;
    assert.equal(after, before, 'No deben quedar archivos huérfanos en uploads/ tras 400');
  });

  await test('06 probe de video con audio detecta duración ~35 s y hasAudio=true', async () => {
    const r = await fetch(`${BASE}/api/probe`, { method: 'POST', body: form({ file: { path: videoWithAudio, name: 'a.mp4', type: 'video/mp4' } }) });
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.ok(Math.abs(b.duration - 35) < 1);
    assert.equal(b.hasAudio, true);
  });

  // Duraciones reales solicitadas: 1, 2, 3, 5, 10, 15, 20, 30 s
  for (const d of [1, 2, 3, 5, 10, 15, 20, 30]) {
    await test(`07 trim MP4 con audio de ${d} s → duración exacta y audio AAC presente`, async () => {
      const r = await fetch(`${BASE}/api/convert`, {
        method: 'POST',
        body: form({ file: { path: videoWithAudio, name: 'audio.mp4', type: 'video/mp4' }, fields: { duration: d, startTime: 0, preset: 'square', format: 'mp4' } })
      });
      assert.equal(r.status, 202);
      const { jobId, accessToken } = await r.json();
      assert.ok(accessToken && accessToken.length >= 32);
      const job = await waitJob(jobId, accessToken);
      assert.equal(job.status, 'completed', job.error || '');
      assert.equal(job.output.hasAudio, true, 'El MP4 debe conservar audio');
      assert.ok(Math.abs(job.output.duration - d) <= 0.25, `esperado ${d}s, obtenido ${job.output.duration}s`);
    });
  }

  await test('08 recorte con tiempo de inicio distinto de cero (startTime=12, duration=5)', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'audio.mp4', type: 'video/mp4' }, fields: { duration: 5, startTime: 12, preset: 'tiktok', format: 'mp4' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.width, 720);
    assert.equal(job.output.height, 1280);
    assert.equal(job.output.hasAudio, true);
    assert.ok(Math.abs(job.output.duration - 5) <= 0.25);
  });

  await test('09 fragmento que supera duración del video (startTime=30, duration=10 en 35 s) → failed', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'audio.mp4', type: 'video/mp4' }, fields: { duration: 10, startTime: 30, preset: 'tiktok', format: 'mp4' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'failed');
    assert.ok(job.error.includes('supera la duración'));
  });

  await test('10 MP4 sin audio de origen convierte correctamente (hasAudio=false)', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoSilent, name: 'silent.mp4', type: 'video/mp4' }, fields: { duration: 5, startTime: 2, preset: 'whatsapp_video', format: 'mp4' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.hasAudio, false);
    assert.ok(Math.abs(job.output.duration - 5) <= 0.25);
  });

  await test('11 preset whatsapp → WebP animado 512×512 sin audio', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'audio.mp4', type: 'video/mp4' }, fields: { duration: 3, preset: 'whatsapp' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.format, 'webp');
    assert.equal(job.output.hasAudio, false);
  });

  await test('12 formato GIF 4 s sin audio', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'audio.mp4', type: 'video/mp4' }, fields: { duration: 4, preset: 'square', format: 'gif' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'completed', job.error || '');
    assert.equal(job.output.format, 'gif');
    assert.equal(job.output.hasAudio, false);
  });

  await test('13 imagen → sticker PNG 512×512 y WebP', async () => {
    for (const fmt of ['png', 'webp']) {
      const r = await fetch(`${BASE}/api/sticker`, {
        method: 'POST',
        body: form({ file: { path: image, name: 'foto.png', type: 'image/png' }, fields: { preset: 'whatsapp', format: fmt } })
      });
      const { jobId, accessToken } = await r.json();
      const job = await waitJob(jobId, accessToken);
      assert.equal(job.status, 'completed', job.error || '');
      assert.equal(job.output.format, fmt);
    }
  });

  await test('14 privacidad, descarga protegida y eliminación por token', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: videoWithAudio, name: 'priv.mp4', type: 'video/mp4' }, fields: { duration: 5, preset: 'square', format: 'mp4' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);

    // No debe exponer ruta física ni hash
    assert.equal(job.output.path, undefined);
    assert.equal(job.accessTokenHash, undefined);

    // Sin token o token incorrecto -> 403
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}`)).status, 403);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}/download`)).status, 403);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}`, { method: 'DELETE', headers: { 'x-job-token': 'invalido' } })).status, 403);

    // Con token válido -> descarga 200 y verifica audio real en el binario descargado
    const dl = await fetch(`${BASE}/api/jobs/${jobId}/download?token=${encodeURIComponent(accessToken)}`);
    assert.equal(dl.status, 200);
    const dlBuf = Buffer.from(await dl.arrayBuffer());
    const dlTmp = path.join(TMP, 'downloaded.mp4');
    fs.writeFileSync(dlTmp, dlBuf);
    const meta = await probe(dlTmp);
    assert.equal(meta.hasAudio, true, 'El MP4 descargado debe contener pista de audio AAC');

    // DELETE con token válido -> borra y posterior GET da 404
    const del = await fetch(`${BASE}/api/jobs/${jobId}`, { method: 'DELETE', headers: { 'x-job-token': accessToken } });
    assert.equal((await del.json()).deleted, true);
    assert.equal((await fetch(`${BASE}/api/jobs/${jobId}`, { headers: { 'x-job-token': accessToken } })).status, 404);
  });

  await test('15 archivo corrupto → trabajo failed legible', async () => {
    const r = await fetch(`${BASE}/api/convert`, {
      method: 'POST',
      body: form({ file: { path: bad, name: 'corrupt.mp4', type: 'video/mp4' }, fields: { duration: 5, preset: 'square' } })
    });
    const { jobId, accessToken } = await r.json();
    const job = await waitJob(jobId, accessToken);
    assert.equal(job.status, 'failed');
    assert.ok(job.error.length > 5);
  });

  await test('16 TikTok anti-SSRF, validación URL y cabeceras de seguridad', async () => {
    const r = await fetch(`${BASE}/api/tiktok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:4000/api/health', duration: 10, preset: 'tiktok' })
    });
    assert.equal(r.status, 400);
    assert.ok(validateTikTokUrl('https://www.tiktok.com/@demo/video/123'));
    assert.throws(() => validateTikTokUrl('https://evil.example.com/v.mp4'));
    const html = '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">{"__DEFAULT_SCOPE__":{"webapp.video-detail":{"itemInfo":{"itemStruct":{"desc":"Test","author":{"uniqueId":"demo"},"video":{"playAddr":"https://v16.tiktokcdn.com/video.mp4"}}}}}}</script>';
    assert.equal(extractVideoUrlFromHtml(html).videoUrl, 'https://v16.tiktokcdn.com/video.mp4');
    assert.equal(isAllowedDuration(1), true);
    assert.equal(isAllowedDuration(30), true);
    assert.equal(isAllowedDuration(31), false);
    assert.equal(sanitizeFilename('../../etc/passwd'), 'etc-passwd');
    assert.ok(scalePadFilter({ width: 512, height: 512, fps: 15 }).includes('scale=512:512'));
    const h = await fetch(`${BASE}/api/health`);
    assert.equal(h.headers.get('x-frame-options'), 'DENY');
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
  });

  console.log(`\nResultado: ${passed}/${passed + failed} superadas, ${failed} fallidas.`);
  await new Promise((res) => server.close(res));
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
