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
        autoInstallApk: typeof parsed.autoInstallApk === 'boolean' ? parsed.autoInstallApk : true,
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

export interface DirHandleWithPerms extends FileSystemDirectoryHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
    'function'
  );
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
        showDirectoryPicker: (opts?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<DirHandleWithPerms>;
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
