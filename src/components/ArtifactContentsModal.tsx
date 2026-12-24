import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileArchive,
  FileCode2,
  Loader2,
  Package,
  Share2,
  X,
} from 'lucide-react';
import type { ArtifactContentsResponse, ArtifactItem } from '../types/github';
import { apiUrl } from '../lib/apiBase';
import { formatBytes } from '../lib/formatters';
import { supportsFileWebShare } from '../lib/folderUnzip';
import { inspectArtifactContentsDirect } from '../lib/directGithubClient';

interface ArtifactContentsModalProps {
  artifact: ArtifactItem | null;
  useDirectMode: boolean;
  onClose: () => void;
  onDownloadUrl: (downloadUrl: string, fallbackFilename: string) => Promise<void>;
  onShareUrl: (downloadUrl: string, fallbackFilename: string) => Promise<void>;
  onDownloadDirectEntry: (
    artifact: ArtifactItem,
    entryPath?: string,
  ) => Promise<void>;
  onShareDirectEntry: (
    artifact: ArtifactItem,
    entryPath?: string,
  ) => Promise<void>;
}

export function ArtifactContentsModal({
  artifact,
  useDirectMode,
  onClose,
  onDownloadUrl,
  onShareUrl,
  onDownloadDirectEntry,
  onShareDirectEntry,
}: ArtifactContentsModalProps) {
  const [data, setData] = useState<ArtifactContentsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canShareFiles = supportsFileWebShare();

  useEffect(() => {
    if (!artifact) {
      setData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    const loadContents = async () => {
      setLoading(true);
      setError(null);
      setData(null);
      try {
        if (useDirectMode) {
          const direct = await inspectArtifactContentsDirect(artifact);
          if (cancelled) return;
          if (!direct.ok) {
            setError(direct.error);
            return;
          }
          setData(direct.data);
          return;
        }

        const resp = await fetch(
          apiUrl(
            `/api/github/repos/${encodeURIComponent(artifact.owner)}/${encodeURIComponent(artifact.repo)}/artifacts/${artifact.id}/contents`,
          ),
          { credentials: 'include' },
        );
        const json = (await resp.json()) as ArtifactContentsResponse & { error?: string };
        if (cancelled) return;
        if (!resp.ok) {
          setError(json.error || 'Nie udało się odczytać zawartości archiwum.');
          return;
        }
        setData(json);
      } catch {
        if (!cancelled) {
          setError('Błąd połączenia podczas odczytu archiwum ZIP.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadContents();
    return () => {
      cancelled = true;
    };
  }, [artifact, useDirectMode]);

  useEffect(() => {
    if (!artifact) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [artifact, onClose]);

  if (!artifact) return null;

  const rawZipHref = apiUrl(artifact.directDownloadPath);

  const handleTriggerDownload = async (
    key: string,
    url: string,
    fileName: string,
    entryPath?: string,
  ) => {
    setBusyPath(key);
    try {
      if (useDirectMode) {
        await onDownloadDirectEntry(artifact, entryPath);
      } else {
        await onDownloadUrl(url, fileName);
      }
    } finally {
      setBusyPath(null);
    }
  };

  const handleTriggerShare = async (
    key: string,
    url: string,
    fileName: string,
    entryPath?: string,
  ) => {
    setBusyPath(`share:${key}`);
    try {
      if (useDirectMode) {
        await onShareDirectEntry(artifact, entryPath);
      } else {
        await onShareUrl(url, fileName);
      }
    } finally {
      setBusyPath(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4 landscape-compact:items-center landscape-compact:p-2"
      role="dialog"
      aria-modal="true"
      aria-labelledby="artifact-contents-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:max-w-2xl sm:rounded-xl sm:pb-0 landscape-compact:max-h-[94dvh] landscape-compact:rounded-xl landscape-compact:pb-0 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden landscape-compact:hidden dark:bg-zinc-700" />

        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 landscape-compact:px-4 landscape-compact:py-2.5 dark:border-zinc-800/90">
          <div className="min-w-0 flex-1">
            <h2
              id="artifact-contents-title"
              className="truncate text-base font-semibold text-slate-900 landscape-compact:text-sm dark:text-zinc-100"
            >
              Zawartość: {artifact.name}
            </h2>
            <p className="mt-0.5 truncate font-mono text-xs text-slate-500 tabular-nums dark:text-zinc-400">
              {artifact.repoFullName} · {formatBytes(artifact.sizeInBytes)} (ZIP)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 landscape-compact:h-8 landscape-compact:w-8 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            aria-label="Zamknij podgląd zawartości"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 landscape-compact:p-3.5">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />
              <p className="text-sm text-slate-600 dark:text-zinc-300">
                Rozpakowywanie listy plików z GitHub Actions...
              </p>
            </div>
          ) : error ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-black dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : data && data.entries.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
              To archiwum ZIP nie zawiera żadnych plików.
            </p>
          ) : data ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span className="tabular-nums">
                  Plików w archiwum: {data.totalFiles}
                  {data.truncated ? ' (wyświetlono pierwsze 1000)' : ''}
                </span>
                {data.autoPickFile && (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Auto-rozpakowanie gotowe
                  </span>
                )}
              </div>

              <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 dark:divide-zinc-800/90 dark:border-zinc-800/90">
                {data.entries.map((entry) => {
                  const singleFileHref = `${rawZipHref}?file=${encodeURIComponent(entry.path)}`;
                  const isDownloading = busyPath === entry.path;
                  const isSharing = busyPath === `share:${entry.path}`;

                  return (
                    <li
                      key={entry.path}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-zinc-900/70"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-black dark:text-zinc-300">
                          {entry.isInstaller ? (
                            <Package className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          ) : (
                            <FileCode2 className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                            {entry.fileName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-zinc-400">
                            <span className="font-mono tabular-nums">
                              {formatBytes(entry.uncompressedSize)}
                            </span>
                            {entry.path !== entry.fileName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-mono">{entry.path}</span>
                              </>
                            )}
                            {entry.isInstaller && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                  Plik instalacyjny
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {canShareFiles && (
                          <button
                            type="button"
                            disabled={Boolean(busyPath)}
                            onClick={() =>
                              void handleTriggerShare(
                                entry.path,
                                singleFileHref,
                                entry.fileName,
                                entry.path,
                              )
                            }
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                            title="Wyślij przez QuickShare / Udostępnij"
                            aria-label="Udostępnij plik"
                          >
                            {isSharing ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Share2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(busyPath)}
                          onClick={() =>
                            void handleTriggerDownload(
                              entry.path,
                              singleFileHref,
                              entry.fileName,
                              entry.path,
                            )
                          }
                          className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 sm:min-h-0 sm:h-8 ${
                            entry.isInstaller
                              ? 'bg-blue-600 text-white hover:bg-blue-700'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900'
                          }`}
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>Pobierz</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 landscape-compact:px-4 landscape-compact:py-2.5 dark:border-zinc-800/90">
          <button
            type="button"
            disabled={Boolean(busyPath)}
            onClick={() =>
              void handleTriggerDownload('__raw_zip__', rawZipHref, `${artifact.name}.zip`)
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:min-h-0 sm:h-9 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            <FileArchive className="h-3.5 w-3.5" />
            <span>Pobierz całe archiwum .zip</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] items-center rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 sm:min-h-0 sm:h-9 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
          >
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
}
