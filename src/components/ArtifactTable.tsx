import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Loader2,
  PackageOpen,
  Plus,
  Share2,
} from 'lucide-react';
import type { ArtifactItem } from '../types/github';
import {
  formatBytes,
  formatExactDate,
  formatRelativeTime,
  getExpiryInfo,
  getPlatformLabel,
  isSafeHttpsUrl,
} from '../lib/formatters';
import { apiUrl, isNativeCapacitorApp } from '../lib/apiBase';
import { canShareFiles } from '../lib/fileActions';

interface ArtifactTableProps {
  artifacts: ArtifactItem[];
  loading: boolean;
  canDirectDownload: boolean;
  autoUnzip: boolean;
  hasCustomFolder: boolean;
  hasTrackedRepos: boolean;
  /** Files that exist but do not match the filters. */
  hiddenByFilters: number;
  onClearFilters: () => void;
  onSelectRepo: (repoFullName: string) => void;
  onInspectContents: (artifact: ArtifactItem) => void;
  onDownloadArtifact: (artifact: ArtifactItem) => Promise<void>;
  onShareArtifact: (artifact: ArtifactItem) => Promise<void>;
  onOpenAddModal: () => void;
  onCopySuccess: (message: string) => void;
}

export function ArtifactTable({
  artifacts,
  loading,
  canDirectDownload,
  autoUnzip,
  hasCustomFolder,
  hasTrackedRepos,
  hiddenByFilters,
  onClearFilters,
  onSelectRepo,
  onInspectContents,
  onDownloadArtifact,
  onShareArtifact,
  onOpenAddModal,
  onCopySuccess,
}: ArtifactTableProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const canShare = canShareFiles();

  const resolveDownloadHref = (artifact: ArtifactItem): string => {
    const base = apiUrl(artifact.directDownloadPath);
    return autoUnzip ? `${base}?unzip=1` : base;
  };

  const handleDownloadClick = async (artifact: ArtifactItem) => {
    setBusyId(artifact.uid);
    try {
      await onDownloadArtifact(artifact);
    } finally {
      setBusyId(null);
    }
  };

  const handleShareClick = async (artifact: ArtifactItem) => {
    setSharingId(artifact.uid);
    try {
      await onShareArtifact(artifact);
    } finally {
      setSharingId(null);
    }
  };

  const handleCopyLink = async (artifact: ArtifactItem) => {
    const downloadHref = resolveDownloadHref(artifact);
    // In the Android app the backend link would lead nowhere; GitHub always works.
    const useBackendLink = canDirectDownload && !isNativeCapacitorApp();
    const link =
      artifact.releaseAssetUrl ??
      (useBackendLink
        ? new URL(downloadHref, window.location.origin).toString()
        : artifact.githubRunUrl);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(artifact.uid);
      onCopySuccess(
        useBackendLink || artifact.releaseAssetUrl
          ? `Skopiowano bezpośredni link do pobrania: ${artifact.name}`
          : `Skopiowano link do artefaktu na GitHub: ${artifact.name}`,
      );
      window.setTimeout(() => {
        setCopiedId((current) => (current === artifact.uid ? null : current));
      }, 1800);
    } catch {
      onCopySuccess('Nie udało się skopiować linku do schowka.');
    }
  };

  if (loading && artifacts.length === 0) {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="divide-y divide-slate-200 dark:divide-zinc-800/90">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="flex h-16 items-center gap-4 px-5">
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-48 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" />
                <div className="h-2.5 w-64 animate-pulse rounded bg-slate-100 dark:bg-zinc-900" />
              </div>
              <div className="hidden h-3.5 w-20 animate-pulse rounded bg-slate-100 sm:block dark:bg-zinc-900" />
              <div className="hidden h-3.5 w-16 animate-pulse rounded bg-slate-100 md:block dark:bg-zinc-900" />
              <div className="h-8 w-28 animate-pulse rounded-lg bg-slate-200 dark:bg-zinc-800" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (artifacts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 dark:border-zinc-800 dark:bg-black dark:text-zinc-400">
          <PackageOpen className="h-5 w-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          {hiddenByFilters > 0
            ? 'Filtry ukrywają wszystkie pliki'
            : hasTrackedRepos
              ? 'Brak artefaktów'
              : 'Dodaj pierwsze repozytorium GitHub'}
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-zinc-400">
          {hiddenByFilters > 0
            ? `Są tu pliki (${hiddenByFilters}), ale żaden nie pasuje do wybranych filtrów.`
            : hasTrackedRepos
              ? 'GitHub Actions nie udostępnia tu teraz żadnych plików. Pliki z wydań są w zakładce „Wydania”.'
              : 'Wskaż repozytoria swoich aplikacji lub połącz konto GitHub, aby zebrać wszystkie gotowe pliki instalacyjne i paczki buildów w jednym miejscu.'}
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
        {!hasTrackedRepos && (
          <button
            type="button"
            onClick={onOpenAddModal}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Dodaj aplikację</span>
          </button>
        )}
      </div>
    );
  }

  const downloadCtaLabel = hasCustomFolder
    ? 'Zapisz w folderze'
    : autoUnzip
      ? 'Pobierz'
      : 'Pobierz ZIP';

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950">
      {/* Touch-Friendly Responsive List (mobile portrait, phone landscape & tablet < lg) */}
      <ul className="divide-y divide-slate-200 lg:hidden landscape-compact:block dark:divide-zinc-800/90">
        {artifacts.map((artifact) => {
          const expiry = getExpiryInfo(artifact.expiresAt, artifact.expired);
          const safeRunUrl = isSafeHttpsUrl(artifact.githubRunUrl) ? artifact.githubRunUrl : '#';
          const shortSha = artifact.headSha ? artifact.headSha.slice(0, 7) : null;
          const isCopied = copiedId === artifact.uid;
          const isBusy = busyId === artifact.uid;
          const isSharing = sharingId === artifact.uid;

          const statusColorClass =
            expiry.status === 'ready'
              ? 'text-emerald-700 dark:text-emerald-400'
              : expiry.status === 'expiring'
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-red-700 dark:text-red-400';

          return (
            <li
              key={`m-${artifact.repoFullName}-${artifact.uid}`}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3 sm:items-baseline sm:justify-start sm:gap-2">
                  <div
                    className={`min-w-0 truncate text-sm font-semibold ${
                      expiry.status === 'expired'
                        ? 'text-slate-400 line-through dark:text-zinc-600'
                        : 'text-slate-900 dark:text-zinc-100'
                    }`}
                    title={artifact.name}
                  >
                    {artifact.name}
                  </div>
                  <span className="shrink-0 font-mono text-xs font-medium text-slate-700 tabular-nums dark:text-zinc-300">
                    {formatBytes(artifact.sizeInBytes)}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() => onSelectRepo(artifact.repoFullName)}
                    className="font-mono font-medium text-slate-700 hover:text-blue-600 dark:text-zinc-300 dark:hover:text-blue-400"
                  >
                    {artifact.repoFullName}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>{getPlatformLabel(artifact.platform)}</span>
                  {artifact.releaseTag && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-blue-700 dark:text-blue-400">
                        Wydanie {artifact.releaseTag}
                        {artifact.prerelease ? ' (wstępne)' : ''}
                      </span>
                    </>
                  )}
                  {artifact.headBranch && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{artifact.headBranch}</span>
                    </>
                  )}
                  {shortSha && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{shortSha}</span>
                    </>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs sm:justify-start">
                  <span className={`font-medium ${statusColorClass}`}>
                    {expiry.statusLabel} · {expiry.detailLabel}
                  </span>
                  <span
                    className="hidden text-slate-300 sm:inline dark:text-zinc-700"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="text-slate-400 tabular-nums dark:text-zinc-500">
                    {formatRelativeTime(artifact.createdAt)}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:gap-1.5">
                {expiry.status === 'expired' ? (
                  <span className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-400 sm:min-h-[40px] sm:flex-initial dark:border-zinc-800 dark:text-zinc-600">
                    Archiwum wygasło
                  </span>
                ) : canDirectDownload || artifact.source === 'release' ? (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDownloadClick(artifact)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 text-xs font-medium whitespace-nowrap text-white active:scale-[0.99] transition-transform hover:bg-blue-700 disabled:opacity-60 sm:min-h-[40px] sm:flex-initial"
                    >
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                      <span>
                        {isBusy ? 'Rozpakowywanie...' : autoUnzip ? 'Pobierz' : 'Pobierz ZIP'}
                      </span>
                    </button>
                    {canShare && (canDirectDownload || isNativeCapacitorApp()) && (
                      <button
                        type="button"
                        disabled={isSharing}
                        onClick={() => void handleShareClick(artifact)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:min-h-[40px] sm:min-w-[40px] dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                        title="Wyślij przez QuickShare / Udostępnij"
                        aria-label="Udostępnij plik"
                      >
                        {isSharing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Share2 className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    {artifact.source === 'actions' && (
                      <button
                        type="button"
                        onClick={() => onInspectContents(artifact)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-[40px] sm:min-w-[40px] dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                        title="Pokaż pliki wewnątrz archiwum"
                        aria-label="Pokaż zawartość archiwum"
                      >
                        <FolderArchive className="h-4 w-4" />
                      </button>
                    )}
                  </>
                ) : (
                  <a
                    href={safeRunUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 text-xs font-medium whitespace-nowrap text-white active:scale-[0.99] transition-transform hover:bg-slate-800 sm:min-h-[40px] sm:flex-initial dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Pobierz na GitHub</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyLink(artifact)}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-[40px] sm:min-w-[40px] sm:px-2.5 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
                  aria-label="Kopiuj link"
                >
                  {isCopied ? (
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Desktop High-Density Table (>= lg and non-compact landscape) */}
      <div className="hidden overflow-x-auto lg:block landscape-compact:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-zinc-800/90 dark:bg-black dark:text-zinc-400">
              <th className="py-3 pr-4 pl-5 font-medium">Artefakt i źródło</th>
              <th className="hidden px-4 py-3 font-medium lg:table-cell">Status</th>
              <th className="px-4 py-3 text-right font-medium">Rozmiar</th>
              <th className="px-4 py-3 text-right font-medium">Utworzono</th>
              <th className="py-3 pr-5 pl-4 text-right font-medium">Pobieranie</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm dark:divide-zinc-800/90">
            {artifacts.map((artifact) => {
              const expiry = getExpiryInfo(artifact.expiresAt, artifact.expired);
              const safeRunUrl = isSafeHttpsUrl(artifact.githubRunUrl)
                ? artifact.githubRunUrl
                : '#';
              const shortSha = artifact.headSha ? artifact.headSha.slice(0, 7) : null;
              const isCopied = copiedId === artifact.uid;
              const isBusy = busyId === artifact.uid;
              const isSharing = sharingId === artifact.uid;

              const statusColorClass =
                expiry.status === 'ready'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : expiry.status === 'expiring'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-700 dark:text-red-400';

              return (
                <tr
                  key={`${artifact.repoFullName}-${artifact.uid}`}
                  className="group transition-colors hover:bg-slate-50/90 dark:hover:bg-zinc-900/60"
                >
                  {/* Artifact Name & Clean Unboxed Metadata */}
                  <td className="max-w-md py-3.5 pr-4 pl-5 align-middle">
                    <div className="flex items-baseline gap-2">
                      <span
                        className={`truncate font-medium ${
                          expiry.status === 'expired'
                            ? 'text-slate-400 line-through dark:text-zinc-600'
                            : 'text-slate-900 dark:text-zinc-100'
                        }`}
                        title={artifact.name}
                      >
                        {artifact.name}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
                      <button
                        type="button"
                        onClick={() => onSelectRepo(artifact.repoFullName)}
                        className="font-mono font-medium text-slate-700 transition-colors hover:text-blue-600 dark:text-zinc-300 dark:hover:text-blue-400"
                      >
                        {artifact.repoFullName}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span>
                        {getPlatformLabel(artifact.platform)}
                        {artifact.detectedExtension ? ` (${artifact.detectedExtension})` : ''}
                      </span>
                      {artifact.releaseTag && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-blue-700 dark:text-blue-400">
                            Wydanie {artifact.releaseTag}
                            {artifact.prerelease ? ' (wstępne)' : ''}
                          </span>
                        </>
                      )}
                      {artifact.headBranch && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{artifact.headBranch}</span>
                        </>
                      )}
                      {shortSha && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{shortSha}</span>
                        </>
                      )}
                    </div>
                  </td>

                  {/* Status */}
                  <td className="hidden px-4 py-3.5 align-middle whitespace-nowrap lg:table-cell">
                    <div className={`text-xs font-medium ${statusColorClass}`}>
                      {expiry.statusLabel}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-zinc-400">
                      {expiry.detailLabel}
                    </div>
                  </td>

                  {/* Size */}
                  <td className="px-4 py-3.5 text-right align-middle font-mono text-xs whitespace-nowrap text-slate-700 tabular-nums dark:text-zinc-300">
                    {formatBytes(artifact.sizeInBytes)}
                  </td>

                  {/* Created At */}
                  <td
                    className="px-4 py-3.5 text-right align-middle whitespace-nowrap"
                    title={formatExactDate(artifact.createdAt)}
                  >
                    <div className="text-xs text-slate-700 tabular-nums dark:text-zinc-300">
                      {formatRelativeTime(artifact.createdAt)}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums dark:text-zinc-500">
                      {formatExactDate(artifact.createdAt)}
                    </div>
                  </td>

                  {/* Actions */}
                  <td className="py-3.5 pr-5 pl-4 text-right align-middle whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(artifact)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900"
                        title="Kopiuj link do pobrania"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span className="hidden xl:inline">Skopiowano</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span className="hidden xl:inline">Link</span>
                          </>
                        )}
                      </button>

                      {expiry.status === 'expired' ? (
                        <span className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-xs text-slate-400 dark:border-zinc-800 dark:text-zinc-600">
                          Niedostępny
                        </span>
                      ) : canDirectDownload || artifact.source === 'release' ? (
                        <>
                          {canShare && (canDirectDownload || isNativeCapacitorApp()) && (
                            <button
                              type="button"
                              disabled={isSharing}
                              onClick={() => void handleShareClick(artifact)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                              title="Udostępnij rozpakowany plik (QuickShare)"
                              aria-label="Udostępnij plik"
                            >
                              {isSharing ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Share2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          {artifact.source === 'actions' && (
                            <button
                              type="button"
                              onClick={() => onInspectContents(artifact)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900"
                              title="Podgląd i pojedyncze pliki wewnątrz ZIP"
                            >
                              <FolderArchive className="h-3.5 w-3.5" />
                              <span className="hidden xl:inline">Pliki</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownloadClick(artifact)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                            title={
                              autoUnzip
                                ? 'Rozpakuje automatycznie pojedynczy plik lub instalator (np. APK/EXE/DMG)'
                                : 'Pobierz oryginalne archiwum ZIP'
                            }
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            <span>{isBusy ? 'Zapis...' : downloadCtaLabel}</span>
                          </button>
                          <a
                            href={safeRunUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                            title="Otwórz na GitHub"
                            aria-label="Otwórz na GitHub"
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        </>
                      ) : (
                        <a
                          href={safeRunUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                          title="Otwórz stronę artefaktu w GitHub Actions (połącz konto GitHub, aby pobierać i rozpakowywać jednym kliknięciem)"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Pobierz na GitHub</span>
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
