import { FolderGit2, Layers, LogOut, Plus, Settings2, Tag, X } from 'lucide-react';
import type { AuthStatusResponse, RepoArtifactsResult, TrackedRepo } from '../types/github';
import type { ActiveSection } from './MobileNavigation';
import { getExpiryInfo, isSafeHttpsUrl } from '../lib/formatters';
import { isNativeCapacitorApp } from '../lib/apiBase';
import { APP_VERSION_INFO } from '../lib/appVersion';
import { GitHubConnectButton } from './GitHubConnectButton';

interface SidebarProps {
  activeSection: ActiveSection;
  selectedRepoFilter: string | null;
  trackedRepos: TrackedRepo[];
  resultsByRepo: Map<string, RepoArtifactsResult>;
  readyCount: number;
  releaseCount: number;
  authStatus: AuthStatusResponse | null;
  onNavigate: (section: ActiveSection) => void;
  onSelectRepo: (repoFullName: string) => void;
  onAddRepo: () => void;
  onClose: () => void;
  onConnected: () => void;
  onLogout: () => void;
}

export function Sidebar({
  activeSection,
  selectedRepoFilter,
  trackedRepos,
  resultsByRepo,
  readyCount,
  releaseCount,
  authStatus,
  onNavigate,
  onSelectRepo,
  onAddRepo,
  onClose,
  onConnected,
  onLogout,
}: SidebarProps) {
  return (
    <div className="flex h-full flex-col">
      {/* Brand Wordmark */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 landscape-compact:h-11 landscape-compact:px-4 dark:border-zinc-800/90">
        <button
          type="button"
          onClick={() => {
            onNavigate('artifacts');
          }}
          className="flex items-baseline gap-2 whitespace-nowrap text-left"
          title={`ArtefaktHub ${APP_VERSION_INFO.fullLabel}`}
        >
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100">
            ArtefaktHub
          </span>
          <span className="font-mono text-[11px] font-normal text-slate-400 tabular-nums dark:text-zinc-500">
            {APP_VERSION_INFO.shortLabel}
          </span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden dark:text-zinc-400 dark:hover:bg-zinc-900"
          aria-label="Zamknij menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Unified Scrollable Body (prevents clipping on short landscape viewports) */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/* Primary Nav */}
        <nav
          className="shrink-0 space-y-1 px-3 py-4 landscape-compact:py-2"
          aria-label="Nawigacja główna"
        >
          <button
            type="button"
            onClick={() => {
              onNavigate('artifacts');
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors landscape-compact:py-1.5 ${
              activeSection === 'artifacts' && !selectedRepoFilter
                ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <Layers className="h-4 w-4 shrink-0" />
              <span>Wszystkie artefakty</span>
            </span>
            <span className="font-mono text-xs tabular-nums opacity-80">{readyCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigate('releases');
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors landscape-compact:py-1.5 ${
              activeSection === 'releases' && !selectedRepoFilter
                ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <Tag className="h-4 w-4 shrink-0" />
              <span>Wydania</span>
            </span>
            <span className="font-mono text-xs tabular-nums opacity-80">{releaseCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigate('apps');
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors landscape-compact:py-1.5 ${
              activeSection === 'apps'
                ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <FolderGit2 className="h-4 w-4 shrink-0" />
              <span>Moje aplikacje</span>
            </span>
            <span className="font-mono text-xs tabular-nums opacity-80">{trackedRepos.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigate('setup');
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors landscape-compact:py-1.5 ${
              activeSection === 'setup'
                ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Settings2 className="h-4 w-4 shrink-0" />
            <span>Konfiguracja i APK</span>
          </button>
        </nav>

        {/* Tracked Repositories List */}
        <div className="flex flex-1 flex-col border-t border-slate-200 px-3 pt-4 pb-3 landscape-compact:pt-2.5 dark:border-zinc-800/90">
          <div className="mb-2 flex items-center justify-between px-3">
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-500">
              Śledzone repozytoria
            </span>
            <button
              type="button"
              onClick={() => {
                onAddRepo();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
              title="Dodaj repozytorium"
              aria-label="Dodaj repozytorium"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-0.5">
            {trackedRepos.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-400 dark:text-zinc-600">
                Brak dodanych repozytoriów.
              </p>
            ) : (
              trackedRepos.map((repo) => {
                const repoRes = resultsByRepo.get(repo.fullName.toLowerCase());
                const repoReadyCount = repoRes
                  ? repoRes.artifacts.filter(
                      (a) => getExpiryInfo(a.expiresAt, a.expired).status !== 'expired',
                    ).length
                  : 0;
                const isSelected =
                  (activeSection === 'artifacts' || activeSection === 'releases') &&
                  selectedRepoFilter?.toLowerCase() === repo.fullName.toLowerCase();

                return (
                  <button
                    key={repo.fullName}
                    type="button"
                    onClick={() => {
                      onSelectRepo(repo.fullName);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors landscape-compact:py-1.5 ${
                      isSelected
                        ? 'bg-slate-200/80 font-medium text-slate-900 dark:bg-zinc-900 dark:text-zinc-100'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900/70 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="truncate font-mono">{repo.fullName}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-zinc-500">
                      {repoRes?.error ? '!' : repoReadyCount}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* GitHub Account Footer */}
      <div className="shrink-0 border-t border-slate-200 p-3 landscape-compact:p-2 dark:border-zinc-800/90">
        {authStatus?.connected && authStatus.user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-black">
            <div className="flex min-w-0 items-center gap-2.5">
              {authStatus.user.avatar_url && isSafeHttpsUrl(authStatus.user.avatar_url) ? (
                <img
                  src={authStatus.user.avatar_url}
                  alt={authStatus.user.login}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-zinc-800"
                />
              ) : (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-zinc-900 dark:text-zinc-200">
                  {authStatus.user.login.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
                  {authStatus.user.name || authStatus.user.login}
                </div>
                <div className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  @{authStatus.user.login}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onLogout()}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-zinc-500 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
              title="Wyloguj z GitHub"
              aria-label="Wyloguj z GitHub"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <GitHubConnectButton
            variant="sidebar"
            oauthConfigured={isNativeCapacitorApp() ? false : Boolean(authStatus?.oauthConfigured)}
            onConnected={onConnected}
            onOpenSetup={() => {
              onNavigate('setup');
            }}
            label={
              isNativeCapacitorApp()
                ? 'Zaloguj kodem GitHub'
                : authStatus?.serverTokenConfigured
                  ? 'Połącz własne konto GitHub'
                  : 'Połącz z GitHub'
            }
          />
        )}
      </div>
    </div>
  );
}
