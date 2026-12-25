import { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Download,
  ExternalLink,
  FolderArchive,
  FolderGit2,
  Loader2,
  Link2,
  Lock,
  Pin,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ArtifactItem, RepoArtifactsResult, RepoTrack, TrackedRepo } from '../types/github';
import { matchApks } from '../lib/apkMatch';
import {
  formatBytes,
  formatRelativeTime,
  getExpiryInfo,
  getPlatformLabel,
  isSafeHttpsUrl,
} from '../lib/formatters';

interface AppsGroupedViewProps {
  trackedRepos: TrackedRepo[];
  resultsByRepo: Map<string, RepoArtifactsResult>;
  loading: boolean;
  canDirectDownload: boolean;
  autoUnzip: boolean;
  hasCustomFolder: boolean;
  onSelectRepo: (repoFullName: string) => void;
  onInspectContents: (artifact: ArtifactItem) => void;
  onDownloadArtifact: (artifact: ArtifactItem) => Promise<void>;
  onRemoveRepo: (repoFullName: string) => void;
  onUpdateRepo: (repoFullName: string, changes: Partial<TrackedRepo>) => void;
  /** Processor types of this phone; empty on the web. */
  deviceAbis: string[];
  /** Android only: opens the choice of an installed app. */
  onLinkApp?: (repo: TrackedRepo) => void;
  /** Installed versions by package name. */
  getInstalledVersion: (packageName: string) => string | undefined;
  onOpenAddModal: () => void;
}

