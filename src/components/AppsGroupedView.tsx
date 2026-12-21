import {
  AlertCircle,
  ArrowUpRight,
  Download,
  ExternalLink,
  FolderGit2,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ArtifactItem, RepoArtifactsResult, TrackedRepo } from '../types/github';
import {
  formatBytes,
  formatRelativeTime,
  getExpiryInfo,
  getPlatformLabel,
  isSafeHttpsUrl,
} from '../lib/formatters';
import { apiUrl } from '../lib/apiBase';

interface AppsGroupedViewProps {
  trackedRepos: TrackedRepo[];
  resultsByRepo: Map<string, RepoArtifactsResult>;
  loading: boolean;
  canDirectDownload: boolean;
  onSelectRepo: (repoFullName: string) => void;
  onRemoveRepo: (repoFullName: string) => void;
  onOpenAddModal: () => void;
}

export function AppsGroupedView({
  trackedRepos,
  resultsByRepo,
  loading,
  canDirectDownload,
  onSelectRepo,
  onRemoveRepo,
  onOpenAddModal,
}: AppsGroupedViewProps) {
  if (trackedRepos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <FolderGit2 className="h-5 w-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Brak śledzonych aplikacji
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Dodaj repozytoria swoich aplikacji, aby widzieć najnowsze gotowe artefakty z GitHub
          Actions pogrupowane według projektu.
        </p>
        <button
          type="button"
          onClick={onOpenAddModal}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700"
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
        const readyArtifacts = artifacts.filter(
          (a) => getExpiryInfo(a.expiresAt, a.expired).status !== 'expired',
        );

        // Deduplicate by artifact name to showcase the latest build of each target/platform
        const latestByName: ArtifactItem[] = [];
        const seenNames = new Set<string>();
        for (const item of readyArtifacts) {
          if (!seenNames.has(item.name)) {
            seenNames.add(item.name);
            latestByName.push(item);
          }
          if (latestByName.length >= 4) break;
        }

        const safeActionsUrl = isSafeHttpsUrl(`${repo.htmlUrl}/actions`)
          ? `${repo.htmlUrl}/actions`
          : '#';

        return (
          <section
            key={repo.fullName}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            {/* App Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectRepo(repo.fullName)}
                    className="truncate text-base font-semibold text-slate-900 transition-colors hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                  >
                    {repo.name}
                  </button>
                  {repo.private && (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Prywatne" />
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono">{repo.fullName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {readyArtifacts.length} gotowych artefaktów
                  </span>
                  {readyArtifacts[0] && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Ostatni build {formatRelativeTime(readyArtifacts[0].createdAt)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectRepo(repo.fullName)}
                  className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Wszystkie ({artifacts.length})
                </button>
                <a
                  href={safeActionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  title="Otwórz GitHub Actions"
                  aria-label="Otwórz GitHub Actions"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onRemoveRepo(repo.fullName)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  title="Usuń z listy śledzonych"
                  aria-label={`Usuń ${repo.fullName}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Latest Ready Artifacts Rows */}
            {result?.error ? (
              <div className="flex items-center gap-2.5 px-5 py-4 text-xs text-amber-700 dark:text-amber-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{result.error}</span>
              </div>
            ) : loading && !result ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                <div className="flex h-12 items-center justify-between px-5">
                  <div className="h-3.5 w-44 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-7 w-24 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
            ) : latestByName.length === 0 ? (
              <div className="px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
                Brak aktywnych artefaktów GitHub Actions w tym repozytorium.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {latestByName.map((artifact) => {
                  const safeRunUrl = isSafeHttpsUrl(artifact.githubRunUrl)
                    ? artifact.githubRunUrl
                    : '#';
                  return (
                    <li
                      key={artifact.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {artifact.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{getPlatformLabel(artifact.platform)}</span>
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

                      {canDirectDownload ? (
                        <a
                          href={apiUrl(artifact.directDownloadPath)}
                          download
                          className="inline-flex min-h-[40px] sm:min-h-0 sm:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Pobierz ZIP</span>
                        </a>
                      ) : (
                        <a
                          href={safeRunUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] sm:min-h-0 sm:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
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
