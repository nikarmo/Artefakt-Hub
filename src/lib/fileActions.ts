import { Directory, Filesystem } from '@capacitor/filesystem';
import type { ArtifactContentsResponse, ArtifactItem } from '../types/github';
import {
  isInstallerFile,
  isSafeZipEntryPath,
  extractBasename,
  pickAutoUnzipEntry,
  sanitizeExtractedFilename,
  sortZipEntries,
} from '../shared/zipRules';
import { GITHUB_API_BASE } from '../shared/github';
import { apiUrl, isNativeCapacitorApp } from './apiBase';
import { addInstallRecord, loadInstallRecords, saveInstallRecords } from './appUpdates';
import {
  sanitizeFolderName,
  type DirHandleWithPerms,
  type UnzipFolderSettings,
} from './folderUnzip';
import { ensureFreshSession, getDeviceAccessToken } from './githubDeviceAuth';
import { installableApks } from './apkMatch';
import { ArtefaktNative, loadDeviceAbis } from './nativeBridge';

export interface FileRequest {
  /** Extract this one file from the archive. */
  entryPath?: string;
  /** Keep the original ZIP even when auto-unzip is on. */
  rawZip?: boolean;
  /** Unpack and open the installer regardless of the settings (Android). */
  install?: boolean;
}

export interface DownloadContext {
  settings: UnzipFolderSettings;
  directoryHandle: DirHandleWithPerms | null;
  repoIsPrivate: boolean;
  signal: AbortSignal;
  onProgress: (received: number, total: number) => void;
}

/** A failure whose message can be shown to the user as it is. */
export class FileActionError extends Error {}

export function canShareFiles(): boolean {
  if (isNativeCapacitorApp()) return true;
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  );
}

export function describeFileError(err: unknown): string {
  if (err instanceof FileActionError) return err.message;
  if (err instanceof DOMException && err.name === 'AbortError') return 'Anulowano.';
  const code = (err as { code?: string } | null)?.code;
  switch (code) {
    case 'CANCELLED':
      return 'Anulowano pobieranie.';
    case 'CHECKSUM':
      return 'Pobrany plik różni się od tego na GitHubie (błędna suma kontrolna), więc został usunięty. Spróbuj ponownie.';
    case 'BUSY':
      return 'Ten plik jest już pobierany.';
    case 'HTTP_401':
      return 'Sesja GitHub wygasła. Zaloguj się ponownie w Ustawieniach.';
    case 'HTTP_403':
      return 'Brak uprawnień do pobrania tego pliku.';
    case 'HTTP_404':
    case 'HTTP_410':
      return 'Plik wygasł lub został usunięty z GitHub.';
    default:
      return 'Nie udało się pobrać pliku. Sprawdź połączenie i wolne miejsce.';
  }
}

// --- Android: everything goes through files, never through JavaScript memory ---

interface NativeFile {
  path: string;
  filename: string;
  /** The checksum published by GitHub matched. */
  verified: boolean;
}

const cacheDirFor = (artifact: ArtifactItem) => `downloads/${artifact.uid.replace(':', '-')}`;

async function nativeDownload(
  artifact: ArtifactItem,
  signal?: AbortSignal,
  onProgress?: (received: number, total: number) => void,
): Promise<NativeFile> {
  await ensureFreshSession();
  const token = getDeviceAccessToken() ?? undefined;
  const repoPath = `${GITHUB_API_BASE}/repos/${artifact.owner}/${artifact.repo}`;
  const filename = sanitizeExtractedFilename(artifact.name);
  let file: Omit<NativeFile, 'verified'>;
  let source: { url: string; token?: string; accept?: string };

  if (artifact.source === 'release') {
    file = { path: `${cacheDirFor(artifact)}/${filename}`, filename };
    source = token
      ? {
          url: `${repoPath}/releases/assets/${artifact.id}`,
          token,
          accept: 'application/octet-stream',
        }
      : { url: artifact.releaseAssetUrl ?? '' };
  } else {
    const zipName = filename.toLowerCase().endsWith('.zip') ? filename : `${filename}.zip`;
    file = { path: `${cacheDirFor(artifact)}/${zipName}`, filename: zipName };
    source = token
      ? {
          url: `${repoPath}/actions/artifacts/${artifact.id}/zip`,
          token,
          accept: 'application/vnd.github+json',
        }
      : { url: apiUrl(artifact.directDownloadPath) };
    if (!source.url.startsWith('https://')) {
      throw new FileActionError('Zaloguj się kodem GitHub w Ustawieniach, aby pobierać artefakty.');
    }
  }

  const cancel = () => void ArtefaktNative.cancelDownload({ id: artifact.uid });
  signal?.addEventListener('abort', cancel);
  const listener = onProgress
    ? await ArtefaktNative.addListener('downloadProgress', (event) => {
        if (event.id === artifact.uid) onProgress(event.received, event.total);
      })
    : null;
  try {
    signal?.throwIfAborted();
    const sha256 = artifact.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1];
    const { verified } = await ArtefaktNative.download({
      id: artifact.uid,
      path: file.path,
      sha256,
      ...source,
    });
    return { ...file, verified };
  } finally {
    signal?.removeEventListener('abort', cancel);
    await listener?.remove();
  }
}

