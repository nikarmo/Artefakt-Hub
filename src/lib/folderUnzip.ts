import { Directory, Filesystem } from '@capacitor/filesystem';
import { isNativeCapacitorApp } from './apiBase';
import { installApkBytesOnAndroid, isApkFilename } from './apkInstaller';

const DB_NAME = 'artefakthub_fs_db';
const STORE_NAME = 'handles';
const DIR_HANDLE_KEY = 'unzip_target_dir';

export interface UnzipFolderSettings {
  autoUnzip: boolean;
  autoInstallApk: boolean;
  subfolderName: string;
  flatInFolder: boolean;
}

const UNZIP_SETTINGS_KEY = 'artefakthub_unzip_settings_v1';

export const DEFAULT_UNZIP_SETTINGS: UnzipFolderSettings = {
  autoUnzip: true,
  autoInstallApk: true,
  subfolderName: 'ArtefaktHub',
  flatInFolder: false,
};

export function sanitizeFolderName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 64);
}

export function loadUnzipSettings(): UnzipFolderSettings {
  try {
    const raw = window.localStorage.getItem(UNZIP_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UnzipFolderSettings>;
      return {
        autoUnzip: typeof parsed.autoUnzip === 'boolean' ? parsed.autoUnzip : true,
        autoInstallApk:
          typeof parsed.autoInstallApk === 'boolean' ? parsed.autoInstallApk : true,
        subfolderName:
          typeof parsed.subfolderName === 'string'
            ? sanitizeFolderName(parsed.subfolderName)
            : 'ArtefaktHub',
        flatInFolder: Boolean(parsed.flatInFolder),
      };
    }
  } catch {
    // Fall back to defaults
  }
  return { ...DEFAULT_UNZIP_SETTINGS };
}

