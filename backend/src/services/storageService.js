'use strict';
/**
 * Abstracción de almacenamiento para resultados temporales:
 * - Producción (Cloudflare R2 vía S3 API) cuando R2_ENDPOINT, R2_BUCKET,
 *   R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY están configurados.
 * - Desarrollo local (disco local OUTPUT_DIR) en caso contrario.
 */
const fs = require('fs');
const path = require('path');

let r2Client = null;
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

function getR2Client() {
  if (r2Client) return r2Client;
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  S3Commands = { PutObjectCommand, GetObjectCommand, DeleteObjectCommand, getSignedUrl };
  r2Client = new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
    }
  });
  return r2Client;
}

const MIME_MAP = {
  mp4: 'video/mp4',
  webp: 'image/webp',
  gif: 'image/gif',
  png: 'image/png'
};

async function saveOutput({ localPath, key, format, outputDir }) {
  if (isR2Configured()) {
    const client = getR2Client();
    const { PutObjectCommand } = S3Commands;
    const body = fs.createReadStream(localPath);
    await client.send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET,
      Key: key,
      Body: body,
      ContentType: MIME_MAP[format] || 'application/octet-stream'
    }));
    // En Render (disco efímero) borramos el archivo local inmediatamente tras subir a R2.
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
    const client = getR2Client();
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
  if (storage.driver === 'r2' && isR2Configured()) {
    try {
      const client = getR2Client();
      const { DeleteObjectCommand } = S3Commands;
      await client.send(new DeleteObjectCommand({
        Bucket: process.env.R2_BUCKET,
        Key: storage.key
      }));
    } catch (_) {}
    return;
  }
  if (storage.key && outputDir) {
    const resolvedOut = path.resolve(outputDir);
    const resolvedFile = path.resolve(resolvedOut, path.basename(storage.key));
    if (resolvedFile.startsWith(resolvedOut + path.sep) && fs.existsSync(resolvedFile)) {
      try { fs.unlinkSync(resolvedFile); } catch (_) {}
    }
  }
}

module.exports = {
  isR2Configured,
  getStorageDriver,
  saveOutput,
  getDownloadTarget,
  deleteOutput
};
