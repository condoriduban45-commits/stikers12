import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileOutput,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX
} from 'lucide-react';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const QUICK_DURATIONS = [5, 10, 15, 20, 30];
const STORAGE_KEY = 'sticker_pro_my_jobs_v1';
const PRESETS = [
  { id: 'whatsapp', label: 'WhatsApp · Sticker WebP 512×512', format: 'webp', note: 'WhatsApp exige <= 500 KiB y recomienda <= 3 s para stickers animados WebP.' },
  { id: 'whatsapp_video', label: 'WhatsApp / Estado · MP4 720×720', format: 'mp4' },
  { id: 'tiktok', label: 'TikTok · MP4 vertical 720×1280', format: 'mp4' },
  { id: 'instagram', label: 'Instagram / Reels · MP4 720×1280', format: 'mp4' },
  { id: 'square', label: 'Cuadrado · MP4 512×512', format: 'mp4' }
];
const FORMATS = ['webp', 'mp4', 'gif', 'png'];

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
  const [sourceDuration, setSourceDuration] = useState(null);
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [startTime, setStartTime] = useState(0);
  const [duration, setDuration] = useState(10);
  const [presetId, setPresetId] = useState('tiktok');
  const [format, setFormat] = useState('mp4');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('idle');
  const [job, setJob] = useState(null);
  const [jobToken, setJobToken] = useState('');
  const [jobs, setJobs] = useState([]);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  const isImage = sourceMode === 'file' && file && file.type.startsWith('image/');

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
    setFile(selected || null);
    setSourceDuration(null);
    setStartTime(0);
    setError('');
    setJob(null);
    setJobToken('');
    setStatus('idle');
    if (selected && selected.type.startsWith('video/')) {
      const url = URL.createObjectURL(selected);
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          setSourceDuration(v.duration);
        }
        URL.revokeObjectURL(url);
      };
      v.onerror = () => URL.revokeObjectURL(url);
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

    if (sourceMode === 'file' && !file) {
      setError('Seleccione primero un video o una imagen.');
      return;
    }
    if (sourceMode === 'tiktok' && !tiktokUrl.trim()) {
      setError('Pegue un enlace válido de TikTok (tiktok.com o vm.tiktok.com).');
      return;
    }

    const durNum = Number(duration);
    const startNum = Number(startTime || 0);
    if (!isImage) {
      if (!Number.isFinite(durNum) || durNum < 1 || durNum > 30) {
        setError('La duración debe estar entre 1 y 30 segundos.');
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
          body: JSON.stringify({ url: tiktokUrl.trim(), preset: presetId, format, duration: durNum, startTime: startNum })
        });
        if (res.status !== 202) throw new Error('Respuesta inesperada del servidor.');
        resData = data;
      } else {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('preset', presetId);
        fd.append('format', format);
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

  const canConvert = sourceMode === 'file' ? Boolean(file) : Boolean(tiktokUrl.trim());
  const downloadHref = job?.output?.downloadUrl && jobToken
    ? `${API}${job.output.downloadUrl}?token=${encodeURIComponent(jobToken)}`
    : '';

  return (
    <main className="wrap">
      <header>
        <h1 className="title-row">
          <Sparkles className="icon-accent" size={30} aria-hidden="true" />
          <span>TikTok / WhatsApp <span className="grad">Sticker Pro</span></span>
        </h1>
        <p>Convierte videos locales, imágenes o enlaces públicos de TikTok en stickers y clips de <strong>1 a 30 segundos</strong> conservando el audio AAC en MP4 mediante FFmpeg.</p>
        <p className="health" data-ok={health?.ok === true}>
          <Activity size={16} aria-hidden="true" />
          <span>
            {health == null
              ? 'Comprobando backend…'
              : health.ok
                ? `Backend y FFmpeg activos (${health.storageDriver === 'r2' ? 'R2' : 'local'} · ${health.dbDriver === 'postgres' ? 'Neon' : 'memoria'})`
                : 'Backend sin conexión: ejecute start.cmd o scripts/iniciar.ps1'}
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
            <Upload size={16} aria-hidden="true" /> Archivo local
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'tiktok'}
            className={`tab ${sourceMode === 'tiktok' ? 'active' : ''}`}
            onClick={() => { setSourceMode('tiktok'); setError(''); if (format === 'png') setFormat('mp4'); }}
          >
            <Link2 size={16} aria-hidden="true" /> Enlace de TikTok
          </button>
        </div>

        {sourceMode === 'file' ? (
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
                <strong>Arrastre un video o imagen, o toque para elegir</strong>
                <span>MP4, MOV, WEBM, MKV, PNG, JPG, WEBP · máx. 100 MiB</span>
              </>
            )}
          </label>
        ) : (
          <div className="tiktok-box">
            <label htmlFor="tiktok-url" className="field-label">
              <Link2 size={16} aria-hidden="true" /> URL pública de TikTok
            </label>
            <input
              id="tiktok-url"
              type="url"
              className="url-input"
              placeholder="https://www.tiktok.com/@usuario/video/7123456789012345678"
              value={tiktokUrl}
              onChange={(e) => { setTiktokUrl(e.target.value); setError(''); }}
            />
            <small>Soporta enlaces completos y cortos (<code>vm.tiktok.com</code>, <code>vt.tiktok.com</code>). Si el video es privado o tiene bloqueo anti-bot, descárguelo y súbalo en la pestaña Archivo local.</small>
          </div>
        )}

        <fieldset>
          <legend><Clock size={15} aria-hidden="true" /> Recorte: inicio y duración (1 a 30 s) {isImage ? '(solo videos)' : ''}</legend>
          <div className="trim-grid">
            <label className="trim-field">
              <span>Inicio (segundos)</span>
              <input
                type="number"
                min="0"
                step="0.5"
                max={sourceDuration != null ? Math.max(0, Math.floor(sourceDuration - 1)) : undefined}
                disabled={!!isImage}
                value={startTime}
                onChange={(e) => setStartTime(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
            <label className="trim-field">
              <span>Duración (1–30 s): <strong>{duration} s</strong></span>
              <input
                type="range"
                min="1"
                max="30"
                step="1"
                disabled={!!isImage}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="chips">
            {QUICK_DURATIONS.map((d) => (
              <button key={d} type="button" disabled={!!isImage} className={duration === d ? 'active' : ''} onClick={() => setDuration(d)}>{d} s</button>
            ))}
          </div>
          {!isImage && sourceDuration != null && (
            <small>Fragmento seleccionado: {Number(startTime).toFixed(1)} s → {(Number(startTime) + Number(duration)).toFixed(1)} s de {sourceDuration.toFixed(1)} s disponibles.</small>
          )}
        </fieldset>

        <fieldset>
          <legend><Sliders size={15} aria-hidden="true" /> Destino / preset</legend>
          <select value={presetId} onChange={(e) => { setPresetId(e.target.value); const p = PRESETS.find((x) => x.id === e.target.value); setFormat(p.format); }}>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {preset.note && <small>{preset.note}</small>}
        </fieldset>

        <fieldset>
          <legend><FileOutput size={15} aria-hidden="true" /> Formato de salida</legend>
          <div className="chips">
            {FORMATS.filter((f) => sourceMode === 'file' || f !== 'png').map((f) => (
              <button key={f} type="button" className={format === f ? 'active' : ''} onClick={() => setFormat(f)}>{f.toUpperCase()}</button>
            ))}
          </div>
          <small><b>MP4</b> conserva el audio original en AAC cuando existe. <b>WEBP</b> y <b>GIF</b> no admiten audio. <b>PNG</b> solo aplica a imágenes.</small>
        </fieldset>

        <button className="cta" onClick={onConvert} disabled={busy || !canConvert}>
          {busy ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Scissors size={18} aria-hidden="true" />}
          <span>{busy ? `Procesando… (${status})` : 'Convertir con FFmpeg'}</span>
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
              <span>Listo — {job.output.file}</span>
            </h3>
            <p className="meta-row">
              <span>{job.output.width}×{job.output.height} · {job.output.duration != null ? `${job.output.duration.toFixed(2)} s` : 'estático'} · {(job.output.sizeBytes / 1024).toFixed(1)} KiB</span>
              {job.output.format === 'mp4' && (
                <span className="audio-pill">
                  {job.output.hasAudio ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
                  {job.output.hasAudio ? 'Audio AAC' : 'Sin audio'}
                </span>
              )}
            </p>
            {job.warning && <p className="warning">{job.warning}</p>}
            <div className="preview-media">
              {job.output.format === 'mp4' ? (
                <video src={downloadHref} controls loop playsInline />
              ) : (
                <img src={downloadHref} alt={job.output.file} />
              )}
            </div>
            <a className="download" href={downloadHref} download>
              <Download size={16} aria-hidden="true" />
              <span>Descargar {job.output.format.toUpperCase()}</span>
            </a>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Mis trabajos recientes</h2>
        {jobs.length === 0 ? <p className="muted">Tus conversiones privadas aparecerán aquí (guardadas solo en este navegador).</p> : (
          <ul className="jobs">
            {jobs.slice(0, 8).map((j) => (
              <li key={j.id}>
                <span className={`badge ${j.status}`}>{j.status}</span>
                <span className="job-name">{j.input.originalName} → {j.input.preset} · {j.input.startTime ?? 0}s+{j.input.duration ?? 'img'}s · {j.input.format}</span>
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
      <footer>Backend: Express + FFmpeg · Frontend: React + Vite · Almacenamiento temporal privado</footer>
    </main>
  );
}
