import type { ArtifactZipEntry } from '../types/github.ts';

const INSTALLER_EXT_RE = /\.(apk|aab|ipa|exe|msi|dmg|pkg|appimage|deb|rpm|flatpak|snap|msix)$/i;

export function isInstallerFile(fileName: string): boolean {
  return INSTALLER_EXT_RE.test(fileName);
}

export function isSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (
    entryPath.startsWith('__MACOSX/') ||
    entryPath === '.DS_Store' ||
    entryPath.endsWith('/.DS_Store')
  ) {
    return false;
  }
  return !entryPath.split(/[\\/]/).some((segment) => segment === '..');
}

export function extractBasename(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, '/');
  return normalized.slice(normalized.lastIndexOf('/') + 1);
}

export function sanitizeExtractedFilename(entryPath: string): string {
  const cleaned = extractBasename(entryPath)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '');
  return cleaned.slice(0, 140) || 'artifact-file';
}

/** Installers first, then the largest files. */
export function sortZipEntries(entries: ArtifactZipEntry[]): ArtifactZipEntry[] {
  return entries.sort((a, b) => {
    if (a.isInstaller !== b.isInstaller) return a.isInstaller ? -1 : 1;
    return b.uncompressedSize - a.uncompressedSize;
  });
}

/** Picks the one file worth extracting automatically, or null when the choice is ambiguous. */
export function pickAutoUnzipEntry(entries: ArtifactZipEntry[]): ArtifactZipEntry | null {
  if (entries.length === 1) return entries[0];
  const installers = entries.filter((e) => e.isInstaller);
  if (installers.length === 1) return installers[0];
  const universal = installers.filter((e) => /universal/i.test(e.fileName));
  return universal.length === 1 ? universal[0] : null;
}
