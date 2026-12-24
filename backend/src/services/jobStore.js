'use strict';
/**
 * Persistencia de trabajos con soporte dual:
 * - Neon PostgreSQL cuando DATABASE_URL está definida (producción en Render).
 * - Memoria (Map) durante desarrollo local.
 * Cada trabajo incluye un token de acceso (hash SHA-256) para garantizar privacidad.
 */
const crypto = require('crypto');

const MAX_JOBS = Number(process.env.MAX_JOBS || 200);
const memoryJobs = new Map();
let pgPool = null;
let pgReady = false;

function isPostgresConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function getDbDriver() {
  return isPostgresConfigured() ? 'postgres' : 'memory';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function verifyToken(job, rawToken) {
  if (!job?.accessTokenHash || !rawToken) return false;
  const candidate = hashToken(rawToken);
  const a = Buffer.from(job.accessTokenHash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function ensurePg() {
  if (pgReady && pgPool) return pgPool;
  const { Pool } = require('pg');
  const useSsl = !/localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL);
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 5
  });
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS sticker_jobs (
      id TEXT PRIMARY KEY,
      access_token_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      payload JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sticker_jobs_created_at ON sticker_jobs (created_at);
  `);
  pgReady = true;
  return pgPool;
}

function pruneMemoryJobs(onEvict) {
  if (memoryJobs.size <= MAX_JOBS) return;
  const sorted = [...memoryJobs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const toRemove = sorted.length - MAX_JOBS;
  for (let i = 0; i < toRemove; i++) {
    const old = sorted[i];
    if (onEvict) onEvict(old);
    memoryJobs.delete(old.id);
  }
}

async function saveJob(job, { onEvict } = {}) {
  if (isPostgresConfigured()) {
    const pool = await ensurePg();
    await pool.query(
      `INSERT INTO sticker_jobs (id, access_token_hash, status, created_at, updated_at, payload)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at,
         payload = EXCLUDED.payload`,
      [job.id, job.accessTokenHash, job.status, job.createdAt, job.updatedAt, JSON.stringify(job)]
    );
    return job;
  }
  memoryJobs.set(job.id, job);
  pruneMemoryJobs(onEvict);
  return job;
}

async function getJobById(id) {
  if (isPostgresConfigured()) {
    const pool = await ensurePg();
    const res = await pool.query('SELECT payload FROM sticker_jobs WHERE id = $1', [id]);
    return res.rows[0]?.payload || null;
  }
  return memoryJobs.get(id) || null;
}

async function deleteJobById(id) {
  if (isPostgresConfigured()) {
    const pool = await ensurePg();
    await pool.query('DELETE FROM sticker_jobs WHERE id = $1', [id]);
    return;
  }
  memoryJobs.delete(id);
}

async function deleteExpiredJobs(cutoffIso) {
  if (isPostgresConfigured()) {
    const pool = await ensurePg();
    const res = await pool.query('DELETE FROM sticker_jobs WHERE updated_at < $1 RETURNING payload', [cutoffIso]);
    return res.rows.map((r) => r.payload);
  }
  const removed = [];
  for (const [id, job] of memoryJobs.entries()) {
    if (job.updatedAt < cutoffIso) {
      removed.push(job);
      memoryJobs.delete(id);
    }
  }
  return removed;
}

module.exports = {
  isPostgresConfigured,
  getDbDriver,
  hashToken,
  verifyToken,
  saveJob,
  getJobById,
  deleteJobById,
  deleteExpiredJobs,
  memoryJobs
};
