import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Scissors,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX
} from 'lucide-react';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const QUICK_DURATIONS = [1, 3, 5, 8, 10];
const STORAGE_KEY = 'sticker_pro_my_jobs_v2';

async function api(path, options) {
  const res = await fetch(`${API}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.errors?.join(' ') || `HTTP ${res.status}`);
  return { res, data };
}

function loadSavedRefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => x?.id && x?.token).slice(0, 12) : [];
  } catch {
    return [];
  }
}

function saveRefs(refs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(refs.slice(0, 12)));
  } catch { /* sin almacenamiento */ }
}

export default function App() {
  const [sourceMode, setSourceMode] = useState('file'); // 'file' | 'tiktok'
  const [file, setFile] = useState(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [sourceDuration, setSourceDuration] = useState(null);
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [windowStart, setWindowStart] = useState(0); // Inicio de ventana de entrada (hasta 20 s)
  const [startTime, setStartTime] = useState(0);     // Inicio exacto del fragmento (<= 10 s)
  const [duration, setDuration] = useState(5);       // Duración del sticker (1..10 s)
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('idle');
  const [job, setJob] = useState(null);
  const [jobToken, setJobToken] = useState('');
  const [jobs, setJobs] = useState([]);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);

  const isImage = sourceMode === 'file' && file && file.type.startsWith('image/');

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const refreshJobs = useCallback(async () => {
    const refs = loadSavedRefs();
    if (refs.length === 0) {
      setJobs([]);
      return;
    }
    const results = await Promise.all(
      refs.map(async (ref) => {
        try {
          const { data } = await api(`/api/jobs/${ref.id}`, {
            headers: { 'x-job-token': ref.token }
          });
          return { ...data.job, _token: ref.token };
        } catch {
          return null;
        }
      })
    );
    const valid = results.filter(Boolean);
    saveRefs(valid.map((j) => ({ id: j.id, token: j._token })));
    setJobs(valid);
  }, []);

  useEffect(() => {
    api('/api/health').then(({ data }) => setHealth(data)).catch(() => setHealth({ ok: false }));
    refreshJobs();
  }, [refreshJobs]);

  function onSelectFile(selected) {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoPreviewUrl('');
    setFile(selected || null);
    setSourceDuration(null);
    setWindowStart(0);
    setStartTime(0);
    setError('');
    setJob(null);
    setJobToken('');
    setStatus('idle');
    if (selected && selected.type.startsWith('video/')) {
      const url = URL.createObjectURL(selected);
      setVideoPreviewUrl(url);
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          setSourceDuration(v.duration);
        }
      };
      v.src = url;
    }
  }

  async function pollJob(jobId, token) {
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const { data } = await api(`/api/jobs/${jobId}`, {
        headers: { 'x-job-token': token }
      });
      setJob(data.job);
      setStatus(data.job.status);
      if (data.job.status === 'completed' || data.job.status === 'failed') {
        refreshJobs();
        return data.job;
      }
    }
    throw new Error('Tiempo de espera agotado consultando el trabajo.');
  }

  async function onConvert() {
    setError('');
    setJob(null);
    setJobToken('');
    setCopied(false);

    if (sourceMode === 'file' && !file) {
      setError('Seleccione primero un video MP4 o una imagen.');
      return;
    }
    if (sourceMode === 'tiktok' && !tiktokUrl.trim()) {
      setError('Pegue un enlace público válido de TikTok (tiktok.com o vm.tiktok.com).');
      return;
    }

    const durNum = Number(duration);
    const startNum = Number(startTime || 0);
    if (!isImage) {
      if (!Number.isFinite(durNum) || durNum < 1 || durNum > 10) {
        setError('El sticker oficial de WhatsApp debe durar entre 1 y 10 segundos.');
        return;
      }
      if (!Number.isFinite(startNum) || startNum < 0) {
        setError('El tiempo de inicio debe ser 0 o mayor.');
        return;
      }
      if (sourceDuration != null && startNum + durNum > sourceDuration + 0.05) {
        setError(`El fragmento (${startNum} s a ${(startNum + durNum).toFixed(1)} s) supera la duración del video (${sourceDuration.toFixed(1)} s).`);
        return;
      }
    }

    setBusy(true);
    try {
      let resData;
      if (sourceMode === 'tiktok') {
        const { res, data } = await api('/api/tiktok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: tiktokUrl.trim(), format: 'webp', duration: durNum, startTime: startNum })
        });
        if (res.status !== 202) throw new Error('Respuesta inesperada del servidor.');
        resData = data;
      } else {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('preset', 'whatsapp');
        fd.append('format', 'webp');
        if (!isImage) {
          fd.append('duration', String(durNum));
          fd.append('startTime', String(startNum));
        }
        const { res, data } = await api(isImage ? '/api/sticker' : '/api/convert', { method: 'POST', body: fd });
        if (res.status !== 202) throw new Error('Respuesta inesperada del servidor.');
        resData = data;
      }
      const nextRefs = [{ id: resData.jobId, token: resData.accessToken }, ...loadSavedRefs().filter((x) => x.id !== resData.jobId)];
      saveRefs(nextRefs);
      setJobToken(resData.accessToken);
      setStatus('queued');
      const finished = await pollJob(resData.jobId, resData.accessToken);
      if (finished.status === 'failed') setError(finished.error || 'La conversión falló.');
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteJob(id, token) {
    try {
      await api(`/api/jobs/${id}`, {
        method: 'DELETE',
        headers: { 'x-job-token': token }
      });
      saveRefs(loadSavedRefs().filter((x) => x.id !== id));
      if (job?.id === id) {
        setJob(null);
        setJobToken('');
      }
      refreshJobs();
    } catch (e) {
      setError(e.message);
    }
  }

  const maxWindowStart = sourceDuration != null ? Math.max(0, Math.floor(sourceDuration - 1)) : 60;
  const windowEnd = sourceDuration != null ? Math.min(sourceDuration, windowStart + 20) : windowStart + 20;
  const maxFragmentStart = Math.max(windowStart, Math.floor(windowEnd - duration));

  const canConvert = sourceMode === 'file' ? Boolean(file) : Boolean(tiktokUrl.trim());
  const webpHref = job?.output?.downloadUrl && jobToken
    ? `${API}${job.output.downloadUrl}?token=${encodeURIComponent(jobToken)}`
    : '';
  const opusHref = job?.output?.audio?.downloadUrl && jobToken
    ? `${API}${job.output.audio.downloadUrl}?token=${encodeURIComponent(jobToken)}`
    : '';
  const packHref = job?.output?.packUrl && jobToken
    ? `${API}${job.output.packUrl}?token=${encodeURIComponent(jobToken)}`
    : '';
  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function onShareFiles() {
    if (!webpHref || !canWebShare) return;
    try {
      const files = [];
      const wRes = await fetch(webpHref);
      const wBlob = await wRes.blob();
      files.push(new File([wBlob], job.output.file || 'sticker.webp', { type: 'image/webp' }));
      if (opusHref) {
        const aRes = await fetch(opusHref);
        const aBlob = await aRes.blob();
        files.push(new File([aBlob], job.output.audio?.file || 'sound.opus', { type: 'audio/ogg' }));
      }
      if (navigator.canShare && !navigator.canShare({ files })) {
        await navigator.share({ title: 'Sticker WhatsApp', url: webpHref });
      } else {
        await navigator.share({ title: 'Sticker WhatsApp + Audio Opus', files });
      }
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e.message || 'No se pudo compartir desde este navegador.');
    }
  }

  async function onCopyImportCode() {
    if (!packHref) return;
    await navigator.clipboard?.writeText(packHref).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <main className="wrap">
      <header>
        <h1 className="title-row">
          <Sparkles className="icon-accent" size={30} aria-hidden="true" />
          <span>Stikers12 · <span className="grad">WhatsApp Stickers con Sonido</span></span>
        </h1>
        <p>Importa un video MP4 o enlace de TikTok (ventana de hasta <strong>20 s</strong>), elige un fragmento de hasta <strong>10 s</strong> y genera un sticker oficial <strong>WebP 512×512</strong> (&le; 500 KB) con audio <strong>Ogg Opus</strong> (&le; 256 KB).</p>
        <p className="health" data-ok={health?.ok === true}>
          <Activity size={16} aria-hidden="true" />
          <span>
            {health == null
              ? 'Comprobando backend…'
              : health.ok
                ? `Backend y FFmpeg activos (${health.storageDriver === 'r2' ? 'Backblaze B2' : 'local'} · ${health.dbDriver === 'postgres' ? 'Neon' : 'memoria'})`
                : 'Backend sin conexión: ejecute start.cmd o verifique el servidor'}
          </span>
        </p>
      </header>

      <section className="card">
        <div className="tabs" role="tablist" aria-label="Origen del contenido">
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'file'}
            className={`tab ${sourceMode === 'file' ? 'active' : ''}`}
            onClick={() => { setSourceMode('file'); setError(''); }}
          >
            <Upload size={16} aria-hidden="true" /> Video / Imagen local
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'tiktok'}
            className={`tab ${sourceMode === 'tiktok' ? 'active' : ''}`}
            onClick={() => { setSourceMode('tiktok'); setError(''); }}
          >
            <Link2 size={16} aria-hidden="true" /> Enlace de TikTok
          </button>
        </div>

        {sourceMode === 'file' ? (
          <>
            <label className={`drop ${file ? 'has' : ''}`} onClick={() => inputRef.current?.click()}>
              <input
                ref={inputRef}
                type="file"
                accept="video/*,image/*"
                hidden
                onChange={(e) => onSelectFile(e.target.files[0] || null)}
              />
              {isImage ? <ImageIcon size={28} className="icon-accent2" aria-hidden="true" /> : <Film size={28} className="icon-accent2" aria-hidden="true" />}
              {file ? (
                <>
                  <strong>{file.name}</strong>
                  <span>
                    {(file.size / 1048576).toFixed(2)} MiB
                    {sourceDuration != null ? ` · ${sourceDuration.toFixed(1)} s` : ''}
                    {' · toque para cambiar'}
                  </span>
                </>
              ) : (
                <>
                  <strong>1. Arrastre un video MP4 o imagen, o toque para elegir</strong>
                  <span>MP4, MOV, WEBM, MKV, PNG, JPG, WEBP · máx. 100 MiB</span>
                </>
              )}
            </label>

            {videoPreviewUrl && (
              <div className="source-preview">
                <span className="field-label"><Film size={15} aria-hidden="true" /> 2. Previsualización del video original</span>
                <video src={videoPreviewUrl} controls playsInline />
              </div>
            )}
          </>
        ) : (
          <div className="tiktok-box">
            <label htmlFor="tiktok-url" className="field-label">
              <Link2 size={16} aria-hidden="true" /> 1. URL pública de TikTok
            </label>
            <input
              id="tiktok-url"
              type="url"
              className="url-input"
              placeholder="https://www.tiktok.com/@usuario/video/7123456789012345678"
              value={tiktokUrl}
              onChange={(e) => { setTiktokUrl(e.target.value); setError(''); }}
            />
            <small>Soporta enlaces completos y cortos (<code>vm.tiktok.com</code>, <code>vt.tiktok.com</code>). Si el video tiene bloqueo anti-bot, descárguelo y súbalo en Archivo local.</small>
          </div>
        )}

        {!isImage && (
          <>
            <fieldset>
              <legend><Clock size={15} aria-hidden="true" /> 3. Ventana de entrada (hasta 20 s)</legend>
              <div className="trim-grid">
                <label className="trim-field">
                  <span>Inicio de ventana (s)</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    max={maxWindowStart}
                    value={windowStart}
                    onChange={(e) => {
                      const w = Math.max(0, Math.min(maxWindowStart, Number(e.target.value) || 0));
                      setWindowStart(w);
                      if (startTime < w) setStartTime(w);
                    }}
                  />
                </label>
                <div className="trim-field">
                  <span>Rango disponible para recortar</span>
                  <strong className="range-pill">{windowStart.toFixed(1)} s → {windowEnd.toFixed(1)} s (máx. 20 s)</strong>
                </div>
              </div>
            </fieldset>

            <fieldset>
              <legend><Scissors size={15} aria-hidden="true" /> 4. Fragmento del sticker oficial (máx. 10 s)</legend>
              <div className="trim-grid">
                <label className="trim-field">
                  <span>Inicio del sticker (s)</span>
                  <input
                    type="number"
                    min={windowStart}
                    max={maxFragmentStart}
                    step="0.5"
                    value={startTime}
                    onChange={(e) => setStartTime(Math.max(windowStart, Number(e.target.value) || 0))}
                  />
                </label>
                <label className="trim-field">
                  <span>Duración oficial (1–10 s): <strong>{duration} s</strong></span>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    step="1"
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                  />
                </label>
              </div>
              <div className="chips">
                {QUICK_DURATIONS.map((d) => (
                  <button key={d} type="button" className={duration === d ? 'active' : ''} onClick={() => setDuration(d)}>{d} s</button>
                ))}
              </div>
              <small>Sticker seleccionado: <strong>{Number(startTime).toFixed(1)} s → {(Number(startTime) + Number(duration)).toFixed(1)} s</strong>. Especificación WhatsApp: WebP 512×512 (&le; 500 KB) + Opus (&le; 256 KB).</small>
            </fieldset>
          </>
        )}

        <button className="cta" onClick={onConvert} disabled={busy || !canConvert}>
          {busy ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Sparkles size={18} aria-hidden="true" />}
          <span>{busy ? `Generando sticker y audio… (${status})` : 'Generar Sticker WhatsApp con Sonido'}</span>
        </button>

        {error && (
          <p className="error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        {job?.status === 'completed' && job.output && (
          <div className="result">
            <h3 className="result-title">
              <CheckCircle2 size={18} className="icon-ok" aria-hidden="true" />
              <span>Sticker oficial listo — {job.output.file}</span>
            </h3>
            <p className="meta-row">
              <span>512×512 WebP {job.output.animated ? 'animado' : 'estático'} · {job.output.duration != null ? `${job.output.duration} s` : 'estático'} · {(job.output.sizeBytes / 1024).toFixed(1)} KiB</span>
              <span className="audio-pill">
                {job.output.hasAudio ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
                {job.output.hasAudio && job.output.audio
                  ? `Opus ${(job.output.audio.sizeBytes / 1024).toFixed(1)} KiB`
                  : 'Sin audio'}
              </span>
            </p>

            <div className="sticker-result-grid">
              <div className="preview-media">
                <img src={webpHref} alt={job.output.file} />
              </div>
              <div className="result-actions">
                {opusHref && (
                  <div className="audio-player-box">
                    <span className="field-label"><Volume2 size={15} aria-hidden="true" /> Escuchar audio Opus</span>
                    <audio src={opusHref} controls />
                  </div>
                )}

                <div className="btn-row">
                  <a className="download" href={webpHref} download>
                    <Download size={16} aria-hidden="true" />
                    <span>Descargar WebP</span>
                  </a>
                  {opusHref && (
                    <a className="download secondary" href={opusHref} download>
                      <Volume2 size={16} aria-hidden="true" />
                      <span>Descargar Opus</span>
                    </a>
                  )}
                  {packHref && (
                    <a className="download secondary" href={packHref} download={`${job.output.file}.pack.json`}>
                      <Download size={16} aria-hidden="true" />
                      <span>Descargar Paquete JSON</span>
                    </a>
                  )}
                </div>

                <div className="wa-box">
                  <p className="wa-note">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span><strong>Limitación de WhatsApp Web/Móvil:</strong> WhatsApp no permite importar paquetes de stickers con sonido directamente desde una página web (requiere una app nativa). Desde aquí puedes descargar los archivos oficiales o compartirlos desde Chrome Android:</span>
                  </p>
                  <div className="btn-row">
                    {canWebShare && (
                      <button type="button" className="cta small-cta" onClick={onShareFiles}>
                        <Share2 size={16} aria-hidden="true" />
                        <span>Compartir archivos (Móvil)</span>
                      </button>
                    )}
                    <button type="button" className="ghost" onClick={onCopyImportCode}>
                      {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      <span>{copied ? 'Enlace de paquete copiado' : 'Copiar enlace del paquete'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Mis stickers recientes</h2>
        {jobs.length === 0 ? <p className="muted">Tus stickers privados aparecerán aquí (guardados solo en este navegador).</p> : (
          <ul className="jobs">
            {jobs.slice(0, 8).map((j) => (
              <li key={j.id}>
                <span className={`badge ${j.status}`}>{j.status}</span>
                <span className="job-name">{j.input.originalName} · {j.input.startTime ?? 0}s+{j.input.duration ?? 'img'}s · WebP{j.output?.hasAudio ? '+Opus' : ''}</span>
                <span className="muted">{new Date(j.createdAt).toLocaleTimeString()}</span>
                <button type="button" className="icon-btn" title="Eliminar trabajo" aria-label="Eliminar trabajo" onClick={() => onDeleteJob(j.id, j._token)}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="ghost" onClick={refreshJobs}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Actualizar lista</span>
        </button>
      </section>
      <footer>Stikers12 · WebP 512×512 (&le;500 KB) + Ogg Opus (&le;256 KB) · Neon + Backblaze B2</footer>
    </main>
  );
}
