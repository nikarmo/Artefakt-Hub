import crypto from 'node:crypto';
import path from 'node:path';
import type express from 'express';
import yauzl from 'yauzl';
import type { ArtifactZipEntry } from '../src/types/github.ts';
import {
  extractBasename,
  isInstallerFile,
  isSafeZipEntryPath,
  sanitizeExtractedFilename,
  sortZipEntries,
} from '../src/shared/zipRules.ts';

export const MAX_ZIP_BUFFER_BYTES = 150 * 1024 * 1024; // 150 MB compressed cap
export const MAX_UNCOMPRESSED_ENTRY_BYTES = 300 * 1024 * 1024; // 300 MB per extracted file
const MAX_ZIP_ENTRIES = 1000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_TOTAL_BYTES = 120 * 1024 * 1024; // 120 MB RAM cap
const MAX_CACHE_ITEMS = 6;

interface CachedZip {
  buffer: Buffer;
  zipFilename: string;
  expiresAt: number;
}

const globalZipStore = globalThis as typeof globalThis & {
  __artifactZipCache?: Map<string, CachedZip>;
};

const zipCache = (globalZipStore.__artifactZipCache ??= new Map());

export function getContentTypeForFile(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.apk':
      return 'application/vnd.android.package-archive';
    case '.aab':
      return 'application/octet-stream';
    case '.ipa':
      return 'application/octet-stream';
    case '.exe':
      return 'application/vnd.microsoft.portable-executable';
    case '.msi':
      return 'application/x-msi';
    case '.dmg':
      return 'application/x-apple-diskimage';
    case '.deb':
      return 'application/vnd.debian.binary-package';
    case '.rpm':
      return 'application/x-rpm';
    case '.zip':
      return 'application/zip';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.txt':
    case '.log':
    case '.md':
      return 'text/plain; charset=utf-8';
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    default:
      return 'application/octet-stream';
  }
}

export function buildZipCacheKey(
  token: string,
  owner: string,
  repo: string,
  artifactId: string,
): string {
  const tokenHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 16);
  return `${tokenHash}:${owner.toLowerCase()}/${repo.toLowerCase()}/${artifactId}`;
}

function evictExpiredCache(): void {
  const now = Date.now();
  for (const [key, entry] of zipCache.entries()) {
    if (entry.expiresAt <= now) {
      zipCache.delete(key);
    }
  }
}

function getCacheTotalBytes(): number {
  let total = 0;
  for (const entry of zipCache.values()) {
    total += entry.buffer.length;
  }
  return total;
}

export function getCachedZip(cacheKey: string): CachedZip | null {
  evictExpiredCache();
  const entry = zipCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    zipCache.delete(cacheKey);
    return null;
  }
  return entry;
}

export function putCachedZip(cacheKey: string, buffer: Buffer, zipFilename: string): void {
  evictExpiredCache();
  if (buffer.length > MAX_CACHE_TOTAL_BYTES) return;

  while (
    zipCache.size >= MAX_CACHE_ITEMS ||
    getCacheTotalBytes() + buffer.length > MAX_CACHE_TOTAL_BYTES
  ) {
    const oldestKey = zipCache.keys().next().value;
    if (!oldestKey) break;
    zipCache.delete(oldestKey);
  }

  zipCache.set(cacheKey, {
    buffer,
    zipFilename,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export async function readResponseToBoundedBuffer(
  response: Response,
  maxBytes = MAX_ZIP_BUFFER_BYTES,
): Promise<{ ok: true; buffer: Buffer } | { ok: false; tooLarge: boolean; error: string }> {
  const declaredLength = Number.parseInt(response.headers.get('content-length') || '', 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      ok: false,
      tooLarge: true,
      error: `Archiwum przekracza limit ${Math.round(maxBytes / (1024 * 1024))} MB do automatycznego rozpakowania.`,
    };
  }

  if (!response.body) {
    return { ok: false, tooLarge: false, error: 'Brak strumienia danych z GitHub.' };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          tooLarge: true,
          error: `Archiwum przekracza limit ${Math.round(maxBytes / (1024 * 1024))} MB do automatycznego rozpakowania.`,
        };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, tooLarge: false, error: 'Przerwano pobieranie archiwum z GitHub.' };
  }

  return { ok: true, buffer: Buffer.concat(chunks) };
}

