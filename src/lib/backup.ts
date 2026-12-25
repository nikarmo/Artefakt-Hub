import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { RepoTrack, TrackedRepo } from '../types/github';
import { parseRepoTrack } from '../shared/github';
import { isNativeCapacitorApp } from './apiBase';
import type { InstallRecord } from './appUpdates';
import { sanitizeFolderName, type UnzipFolderSettings } from './folderUnzip';
import { parseGitHubRepoInput } from './formatters';
import { ArtefaktNative } from './nativeBridge';
import { addTrackedRepos } from './releases';
import { STARTER_REPOS } from './storage';

const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const PACKAGE_RE = /^[A-Za-z]\w*(\.\w+)+$/;

export interface Backup {
  repos: TrackedRepo[];
  settings: Partial<UnzipFolderSettings>;
  installs: InstallRecord[];
  /** GitHub sign-in, only in encrypted backups and only when the user asked for it. */
  session: string | null;
}

/** Pass a session only when the result gets encrypted: it gives access to the GitHub account. */
export function createBackup(backup: Omit<Backup, 'session'>, session?: string | null): string {
  return JSON.stringify(
    {
      app: 'ArtefaktHub',
      version: 1,
      exportedAt: new Date().toISOString(),
      ...backup,
      ...(session ? { session } : {}),
    },
    null,
    2,
  );
}

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null;
const list = (value: unknown): Loose[] => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function readRepo(raw: Loose): TrackedRepo[] {
  const parsed = parseGitHubRepoInput(text(raw.fullName));
  if (!parsed) return [];
  const fullName = `${parsed.owner}/${parsed.repo}`;
  const app = isObject(raw.installedApp) ? raw.installedApp : {};
  const packageName = text(app.packageName);
  return [
    {
      fullName,
      owner: parsed.owner,
      name: parsed.repo,
      description: text(raw.description) || null,
      private: raw.private === true,
      // Built here, so a modified file cannot plant a link to another site.
      htmlUrl: `https://github.com/${fullName}`,
      addedAt: Number.isNaN(Date.parse(text(raw.addedAt)))
        ? new Date().toISOString()
        : text(raw.addedAt),
      track: parseRepoTrack(text(raw.track)) satisfies RepoTrack,
      ...(raw.pinned === true ? { pinned: true } : {}),
      ...(PACKAGE_RE.test(packageName)
        ? { installedApp: { packageName, label: text(app.label) || packageName } }
        : {}),
    },
  ];
}

function readInstall(raw: Loose): InstallRecord[] {
  if (
    !PACKAGE_RE.test(text(raw.packageName)) ||
    typeof raw.launchedAt !== 'number' ||
    !text(raw.repoFullName) ||
    !text(raw.buildCreatedAt)
  ) {
    return [];
  }
  return [
    {
      packageName: text(raw.packageName),
      versionName: text(raw.versionName),
      launchedAt: raw.launchedAt,
      uid: text(raw.uid),
      buildCreatedAt: text(raw.buildCreatedAt),
      repoFullName: text(raw.repoFullName),
      source: raw.source === 'release' ? 'release' : 'actions',
      stem: text(raw.stem),
      branch: text(raw.branch) || null,
      prerelease: raw.prerelease === true,
    },
  ];
}

/** Returns null when the text is not an ArtefaktHub backup. */
export function parseBackup(source: string): Backup | null {
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!isObject(data) || data.app !== 'ArtefaktHub' || !Array.isArray(data.repos)) return null;
  const raw = isObject(data.settings) ? data.settings : {};
  const settings: Partial<UnzipFolderSettings> = {};
  for (const key of ['autoUnzip', 'autoInstallApk', 'flatInFolder'] as const) {
    if (typeof raw[key] === 'boolean') settings[key] = raw[key];
  }
  if (typeof raw.subfolderName === 'string') {
    settings.subfolderName = sanitizeFolderName(raw.subfolderName);
  }
  return {
    repos: list(data.repos).flatMap(readRepo),
    settings,
    installs: list(data.installs).flatMap(readInstall),
    session: text(data.session) || null,
  };
}

const key = (repo: TrackedRepo) => repo.fullName.toLowerCase();

/** Adds the saved repositories to the current list; nothing the user added is lost. */
export function restoreRepos(current: TrackedRepo[], saved: TrackedRepo[]): TrackedRepo[] {
  const starters = new Set(STARTER_REPOS.map(key));
  // A fresh installation lists only sample projects: the backup takes their place.
  const own = saved.length > 0 && current.every((repo) => starters.has(key(repo))) ? [] : current;
  const known = new Map(own.map((repo) => [key(repo), repo]));
  const unique = [...new Map(saved.map((repo) => [key(repo), repo])).values()];
  const savedByName = new Map(unique.map((repo) => [key(repo), repo]));
  return addTrackedRepos(own, unique).map((repo) => {
    const old = savedByName.get(key(repo));
    if (!old || !known.has(key(repo))) return repo;
    return {
      ...repo,
      pinned: repo.pinned || old.pinned,
      installedApp: repo.installedApp ?? old.installedApp,
    };
  });
}

const backupName = () => `ArtefaktHub-kopia-${new Date().toISOString().slice(0, 10)}.json`;

/** Resolves with a message for the user. */
export async function saveBackupFile(content: string): Promise<string> {
  const name = backupName();
  if (isNativeCapacitorApp()) {
    const write = async (path: string) => {
      await Filesystem.writeFile({
        path,
        data: content,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
      });
      return `Zapisano kopię: Dokumenty/${path}`;
    };
    // After reinstalling, a file with this name may belong to the previous installation.
    return write(name).catch(() => write(name.replace('.json', `-${Date.now()}.json`)));
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return `Zapisano kopię: ${name}`;
}

/** Message for an e-mail or a note; the encrypted part is found again even inside other text. */
export function backupMessage(encryptedText: string): string {
  const date = new Date().toLocaleDateString('pl-PL');
  return `Kopia zapasowa ArtefaktHub, ${date}. Skopiuj całą wiadomość i wklej ją w aplikacji: Ustawienia, Kopia zapasowa, Wklej tekst. Potrzebne będzie hasło.\n\n${encryptedText}`;
}

/** Resolves with a message for the user, or null when the share sheet says enough. */
export async function shareBackupText(message: string): Promise<string | null> {
  if (isNativeCapacitorApp()) {
    await ArtefaktNative.shareText({ text: message, subject: 'Kopia zapasowa ArtefaktHub' });
    return null;
  }
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Kopia zapasowa ArtefaktHub', text: message });
      return null;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      // Encrypting took too long for the browser to accept sharing: copy instead.
    }
  }
  return copyBackupText(message);
}

export async function copyBackupText(message: string): Promise<string> {
  await navigator.clipboard.writeText(message);
  return 'Skopiowano zaszyfrowaną kopię. Wklej ją do maila lub notatki.';
}

/** Text of the file, or null when it is too big or cannot be read. */
export async function readBackupFile(file: File): Promise<string | null> {
  return file.size > MAX_BACKUP_BYTES ? null : file.text().catch(() => null);
}