export function saveUnzipSettings(settings: UnzipFolderSettings): void {
  try {
    window.localStorage.setItem(UNZIP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

interface DirHandleWithPerms extends FileSystemDirectoryHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandlesDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, DIR_HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDirectoryHandle(): Promise<DirHandleWithPerms | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  try {
    const db = await openHandlesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as DirHandleWithPerms | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearDirectoryHandle(): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function pickLocalUnzipDirectory(): Promise<
  { ok: true; handle: DirHandleWithPerms } | { ok: false; error: string }
> {
  if (!supportsDirectoryPicker()) {
    return {
      ok: false,
      error:
        'Ta przeglądarka nie obsługuje bezpośredniego zapisu do wybranego folderu (użyj Chrome/Edge otwartego w osobnej karcie lub aplikacji Android APK).',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirHandleWithPerms>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    await saveDirectoryHandle(handle);
    return { ok: true, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Anulowano wybór folderu.' };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        ok: false,
        error:
          'Wybór folderu dyskowego wymaga otwarcia aplikacji w pełnej karcie przeglądarki (poza ramką podglądu).',
      };
    }
    return { ok: false, error: 'Nie udało się wybrać folderu docelowego.' };
  }
}

function parseFilenameFromHeaders(headers: Headers, fallbackName: string): string {
  const disp = headers.get('content-disposition') || '';
  const match = disp.match(/filename\*?=(?:UTF-8''|"?)([^";\n]+)"?/i);
  if (match && match[1]) {
    try {
      const decoded = decodeURIComponent(match[1].replace(/^"|"$/g, ''));
      const clean = decoded.replace(/[\\/:*?"<>|]/g, '_').trim();
      if (clean) return clean;
    } catch {
      // Fall through to fallback
    }
  }
  return fallbackName.replace(/[\\/:*?"<>|]/g, '_') || 'artifact-file';
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function saveBytesToConfiguredTarget(params: {
  bytes: Uint8Array;
  filename: string;
  contentType?: string;
  settings: UnzipFolderSettings;
  directoryHandle: DirHandleWithPerms | null;
}): Promise<
  | {
      ok: true;
      savedLocation: string;
      filename: string;
      installStatus?: 'launched' | 'needs_permission' | 'error';
      installMessage?: string;
    }
  | { ok: false; error: string }
> {
  const { bytes, settings, directoryHandle } = params;
  const safeName = params.filename.replace(/[\\/:*?"<>|]/g, '_').trim() || 'artifact-file';

  // 1. Native Android APK (Capacitor Filesystem): save straight into Documents/<subfolder> or Documents/
  if (isNativeCapacitorApp()) {
    try {
      const base64 = uint8ArrayToBase64(bytes);
      const safeSub = !settings.flatInFolder ? sanitizeFolderName(settings.subfolderName) : '';
      const relativePath = safeSub ? `${safeSub}/${safeName}` : safeName;

      await Filesystem.writeFile({
        path: relativePath,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });

      if (settings.autoInstallApk && isApkFilename(safeName)) {
        const installRes = await installApkBytesOnAndroid(bytes, safeName);
        if (installRes.status === 'launched') {
          return {
            ok: true,
            filename: safeName,
            savedLocation: `Dokumenty/${relativePath}`,
            installStatus: 'launched',
          };
        }
        return {
          ok: true,
          filename: safeName,
          savedLocation: `Dokumenty/${relativePath}`,
          installStatus: installRes.status,
          installMessage: installRes.message,
        };
      }

      return {
        ok: true,
        filename: safeName,
        savedLocation: `Dokumenty/${relativePath}`,
      };
    } catch {
      return { ok: false, error: 'Nie udało się zapisać rozpakowanego pliku w pamięci telefonu.' };
    }
  }

  const blobBytes = new Uint8Array(bytes.byteLength);
  blobBytes.set(bytes);
  const blob = new Blob([blobBytes], {
    type: params.contentType || 'application/octet-stream',
  });

  // 2. Desktop / Chromium with chosen FileSystemDirectoryHandle
  if (directoryHandle) {
    try {
      if (directoryHandle.queryPermission && directoryHandle.requestPermission) {
        const perm = await directoryHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          const requested = await directoryHandle.requestPermission({ mode: 'readwrite' });
          if (requested !== 'granted') {
            return { ok: false, error: 'Brak uprawnień do zapisu w wybranym folderze.' };
          }
        }
      }

      let targetDir: FileSystemDirectoryHandle = directoryHandle;
      const safeSub = !settings.flatInFolder ? sanitizeFolderName(settings.subfolderName) : '';
      if (safeSub) {
        targetDir = await directoryHandle.getDirectoryHandle(safeSub, { create: true });
      }

      const fileHandle = await targetDir.getFileHandle(safeName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();

      const folderLabel = safeSub ? `${directoryHandle.name}/${safeSub}` : directoryHandle.name;
      return {
        ok: true,
        filename: safeName,
        savedLocation: `${folderLabel}/${safeName}`,
      };
    } catch {
      return {
        ok: false,
        error: 'Nie udało się zapisać pliku w wybranym folderze.',
      };
    }
  }

  // 3. Browser object URL download
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);

  return {
    ok: true,
    filename: safeName,
    savedLocation: 'Pobrane (domyślny folder przeglądarki)',
  };
}

export async function downloadAndSaveToConfiguredTarget(params: {
  downloadUrl: string;
  fallbackFilename: string;
  settings: UnzipFolderSettings;
  directoryHandle: DirHandleWithPerms | null;
}): Promise<
  | {
      ok: true;
      savedLocation: string;
      filename: string;
      installStatus?: 'launched' | 'needs_permission' | 'error';
      installMessage?: string;
    }
  | { ok: false; error: string }
> {
  const { downloadUrl, fallbackFilename, settings, directoryHandle } = params;

  // 1. Native Android APK (Capacitor Filesystem): save straight into Documents/<subfolder> or Documents/
  if (isNativeCapacitorApp()) {
    try {
      const resp = await fetch(downloadUrl, { credentials: 'include' });
      if (!resp.ok) {
        return { ok: false, error: `Błąd pobierania artefaktu (${resp.status}).` };
      }
      const filename = parseFilenameFromHeaders(resp.headers, fallbackFilename);
      const buffer = await resp.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const base64 = uint8ArrayToBase64(bytes);

      const safeSub = !settings.flatInFolder ? sanitizeFolderName(settings.subfolderName) : '';
      const relativePath = safeSub ? `${safeSub}/${filename}` : filename;

      await Filesystem.writeFile({
        path: relativePath,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });

      if (settings.autoInstallApk && isApkFilename(filename)) {
        const installRes = await installApkBytesOnAndroid(bytes, filename);
        if (installRes.status === 'launched') {
          return {
            ok: true,
            filename,
            savedLocation: `Dokumenty/${relativePath}`,
            installStatus: 'launched',
          };
        }
        return {
          ok: true,
          filename,
          savedLocation: `Dokumenty/${relativePath}`,
          installStatus: installRes.status,
          installMessage: installRes.message,
        };
      }

      return {
        ok: true,
        filename,
        savedLocation: `Dokumenty/${relativePath}`,
      };
    } catch {
      return { ok: false, error: 'Nie udało się zapisać rozpakowanego pliku w pamięci telefonu.' };
    }
  }

  // 2. Desktop / Chromium with chosen FileSystemDirectoryHandle (e.g., QuickShare folder)
  if (directoryHandle) {
    try {
      if (directoryHandle.queryPermission && directoryHandle.requestPermission) {
        const perm = await directoryHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          const requested = await directoryHandle.requestPermission({ mode: 'readwrite' });
          if (requested !== 'granted') {
            return { ok: false, error: 'Brak uprawnień do zapisu w wybranym folderze.' };
          }
        }
      }

      const resp = await fetch(downloadUrl, { credentials: 'include' });
      if (!resp.ok) {
        return { ok: false, error: `Błąd pobierania artefaktu (${resp.status}).` };
      }
      const filename = parseFilenameFromHeaders(resp.headers, fallbackFilename);
      const blob = await resp.blob();

      let targetDir: FileSystemDirectoryHandle = directoryHandle;
      const safeSub = !settings.flatInFolder ? sanitizeFolderName(settings.subfolderName) : '';
      if (safeSub) {
        targetDir = await directoryHandle.getDirectoryHandle(safeSub, { create: true });
      }

      const fileHandle = await targetDir.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();

      const folderLabel = safeSub ? `${directoryHandle.name}/${safeSub}` : directoryHandle.name;
      return {
        ok: true,
        filename,
        savedLocation: `${folderLabel}/${filename}`,
      };
    } catch {
      return {
        ok: false,
        error: 'Nie udało się zapisać pliku w wybranym folderze. Wybierz folder ponownie lub pobierz przez przeglądarkę.',
      };
    }
  }

  // 3. Standard browser download (goes to browser's Downloads folder, already unzipped by server when ?unzip=1)
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.setAttribute('download', '');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    ok: true,
    filename: fallbackFilename,
    savedLocation: 'Pobrane (domyślny folder przeglądarki)',
  };
}

export function supportsFileWebShare(): boolean {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
}

export async function shareExtractedBytes(params: {
  bytes: Uint8Array;
  filename: string;
  contentType?: string;
}): Promise<{ ok: true; filename: string } | { ok: false; error: string }> {
  if (!supportsFileWebShare()) {
    return { ok: false, error: 'Udostępnianie plików nie jest wspierane na tym urządzeniu.' };
  }

  try {
    const safeName = params.filename.replace(/[\\/:*?"<>|]/g, '_').trim() || 'artifact-file';
    const blobBytes = new Uint8Array(params.bytes.byteLength);
    blobBytes.set(params.bytes);
    const file = new File([blobBytes], safeName, {
      type: params.contentType || 'application/octet-stream',
    });

    if (!navigator.canShare({ files: [file] })) {
      return { ok: false, error: 'System nie pozwala na udostępnienie tego typu pliku.' };
    }

    await navigator.share({
      title: safeName,
      files: [file],
    });
    return { ok: true, filename: safeName };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Anulowano udostępnianie.' };
    }
    return { ok: false, error: 'Nie udało się wysłać pliku do QuickShare / udostępniania.' };
  }
}

export async function shareExtractedArtifactFile(params: {
  downloadUrl: string;
  fallbackFilename: string;
}): Promise<{ ok: true; filename: string } | { ok: false; error: string }> {
  if (!supportsFileWebShare()) {
    return { ok: false, error: 'Udostępnianie plików nie jest wspierane w tej przeglądarce.' };
  }

  try {
    const resp = await fetch(params.downloadUrl, { credentials: 'include' });
    if (!resp.ok) {
      return { ok: false, error: `Nie udało się pobrać pliku (${resp.status}).` };
    }
    const filename = parseFilenameFromHeaders(resp.headers, params.fallbackFilename);
    const contentType = resp.headers.get('content-type') || 'application/octet-stream';
    const blob = await resp.blob();
    const file = new File([blob], filename, { type: contentType });

    if (!navigator.canShare({ files: [file] })) {
      return { ok: false, error: 'Przeglądarka nie pozwala na udostępnienie tego typu pliku.' };
    }

    await navigator.share({
      title: filename,
      files: [file],
    });
    return { ok: true, filename };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Anulowano udostępnianie.' };
    }
    return { ok: false, error: 'Nie udało się wysłać pliku do QuickShare / udostępniania.' };
  }
}