async function nativeInspect(
  artifact: ArtifactItem,
  zip: NativeFile,
): Promise<ArtifactContentsResponse> {
  const listed = await ArtefaktNative.listZip({ path: zip.path });
  const entries = sortZipEntries(
    listed.entries
      .filter((item) => isSafeZipEntryPath(item.path))
      .map((item) => ({
        path: item.path,
        fileName: extractBasename(item.path),
        uncompressedSize: item.size,
        compressedSize: item.compressedSize,
        isInstaller: isInstallerFile(item.path),
      })),
  );
  let autoPick = pickAutoUnzipEntry(entries);
  if (!autoPick) {
    // Several APKs: take the one built for this phone, if there is exactly one.
    const apks = installableApks(
      entries.map((entry) => ({ name: entry.fileName, entry })),
      await loadDeviceAbis(),
    );
    if (apks.length === 1) autoPick = apks[0].entry;
  }
  return {
    artifactId: artifact.id,
    repoFullName: artifact.repoFullName,
    zipFilename: zip.filename,
    totalFiles: entries.length,
    truncated: listed.truncated,
    autoPickFile: autoPick?.path ?? null,
    entries,
  };
}

async function nativePrepare(
  artifact: ArtifactItem,
  request: FileRequest,
  autoUnzip: boolean,
  signal?: AbortSignal,
  onProgress?: (received: number, total: number) => void,
): Promise<NativeFile> {
  const file = await nativeDownload(artifact, signal, onProgress);
  if (artifact.source === 'release' || request.rawZip) return file;

  const entry =
    request.entryPath ?? (autoUnzip ? (await nativeInspect(artifact, file)).autoPickFile : null);
  if (!entry) return file;
  if (!isSafeZipEntryPath(entry)) {
    throw new FileActionError('Nieprawidłowa ścieżka pliku w archiwum.');
  }
  const filename = sanitizeExtractedFilename(entry);
  const target = `${cacheDirFor(artifact)}/files/${filename}`;
  await ArtefaktNative.extractZipEntry({ path: file.path, entry, target });
  return { path: target, filename, verified: file.verified };
}

async function copyToDocuments(file: NativeFile, settings: UnzipFolderSettings): Promise<string> {
  const folder = settings.flatInFolder ? '' : sanitizeFolderName(settings.subfolderName);
  const directory = Directory.Documents;
  if (folder) {
    await Filesystem.mkdir({ path: folder, directory, recursive: true }).catch(() => {});
  }
  const copyAs = async (name: string) => {
    const to = folder ? `${folder}/${name}` : name;
    await Filesystem.deleteFile({ path: to, directory }).catch(() => {});
    await Filesystem.copy({
      from: file.path,
      directory: Directory.Cache,
      to,
      toDirectory: directory,
    });
    return `Dokumenty/${to}`;
  };
  try {
    return await copyAs(file.filename);
  } catch {
    // A file left by a previous installation belongs to "another app": use a new name.
    return copyAs(`${Date.now()}-${file.filename}`);
  }
}

async function nativeSave(
  artifact: ArtifactItem,
  request: FileRequest,
  context: DownloadContext,
): Promise<string> {
  const file = await nativePrepare(
    artifact,
    request,
    context.settings.autoUnzip || Boolean(request.install),
    context.signal,
    context.onProgress,
  );
  const install =
    (context.settings.autoInstallApk || Boolean(request.install)) && /\.apk$/i.test(file.filename);

  let saved: string | null = null;
  try {
    saved = await copyToDocuments(file, context.settings);
  } catch {
    if (!install) throw new FileActionError('Nie udało się zapisać pliku w pamięci telefonu.');
  }
  const checked = file.verified ? ' (suma kontrolna zgodna)' : '';
  if (!install) return `Zapisano: ${saved}${checked}`;

  // Saved first: when ArtefaktHub updates itself, Android closes it right after the installer.
  const records = loadInstallRecords();
  const apk = await ArtefaktNative.getApkInfo({ path: file.path }).catch(() => null);
  if (apk) saveInstallRecords(addInstallRecord(records, artifact, apk));
  const result = await ArtefaktNative.installApk({ path: file.path }).catch(() => null);
  if (!result || result.needsPermission) saveInstallRecords(records);
  if (!result) {
    return saved
      ? `Zapisano: ${saved}, ale instalator się nie otworzył.`
      : 'Nie udało się uruchomić instalatora APK.';
  }
  if (result.needsPermission) {
    return 'Włącz „Zezwalaj z tego źródła” dla ArtefaktHub, a następnie kliknij Pobierz ponownie.';
  }
  return `Uruchomiono instalator: ${file.filename}${checked}`;
}

