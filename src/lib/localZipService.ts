import { unzip, unzipSync } from 'fflate';
import type { ArtifactContentsResponse, ArtifactZipEntry } from '../types/github';

const MAX_ZIP_ENTRIES = 1000;
const MAX_UNCOMPRESSED_ENTRY_BYTES = 260 * 1024 * 1024; // 260 MB guard against zip bombs
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_TOTAL_BYTES = 96 * 1024 * 1024; // 96 MB mobile RAM cap
const MAX_CACHE_ITEMS = 3;

const INSTALLER_EXT_RE =
  /\.(apk|aab|ipa|exe|msi|dmg|pkg|appimage|deb|rpm|flatpak|snap|msix)$/i;

interface CachedLocalZip {
  bytes: Uint8Array;
  zipFilename: string;
  expiresAt: number;
}

const localZipCache = new Map<string, CachedLocalZip>();

export function isInstallerFile(fileName: string): boolean {
  return INSTALLER_EXT_RE.test(fileName);
}

export function isSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (entryPath.startsWith('__MACOSX/') || entryPath.endsWith('/.DS_Store') || entryPath === '.DS_Store') {
    return false;
  }
  const segments = entryPath.split(/[\\/]/);
  return !segments.some((seg) => seg === '..');
}

export function extractBasename(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function sanitizeExtractedFilename(entryPath: string): string {
  const base = extractBasename(entryPath);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 140) || 'artifact-file';
}

export function getContentTypeForFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  switch (ext) {
    case '.apk':
      return 'application/vnd.android.package-archive';
    case '.aab':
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

export function pickAutoUnzipEntry(entries: ArtifactZipEntry[]): ArtifactZipEntry | null {
  if (entries.length === 0) return null;
  if (entries.length === 1) return entries[0];

  const installers = entries.filter((e) => e.isInstaller);
  if (installers.length === 1) {
    return installers[0];
  }

  if (installers.length > 1) {
    const universal = installers.filter((e) => /universal/i.test(e.fileName));
    if (universal.length === 1) {
      return universal[0];
    }
  }

  return null;
}

function evictExpiredCache(): void {
  const now = Date.now();
  for (const [key, item] of localZipCache.entries()) {
    if (item.expiresAt <= now) {
      localZipCache.delete(key);
    }
  }
}

function getCacheBytes(): number {
  let total = 0;
  for (const item of localZipCache.values()) {
    total += item.bytes.byteLength;
  }
  return total;
}

export function buildLocalZipCacheKey(owner: string, repo: string, artifactId: number): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}/${artifactId}`;
}

export function getCachedLocalZip(cacheKey: string): CachedLocalZip | null {
  evictExpiredCache();
  const item = localZipCache.get(cacheKey);
  if (!item) return null;
  if (item.expiresAt <= Date.now()) {
    localZipCache.delete(cacheKey);
    return null;
  }
  return item;
}

export function putCachedLocalZip(cacheKey: string, bytes: Uint8Array, zipFilename: string): void {
  evictExpiredCache();
  if (bytes.byteLength > MAX_CACHE_TOTAL_BYTES) return;

  while (
    localZipCache.size >= MAX_CACHE_ITEMS ||
    getCacheBytes() + bytes.byteLength > MAX_CACHE_TOTAL_BYTES
  ) {
    const oldest = localZipCache.keys().next().value;
    if (!oldest) break;
    localZipCache.delete(oldest);
  }

  localZipCache.set(cacheKey, {
    bytes,
    zipFilename,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function clearLocalZipCache(): void {
  localZipCache.clear();
}

export function isValidZipSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;
  // PK\x03\x04 (local file header) or PK\x05\x06 (empty archive EOCD)
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

/**
 * Inspects the ZIP central directory without decompressing any file payloads (0 extra RAM).
 */
export function inspectLocalZipBytes(
  zipBytes: Uint8Array,
  meta: { artifactId: number; repoFullName: string; zipFilename: string },
): ArtifactContentsResponse {
  const entries: ArtifactZipEntry[] = [];
  let truncated = false;

  unzipSync(zipBytes, {
    filter: (file) => {
      if (file.name.endsWith('/')) {
        return false;
      }
      if (entries.length >= MAX_ZIP_ENTRIES) {
        truncated = true;
        return false;
      }
      if (isSafeZipEntryPath(file.name)) {
        const fileName = extractBasename(file.name);
        entries.push({
          path: file.name,
          fileName,
          uncompressedSize: file.originalSize,
          compressedSize: file.size,
          isInstaller: isInstallerFile(fileName),
        });
      }
      return false;
    },
  });

  entries.sort((a, b) => {
    if (a.isInstaller !== b.isInstaller) return a.isInstaller ? -1 : 1;
    return b.uncompressedSize - a.uncompressedSize;
  });

  const autoPick = pickAutoUnzipEntry(entries);

  return {
    artifactId: meta.artifactId,
    repoFullName: meta.repoFullName,
    zipFilename: meta.zipFilename,
    totalFiles: entries.length,
    truncated,
    autoPickFile: autoPick ? autoPick.path : null,
    entries,
  };
}

/**
 * Asynchronously decompresses only the requested single entry from a ZIP byte buffer.
 */
export function extractSingleEntryFromZip(
  zipBytes: Uint8Array,
  targetPath: string,
): Promise<
  | { ok: true; bytes: Uint8Array; filename: string; contentType: string }
  | { ok: false; error: string }
> {
  if (!isSafeZipEntryPath(targetPath)) {
    return Promise.resolve({ ok: false, error: 'Nieprawidłowa ścieżka pliku w archiwum.' });
  }

  return new Promise((resolve) => {
    let matched = false;
    let oversized = false;

    unzip(
      zipBytes,
      {
        filter: (file) => {
          if (file.name !== targetPath) return false;
          matched = true;
          if (file.originalSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
            oversized = true;
            return false;
          }
          return true;
        },
      },
      (err, files) => {
        if (oversized) {
          resolve({
            ok: false,
            error: 'Rozpakowany plik przekracza bezpieczny limit 260 MB.',
          });
          return;
        }
        if (err) {
          resolve({
            ok: false,
            error: 'Nie udało się rozpakować pliku z archiwum ZIP.',
          });
          return;
        }
        const extracted = files?.[targetPath];
        if (!matched || !extracted) {
          resolve({
            ok: false,
            error: 'Nie znaleziono wskazanego pliku w archiwum.',
          });
          return;
        }
        const filename = sanitizeExtractedFilename(targetPath);
        resolve({
          ok: true,
          bytes: extracted,
          filename,
          contentType: getContentTypeForFile(filename),
        });
      },
    );
  });
}
