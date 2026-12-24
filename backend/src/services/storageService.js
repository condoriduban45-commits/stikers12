'use strict';
/**
 * Abstracción de almacenamiento compatible con S3 (Backblaze B2 / Cloudflare R2):
 * - Producción cuando R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY
 *   están configurados (mantiene nombres R2_* por compatibilidad con el proyecto).
 * - Desarrollo local (disco local OUTPUT_DIR) en caso contrario.
 */
const fs = require('fs');
const path = require('path');

let s3Client = null;
let S3Commands = null;

function isR2Configured() {
  return Boolean(
    process.env.R2_ENDPOINT &&
    process.env.R2_BUCKET &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  );
}

function getStorageDriver() {
  return isR2Configured() ? 'r2' : 'local';
}

function resolveS3Region(endpoint) {
  if (process.env.R2_REGION) return process.env.R2_REGION.trim();
  if (process.env.S3_REGION) return process.env.S3_REGION.trim();
  const match = String(endpoint || '').match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  return match ? match[1] : 'auto';
}

function getS3Client() {
  if (s3Client) return s3Client;
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  S3Commands = { PutObjectCommand, GetObjectCommand, DeleteObjectCommand, getSignedUrl };

  const endpoint = String(process.env.R2_ENDPOINT || '').trim();
  const isB2 = /backblazeb2\.com/i.test(endpoint);
  const region = resolveS3Region(endpoint);

  s3Client = new S3Client({
    region,
    endpoint,
    forcePathStyle: isB2,
    ...(isB2
      ? {
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED'
        }
      : {}),
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
    }
  });
  return s3Client;
}

const MIME_MAP = {
  mp4: 'video/mp4',
  webp: 'image/webp',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  gif: 'image/gif',
  png: 'image/png'
};

async function saveOutput({ localPath, key, format, outputDir }) {
  if (isR2Configured()) {
    const client = getS3Client();
    const { PutObjectCommand } = S3Commands;
    const size = fs.statSync(localPath).size;
    const body = fs.createReadStream(localPath);
    await client.send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET,
      Key: key,
      Body: body,
      ContentLength: size,
      ContentType: MIME_MAP[format] || 'application/octet-stream'
    }));
    // En Render (disco efímero) borramos el archivo local inmediatamente tras subir.
    if (fs.existsSync(localPath)) {
      try { fs.unlinkSync(localPath); } catch (_) {}
    }
    return { driver: 'r2', key };
  }

  const resolvedOut = path.resolve(outputDir);
  const resolvedLocal = path.resolve(localPath);
  if (!resolvedLocal.startsWith(resolvedOut + path.sep)) {
    throw new Error('Ruta de salida fuera de OUTPUT_DIR');
  }
  return { driver: 'local', key: path.basename(resolvedLocal) };
}

async function getDownloadTarget({ storage, fileName, outputDir }) {
  if (storage?.driver === 'r2' && isR2Configured()) {
    const client = getS3Client();
    const { GetObjectCommand, getSignedUrl } = S3Commands;
    const cmd = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET,
      Key: storage.key,
      ResponseContentDisposition: `attachment; filename="${fileName.replace(/"/g, '')}"`
    });
    const signedUrl = await getSignedUrl(client, cmd, { expiresIn: 900 });
    return { type: 'redirect', url: signedUrl };
  }

  const resolvedOut = path.resolve(outputDir);
  const resolvedFile = path.resolve(resolvedOut, path.basename(storage?.key || fileName));
  if (!resolvedFile.startsWith(resolvedOut + path.sep) || !fs.existsSync(resolvedFile)) {
    return null;
  }
  return { type: 'file', path: resolvedFile, fileName };
}

async function deleteOutput({ storage, outputDir }) {
  if (!storage) return;
  const keys = [storage.key, storage.audioKey].filter(Boolean);
  if (storage.driver === 'r2' && isR2Configured()) {
    const client = getS3Client();
    const { DeleteObjectCommand } = S3Commands;
    for (const k of keys) {
      try {
        await client.send(new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET,
          Key: k
        }));
      } catch (_) {}
    }
    return;
  }
  if (outputDir) {
    const resolvedOut = path.resolve(outputDir);
    for (const k of keys) {
      const resolvedFile = path.resolve(resolvedOut, path.basename(k));
      if (resolvedFile.startsWith(resolvedOut + path.sep) && fs.existsSync(resolvedFile)) {
        try { fs.unlinkSync(resolvedFile); } catch (_) {}
      }
    }
  }
}

module.exports = {
  isR2Configured,
  getStorageDriver,
  resolveS3Region,
  saveOutput,
  getDownloadTarget,
  deleteOutput
};
