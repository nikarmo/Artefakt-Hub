import { useState } from 'react';
import { ReleaseNotes } from './ReleaseNotes';
import {
  ArrowUpRight,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Plus,
  Share2,
  Tag,
} from 'lucide-react';
import type { ArtifactItem } from '../types/github';
import type { ReleaseGroup } from '../lib/releases';
import {
  formatBytes,
  formatRelativeTime,
  getPlatformLabel,
  isSafeHttpsUrl,
} from '../lib/formatters';

const FILES_SHOWN = 5;

interface ReleasesViewProps {
  releases: ReleaseGroup[];
  getNotes: (release: ReleaseGroup) => string | undefined;
  loading: boolean;
  /** Tracked for releases, but none of them has files. */
  emptyRepos: string[];
  hasReleaseRepos: boolean;
  /** Files that exist but do not match the filters. */
  hiddenByFilters: number;
  onClearFilters: () => void;
  canShare: boolean;
  /** Files being downloaded or shared right now. */
  busyIds: Set<string>;
  onDownload: (file: ArtifactItem) => Promise<void>;
  onShare: (file: ArtifactItem) => Promise<void>;
  onSelectRepo: (repoFullName: string) => void;
  onAddRepo: () => void;
  onMessage: (message: string) => void;
}

const iconButtonClass =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:h-9 sm:w-9 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900';

export function ReleasesView({
  releases,
  getNotes,
  loading,
  emptyRepos,
  hasReleaseRepos,
  hiddenByFilters,
  onClearFilters,
  canShare,
  busyIds,
  onDownload,
  onShare,
  onSelectRepo,
  onAddRepo,
  onMessage,
}: ReleasesViewProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set());
  const toggle = (setter: typeof setExpanded, key: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const copyLink = async (file: ArtifactItem) => {
    try {
      await navigator.clipboard.writeText(file.releaseAssetUrl ?? file.githubRunUrl);
      onMessage(`Skopiowano link: ${file.name}`);
    } catch {
      onMessage('Nie udało się skopiować linku do schowka.');
    }
  };

  if (releases.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-zinc-800/90 dark:bg-zinc-950">
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-label="Pobieranie wydań" />
        ) : (
          <>
            <Tag className="mb-4 h-6 w-6 text-slate-500 dark:text-zinc-400" />
            <h3 className="text-base font-semibold">
              {hiddenByFilters > 0
                ? 'Filtry ukrywają wszystkie pliki'
                : hasReleaseRepos
                  ? 'Brak plików z wydań'
                  : 'Dodaj repozytorium z wydaniami'}
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-zinc-400">
              {hiddenByFilters > 0
                ? `Wydania mają pliki (${hiddenByFilters}), ale żaden nie pasuje do wybranej platformy lub wyszukiwania.`
                : hasReleaseRepos
                  ? 'Ostatnie wydania nie mają dołączonych plików.'
                  : 'Możesz śledzić dowolne publiczne repozytorium, także cudze, i pobierać pliki z jego wydań.'}
            </p>
            {hiddenByFilters > 0 && (
              <button
                type="button"
                onClick={onClearFilters}
                className="mt-5 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700"
              >
                Wyczyść filtry
              </button>
            )}
            {hiddenByFilters === 0 && (
              <button
                type="button"
                onClick={onAddRepo}
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                <span>Dodaj repozytorium</span>
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {releases.map((release) => {
        const notes = getNotes(release);
        const notesOpen = openNotes.has(release.key);
        const isExpanded = expanded.has(release.key);
        const files = isExpanded ? release.files : release.files.slice(0, FILES_SHOWN);
        return (
          <section
            key={release.key}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-zinc-800/90">
              <div className="min-w-0">
                <h2 className="text-base font-semibold break-words text-slate-900 dark:text-zinc-100">
                  {release.tag}
                  {release.prerelease && (
                    <span className="ml-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                      wstępne
                    </span>
                  )}
                </h2>
                <div className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-slate-500 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() => onSelectRepo(release.repoFullName)}
                    className="font-mono break-all text-left font-medium text-slate-700 hover:text-blue-600 dark:text-zinc-300 dark:hover:text-blue-400"
                  >
                    {release.repoFullName}
                  </button>
                  <span>{formatRelativeTime(release.createdAt)}</span>
                </div>
              </div>
              {notes ? (
                <button
                  type="button"
                  aria-expanded={notesOpen}
                  onClick={() => toggle(setOpenNotes, release.key)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400"
                >
                  Co nowego
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${notesOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              ) : (
                isSafeHttpsUrl(release.url) && (
                  <a
                    href={release.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Opis zmian
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )
              )}
            </div>

            {notes && notesOpen && (
              <div className="border-b border-slate-200 px-4 py-4 sm:px-5 dark:border-zinc-800/90">
                <ReleaseNotes source={notes} />
                {isSafeHttpsUrl(release.url) && (
                  <a
                    href={release.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Zobacz na GitHubie
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}

            <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
              {files.map((file) => {
                const busy = busyIds.has(file.uid);
                const fit = release.fits.get(file.name);
                return (
                  <li
                    key={file.uid}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium break-all text-slate-900 dark:text-zinc-100">
                        {file.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-zinc-400">
                        {file.platform !== 'other' && `${getPlatformLabel(file.platform)} · `}
                        {formatBytes(file.sizeInBytes)}
                        {fit === 'best' && (
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            {' '}
                            · Pasuje do tego telefonu
                          </span>
                        )}
                        {fit === 'incompatible' && (
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            {' '}
                            · Inny procesor
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void onDownload(file)}
                        disabled={busy}
                        aria-label={`Pobierz ${file.name}`}
                        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 sm:h-9 sm:flex-none"
                      >
                        {busy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        <span>Pobierz</span>
                      </button>
                      {canShare && (
                        <button
                          type="button"
                          onClick={() => void onShare(file)}
                          disabled={busy}
                          className={iconButtonClass}
                          aria-label={`Udostępnij ${file.name}`}
                        >
                          <Share2 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void copyLink(file)}
                        className={iconButtonClass}
                        aria-label={`Kopiuj link do ${file.name}`}
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {release.files.length > FILES_SHOWN && (
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => toggle(setExpanded, release.key)}
                className="min-h-[44px] w-full border-t border-slate-200 px-4 text-xs font-medium text-blue-600 hover:bg-slate-50 dark:border-zinc-800/90 dark:text-blue-400 dark:hover:bg-zinc-900"
              >
                {isExpanded ? 'Pokaż mniej' : `Pokaż wszystkie pliki (${release.files.length})`}
              </button>
            )}
          </section>
        );
      })}

      {emptyRepos.length > 0 && (
        <p className="text-center text-xs break-words text-slate-500 dark:text-zinc-400">
          Bez plików w ostatnich wydaniach: {emptyRepos.join(', ')}
        </p>
      )}
    </div>
  );
}