// --- Web ---

function backendUrl(artifact: ArtifactItem, request: FileRequest, autoUnzip: boolean): string {
  const base = apiUrl(artifact.directDownloadPath);
  if (artifact.source === 'release' || request.rawZip) return base;
  if (request.entryPath) return `${base}?file=${encodeURIComponent(request.entryPath)}`;
  return autoUnzip ? `${base}?unzip=1` : base;
}

async function fetchFromBackend(url: string, signal?: AbortSignal): Promise<Response> {
  const resp = await fetch(url, { credentials: 'include', signal });
  if (resp.ok && resp.body) return resp;
  const body = (await resp.json().catch(() => null)) as { error?: string } | null;
  throw new FileActionError(body?.error || `Błąd pobierania pliku (${resp.status}).`);
}

function filenameFrom(resp: Response, fallback: string): string {
  const match = (resp.headers.get('content-disposition') || '').match(/filename="?([^";\n]+)"?/i);
  return (match?.[1] ?? fallback).replace(/[\\/:*?"<>|]/g, '_').trim() || 'artifact-file';
}

async function ensureWritable(handle: DirHandleWithPerms): Promise<void> {
  if (!handle.queryPermission || !handle.requestPermission) return;
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return;
  if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    throw new FileActionError('Brak uprawnień do zapisu w wybranym folderze.');
  }
}

async function saveToFolder(
  root: DirHandleWithPerms,
  url: string,
  artifact: ArtifactItem,
  context: DownloadContext,
): Promise<string> {
  await ensureWritable(root);
  const resp = await fetchFromBackend(url, context.signal);
  const filename = filenameFrom(resp, artifact.name);
  const folder = context.settings.flatInFolder
    ? ''
    : sanitizeFolderName(context.settings.subfolderName);
  const target = folder ? await root.getDirectoryHandle(folder, { create: true }) : root;
  const writable = await (await target.getFileHandle(filename, { create: true })).createWritable();

  const total = Number(resp.headers.get('content-length')) || -1;
  let received = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      context.onProgress(received, total);
      controller.enqueue(chunk);
    },
  });
  // pipeTo closes the file on success and discards the unfinished copy on failure.
  await resp.body!.pipeThrough(counter).pipeTo(writable, { signal: context.signal });
  return `Zapisano: ${[root.name, folder, filename].filter(Boolean).join('/')}`;
}

function openBrowserDownload(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', '');
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// --- Public API; every function throws and describeFileError() turns that into a message ---

/** Downloads (and unpacks or installs) a file. Resolves with a message for the user. */
export async function saveArtifact(
  artifact: ArtifactItem,
  request: FileRequest,
  context: DownloadContext,
): Promise<string> {
  if (isNativeCapacitorApp()) return nativeSave(artifact, request, context);

  const url = backendUrl(artifact, request, context.settings.autoUnzip);
  if (context.directoryHandle) {
    return saveToFolder(context.directoryHandle, url, artifact, context);
  }
  const isPublicRelease = artifact.source === 'release' && !context.repoIsPrivate;
  openBrowserDownload(isPublicRelease && artifact.releaseAssetUrl ? artifact.releaseAssetUrl : url);
  return `Rozpoczęto pobieranie: ${artifact.name}`;
}

export async function shareArtifact(
  artifact: ArtifactItem,
  request: FileRequest,
  context: DownloadContext,
): Promise<string> {
  if (isNativeCapacitorApp()) {
    const file = await nativePrepare(
      artifact,
      request,
      context.settings.autoUnzip,
      context.signal,
      context.onProgress,
    );
    const mime = /\.apk$/i.test(file.filename)
      ? 'application/vnd.android.package-archive'
      : 'application/octet-stream';
    await ArtefaktNative.shareFile({ path: file.path, mime });
    return `Udostępnianie: ${file.filename}`;
  }

  const resp = await fetchFromBackend(
    backendUrl(artifact, request, context.settings.autoUnzip),
    context.signal,
  );
  const filename = filenameFrom(resp, artifact.name);
  const file = new File([await resp.blob()], filename, {
    type: resp.headers.get('content-type') || 'application/octet-stream',
  });
  if (!navigator.canShare({ files: [file] })) {
    throw new FileActionError('Przeglądarka nie pozwala na udostępnienie tego typu pliku.');
  }
  await navigator.share({ title: filename, files: [file] });
  return `Udostępniono: ${filename}`;
}

export async function inspectArtifact(
  artifact: ArtifactItem,
  signal: AbortSignal,
): Promise<ArtifactContentsResponse> {
  if (isNativeCapacitorApp()) {
    return nativeInspect(artifact, await nativeDownload(artifact, signal));
  }
  const url = apiUrl(artifact.directDownloadPath).replace(/\/download$/, '/contents');
  return (await fetchFromBackend(url, signal)).json() as Promise<ArtifactContentsResponse>;
}