export function inspectZipBuffer(buffer: Buffer): Promise<{
  entries: ArtifactZipEntry[];
  truncated: boolean;
}> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(err || new Error('Nieprawidłowy plik ZIP'));
        return;
      }

      const entries: ArtifactZipEntry[] = [];
      let truncated = false;

      zipfile.on('entry', (entry: yauzl.Entry) => {
        // Skip directory entries
        if (entry.fileName.endsWith('/')) {
          zipfile.readEntry();
          return;
        }

        if (entries.length >= MAX_ZIP_ENTRIES) {
          truncated = true;
          zipfile.close();
          resolve({ entries: sortZipEntries(entries), truncated });
          return;
        }

        if (isSafeZipEntryPath(entry.fileName)) {
          const fileName = extractBasename(entry.fileName);
          entries.push({
            path: entry.fileName,
            fileName,
            uncompressedSize: entry.uncompressedSize,
            compressedSize: entry.compressedSize,
            isInstaller: isInstallerFile(fileName),
          });
        }

        zipfile.readEntry();
      });

      zipfile.on('end', () => {
        sortZipEntries(entries);
        resolve({ entries, truncated });
      });

      zipfile.on('error', (zipErr) => {
        reject(zipErr);
      });

      zipfile.readEntry();
    });
  });
}

export function streamZipEntryToResponse(
  buffer: Buffer,
  targetEntryPath: string,
  res: express.Response,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  return new Promise((resolve) => {
    if (!isSafeZipEntryPath(targetEntryPath)) {
      resolve({ ok: false, status: 400, error: 'Nieprawidłowa ścieżka pliku w archiwum.' });
      return;
    }

    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        resolve({ ok: false, status: 500, error: 'Nie udało się odczytać archiwum ZIP.' });
        return;
      }

      let found = false;

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== targetEntryPath) {
          zipfile.readEntry();
          return;
        }

        found = true;
        if (entry.uncompressedSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
          zipfile.close();
          resolve({
            ok: false,
            status: 413,
            error: 'Rozpakowany plik przekracza dozwolony limit rozmiaru (300 MB).',
          });
          return;
        }

        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            zipfile.close();
            resolve({
              ok: false,
              status: 500,
              error: 'Nie udało się rozpakować pliku z archiwum.',
            });
            return;
          }

          const safeName = sanitizeExtractedFilename(entry.fileName);
          const contentType = getContentTypeForFile(safeName);

          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
          res.setHeader('X-Unzipped-From', 'github-artifact');
          if (entry.uncompressedSize > 0) {
            res.setHeader('Content-Length', String(entry.uncompressedSize));
          }

          let bytesWritten = 0;
          readStream.on('data', (chunk: Buffer) => {
            bytesWritten += chunk.length;
            if (bytesWritten > MAX_UNCOMPRESSED_ENTRY_BYTES) {
              readStream.destroy(new Error('Uncompressed size limit exceeded'));
            }
          });

          // Client went away: stop inflating.
          res.on('close', () => readStream.destroy());

          readStream.on('error', () => {
            zipfile.close();
            if (!res.headersSent) {
              resolve({ ok: false, status: 500, error: 'Błąd podczas rozpakowywania strumienia.' });
            } else {
              // Headers are out: drop the connection so the file is not mistaken for a complete one.
              res.destroy();
              resolve({ ok: true });
            }
          });

          readStream.on('end', () => {
            zipfile.close();
            resolve({ ok: true });
          });

          readStream.pipe(res);
        });
      });

      zipfile.on('end', () => {
        if (!found) {
          resolve({ ok: false, status: 404, error: 'Nie znaleziono wskazanego pliku w archiwum.' });
        }
      });

      zipfile.on('error', () => {
        if (!found) {
          resolve({ ok: false, status: 500, error: 'Uszkodzone archiwum ZIP.' });
        }
      });

      zipfile.readEntry();
    });
  });
}