export function AppsGroupedView({
  trackedRepos,
  resultsByRepo,
  loading,
  canDirectDownload,
  autoUnzip,
  hasCustomFolder,
  onSelectRepo,
  onInspectContents,
  onDownloadArtifact,
  onRemoveRepo,
  onUpdateRepo,
  deviceAbis,
  onLinkApp,
  getInstalledVersion,
  onOpenAddModal,
}: AppsGroupedViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleDownload = async (artifact: ArtifactItem) => {
    setBusyId(artifact.uid);
    try {
      await onDownloadArtifact(artifact);
    } finally {
      setBusyId(null);
    }
  };

  if (trackedRepos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 dark:border-zinc-800 dark:bg-black dark:text-zinc-400">
          <FolderGit2 className="h-5 w-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          Brak śledzonych aplikacji
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-zinc-400">
          Dodaj repozytoria swoich aplikacji, aby widzieć najnowsze gotowe artefakty z GitHub
          Actions pogrupowane według projektu.
        </p>
        <button
          type="button"
          onClick={onOpenAddModal}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Dodaj aplikację</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {trackedRepos.map((repo) => {
        const result = resultsByRepo.get(repo.fullName.toLowerCase());
        const artifacts = result?.artifacts ?? [];
        // Newest first across Actions artifacts and release files.
        const readyArtifacts = artifacts
          .filter((a) => getExpiryInfo(a.expiresAt, a.expired).status !== 'expired')
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

        const fits = matchApks(
          readyArtifacts.map((item) => item.name),
          deviceAbis,
        );
        const latestByName: ArtifactItem[] = [];
        const seenNames = new Set<string>();
        for (const item of readyArtifacts) {
          if (!seenNames.has(item.name) && fits.get(item.name) !== 'incompatible') {
            seenNames.add(item.name);
            latestByName.push(item);
          }
          if (latestByName.length >= 4) break;
        }

        const githubPage = repo.track === 'releases' ? 'releases' : 'actions';
        const githubUrl = `${repo.htmlUrl}/${githubPage}`;
        const safeGithubUrl = isSafeHttpsUrl(githubUrl) ? githubUrl : '#';

        return (
          <section
            key={repo.fullName}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950"
          >
            {/* App Header */}
            <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 dark:border-zinc-800/90">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectRepo(repo.fullName)}
                    className="truncate text-base font-semibold text-slate-900 transition-colors hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400"
                  >
                    {repo.name}
                  </button>
                  {repo.private && (
                    <Lock
                      className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500"
                      aria-label="Prywatne"
                    />
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  <span className="font-mono">{repo.fullName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Gotowe pliki: {readyArtifacts.length}</span>
                  {readyArtifacts[0] && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Ostatni plik {formatRelativeTime(readyArtifacts[0].createdAt)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectRepo(repo.fullName)}
                  className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                >
                  Wszystkie ({artifacts.length})
                </button>
                <a
                  href={safeGithubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                  title="Otwórz na GitHub"
                  aria-label="Otwórz na GitHub"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onRemoveRepo(repo.fullName)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-800 dark:text-zinc-500 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  title="Usuń z listy śledzonych"
                  aria-label={`Usuń ${repo.fullName}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5 sm:px-5 dark:border-zinc-800/90">
              <select
                value={repo.track ?? 'all'}
                onChange={(event) =>
                  onUpdateRepo(repo.fullName, { track: event.target.value as RepoTrack })
                }
                aria-label={`Co śledzić w ${repo.fullName}`}
                className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium dark:border-zinc-800 dark:bg-black"
              >
                <option value="all">Actions i wydania</option>
                <option value="releases">Tylko wydania</option>
                <option value="actions">Tylko Actions</option>
              </select>
              <button
                type="button"
                aria-pressed={Boolean(repo.pinned)}
                onClick={() => onUpdateRepo(repo.fullName, { pinned: !repo.pinned })}
                className={`inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:hover:bg-zinc-900 ${
                  repo.pinned ? 'text-blue-600 dark:text-blue-400' : ''
                }`}
              >
                <Pin className={`h-3.5 w-3.5 ${repo.pinned ? 'fill-current' : ''}`} />
                {repo.pinned ? 'Przypięte' : 'Przypnij'}
              </button>
              {onLinkApp && (
                <button
                  type="button"
                  onClick={() => onLinkApp(repo)}
                  className="inline-flex h-10 max-w-full items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:hover:bg-zinc-900"
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {repo.installedApp
                      ? `${repo.installedApp.label}: ${
                          getInstalledVersion(repo.installedApp.packageName) ?? 'brak na telefonie'
                        }`
                      : 'Powiąż z aplikacją'}
                  </span>
                </button>
              )}
            </div>

            {/* Latest Ready Artifacts Rows */}
            {result?.error && artifacts.length === 0 ? (
              <div className="flex items-center gap-2.5 px-5 py-4 text-xs text-amber-700 dark:text-amber-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{result.error}</span>
              </div>
            ) : loading && !result ? (
              <div className="divide-y divide-slate-200 dark:divide-zinc-800/90">
                <div className="flex h-12 items-center justify-between px-5">
                  <div className="h-3.5 w-44 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" />
                  <div className="h-7 w-24 animate-pulse rounded-lg bg-slate-200 dark:bg-zinc-800" />
                </div>
              </div>
            ) : latestByName.length === 0 ? (
              <div className="px-5 py-4 text-xs text-slate-500 dark:text-zinc-400">
                {readyArtifacts.length > 0
                  ? 'Żaden plik nie pasuje do procesora tego telefonu.'
                  : 'Brak aktywnych artefaktów i plików z wydań w tym repozytorium.'}
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
                {latestByName.map((artifact) => {
                  const safeRunUrl = isSafeHttpsUrl(artifact.githubRunUrl)
                    ? artifact.githubRunUrl
                    : '#';
                  const isBusy = busyId === artifact.uid;

                  return (
                    <li
                      key={artifact.uid}
                      className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:hover:bg-zinc-900/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                          {artifact.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-zinc-400">
                          <span>{getPlatformLabel(artifact.platform)}</span>
                          {artifact.source === 'release' && fits.get(artifact.name) === 'best' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                Pasuje do tego telefonu
                              </span>
                            </>
                          )}
                          {artifact.releaseTag && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-blue-700 dark:text-blue-400">
                                Wydanie {artifact.releaseTag}
                              </span>
                            </>
                          )}
                          {artifact.headBranch && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{artifact.headBranch}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(artifact.sizeInBytes)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatRelativeTime(artifact.createdAt)}
                          </span>
                        </div>
                      </div>

                      {canDirectDownload || artifact.source === 'release' ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {artifact.source === 'actions' && (
                            <button
                              type="button"
                              onClick={() => onInspectContents(artifact)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-0 sm:h-8 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                              title="Pokaż pliki wewnątrz archiwum"
                              aria-label="Pokaż pliki w archiwum"
                            >
                              <FolderArchive className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Pliki</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownload(artifact)}
                            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 disabled:opacity-60 sm:min-h-0 sm:h-8"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isBusy
                                ? 'Zapis...'
                                : hasCustomFolder
                                  ? 'Do folderu'
                                  : autoUnzip
                                    ? 'Pobierz'
                                    : 'Pobierz ZIP'}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <a
                          href={safeRunUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 sm:min-h-0 sm:h-8 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Pobierz na GitHub</span>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
