import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FolderGit2,
  Layers,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  X,
} from 'lucide-react';
import type {
  ArtifactItem,
  ArtifactPlatform,
  AuthStatusResponse,
  BatchArtifactsResponse,
  RateLimitInfo,
  RepoArtifactsResult,
  TrackedRepo,
} from './types/github';
import {
  formatBytes,
  formatRelativeTime,
  getExpiryInfo,
  isSafeHttpsUrl,
} from './lib/formatters';
import {
  loadTheme,
  loadTrackedRepos,
  saveTheme,
  saveTrackedRepos,
} from './lib/storage';
import { AddRepoModal } from './components/AddRepoModal';
import { ArtifactTable } from './components/ArtifactTable';
import { AppsGroupedView } from './components/AppsGroupedView';
import { GitHubConnectButton } from './components/GitHubConnectButton';
import { GitHubSetupView } from './components/GitHubSetupView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { apiUrl } from './lib/apiBase';

type ActiveSection = 'artifacts' | 'apps' | 'setup';
type StatusFilter = 'ready' | 'latest' | 'all' | 'expired';
type SortMode = 'newest' | 'largest' | 'name' | 'expiring';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [activeSection, setActiveSection] = useState<ActiveSection>('artifacts');
  const [selectedRepoFilter, setSelectedRepoFilter] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [trackedRepos, setTrackedRepos] = useState<TrackedRepo[]>(() => loadTrackedRepos());
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [results, setResults] = useState<RepoArtifactsResult[]>([]);
  const [rateLimit, setRateLimit] = useState<RateLimitInfo>({
    remaining: null,
    limit: null,
    resetAt: null,
  });
  const [loadingArtifacts, setLoadingArtifacts] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ready');
  const [platformFilter, setPlatformFilter] = useState<'all' | ArtifactPlatform>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Persist tracked repos
  useEffect(() => {
    saveTrackedRepos(trackedRepos);
  }, [trackedRepos]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch(apiUrl('/api/auth/status'), { credentials: 'include' });
      if (resp.ok) {
        const data = (await resp.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  const fetchAllArtifacts = useCallback(async (reposList: TrackedRepo[]) => {
    if (reposList.length === 0) {
      setResults([]);
      setGlobalError(null);
      return;
    }

    setLoadingArtifacts(true);
    setGlobalError(null);
    try {
      const query = encodeURIComponent(reposList.map((r) => r.fullName).join(','));
      const resp = await fetch(apiUrl(`/api/github/artifacts?repos=${query}`), {
        credentials: 'include',
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as BatchArtifactsResponse;
      setResults(data.results);
      if (data.rateLimit) {
        setRateLimit(data.rateLimit);
      }
    } catch {
      setGlobalError('Nie udało się pobrać artefaktów z GitHub API. Spróbuj odświeżyć za chwilę.');
    } finally {
      setLoadingArtifacts(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    void fetchAllArtifacts(trackedRepos);
  }, [trackedRepos, fetchAllArtifacts]);

  const handleOAuthConnected = useCallback(async () => {
    await fetchAuthStatus();
    showToast('Połączono z GitHub. Bezpośrednie pobieranie ZIP jest aktywne.');
    void fetchAllArtifacts(trackedRepos);
  }, [fetchAuthStatus, fetchAllArtifacts, trackedRepos, showToast]);

  const handleLogout = async () => {
    try {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
      await fetchAuthStatus();
      showToast('Rozłączono konto GitHub.');
    } catch {
      showToast('Nie udało się wylogować.');
    }
  };

  const handleAddRepos = (newRepos: TrackedRepo[]) => {
    setTrackedRepos((prev) => {
      const existing = new Set(prev.map((r) => r.fullName.toLowerCase()));
      const additions = newRepos.filter((r) => !existing.has(r.fullName.toLowerCase()));
      if (additions.length === 0) return prev;
      return [...additions, ...prev];
    });
    showToast(
      newRepos.length === 1
        ? `Dodano repozytorium ${newRepos[0].fullName}`
        : `Dodano ${newRepos.length} repozytoriów`,
    );
  };

  const handleRemoveRepo = (fullName: string) => {
    setTrackedRepos((prev) =>
      prev.filter((r) => r.fullName.toLowerCase() !== fullName.toLowerCase()),
    );
    if (selectedRepoFilter?.toLowerCase() === fullName.toLowerCase()) {
      setSelectedRepoFilter(null);
    }
    showToast(`Usunięto ${fullName} z listy śledzonych.`);
  };

  // Indexed results & aggregated artifacts
  const resultsByRepo = useMemo(() => {
    const map = new Map<string, RepoArtifactsResult>();
    for (const item of results) {
      map.set(item.repoFullName.toLowerCase(), item);
    }
    return map;
  }, [results]);

  const allArtifacts = useMemo<ArtifactItem[]>(() => {
    const combined: ArtifactItem[] = [];
    for (const repoResult of results) {
      for (const item of repoResult.artifacts) {
        combined.push(item);
      }
    }
    return combined;
  }, [results]);

  const repoErrors = useMemo(
    () => results.filter((r) => Boolean(r.error)),
    [results],
  );

  // Summary metrics
  const summaryStats = useMemo(() => {
    let readyCount = 0;
    let totalBytes = 0;
    let latestTimestamp: string | null = null;
    let latestMs = 0;

    for (const item of allArtifacts) {
      const expiry = getExpiryInfo(item.expiresAt, item.expired);
      if (expiry.status !== 'expired') {
        readyCount += 1;
        totalBytes += item.sizeInBytes;
      }
      const createdMs = new Date(item.createdAt).getTime();
      if (Number.isFinite(createdMs) && createdMs > latestMs) {
        latestMs = createdMs;
        latestTimestamp = item.createdAt;
      }
    }

    return {
      reposCount: trackedRepos.length,
      readyCount,
      totalBytes,
      latestTimestamp,
    };
  }, [allArtifacts, trackedRepos.length]);

  // Filtered & sorted artifacts for main table
  const filteredArtifacts = useMemo(() => {
    let list = [...allArtifacts];

    if (selectedRepoFilter) {
      const target = selectedRepoFilter.toLowerCase();
      list = list.filter((a) => a.repoFullName.toLowerCase() === target);
    }

    if (statusFilter === 'ready' || statusFilter === 'latest') {
      list = list.filter((a) => getExpiryInfo(a.expiresAt, a.expired).status !== 'expired');
    } else if (statusFilter === 'expired') {
      list = list.filter((a) => getExpiryInfo(a.expiresAt, a.expired).status === 'expired');
    }

    if (platformFilter !== 'all') {
      list = list.filter((a) => a.platform === platformFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.repoFullName.toLowerCase().includes(q) ||
          (a.headBranch && a.headBranch.toLowerCase().includes(q)) ||
          (a.headSha && a.headSha.toLowerCase().includes(q)),
      );
    }

    // Sort first so "latest per app/name" keeps the newest build
    list.sort((a, b) => {
      if (sortMode === 'largest') return b.sizeInBytes - a.sizeInBytes;
      if (sortMode === 'name') return a.name.localeCompare(b.name, 'pl');
      if (sortMode === 'expiring') {
        return new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    if (statusFilter === 'latest') {
      const seen = new Set<string>();
      const deduped: ArtifactItem[] = [];
      for (const item of list) {
        const key = `${item.repoFullName.toLowerCase()}::${item.name.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(item);
        }
      }
      return deduped;
    }

    return list;
  }, [allArtifacts, selectedRepoFilter, statusFilter, platformFilter, searchQuery, sortMode]);

  const canDirectDownload = Boolean(authStatus?.canDirectDownload);

  const breadcrumbSection =
    activeSection === 'setup'
      ? 'Konfiguracja GitHub'
      : activeSection === 'apps'
        ? 'Moje aplikacje'
        : selectedRepoFilter
          ? selectedRepoFilter
          : 'Wszystkie artefakty';

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand Wordmark */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setActiveSection('artifacts');
            setSelectedRepoFilter(null);
            setMobileMenuOpen(false);
          }}
          className="font-display text-base font-bold tracking-tight whitespace-nowrap text-slate-900 dark:text-slate-100"
        >
          ArtefaktHub
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
          aria-label="Zamknij menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Nav */}
      <nav className="space-y-1 px-3 py-4" aria-label="Nawigacja główna">
        <button
          type="button"
          onClick={() => {
            setActiveSection('artifacts');
            setSelectedRepoFilter(null);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            activeSection === 'artifacts' && !selectedRepoFilter
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
          }`}
        >
          <span className="flex items-center gap-2.5 whitespace-nowrap">
            <Layers className="h-4 w-4 shrink-0" />
            <span>Wszystkie artefakty</span>
          </span>
          <span className="font-mono text-xs tabular-nums opacity-80">
            {summaryStats.readyCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection('apps');
            setSelectedRepoFilter(null);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            activeSection === 'apps'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
          }`}
        >
          <span className="flex items-center gap-2.5 whitespace-nowrap">
            <FolderGit2 className="h-4 w-4 shrink-0" />
            <span>Moje aplikacje</span>
          </span>
          <span className="font-mono text-xs tabular-nums opacity-80">
            {trackedRepos.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection('setup');
            setSelectedRepoFilter(null);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
            activeSection === 'setup'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
          }`}
        >
          <Settings2 className="h-4 w-4 shrink-0" />
          <span>Konfiguracja i APK</span>
        </button>
      </nav>

      {/* Tracked Repositories List */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-slate-200 px-3 pt-4 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between px-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Śledzone repozytoria
          </span>
          <button
            type="button"
            onClick={() => {
              setAddModalOpen(true);
              setMobileMenuOpen(false);
            }}
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            title="Dodaj repozytorium"
            aria-label="Dodaj repozytorium"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto pb-3">
          {trackedRepos.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
              Brak dodanych repozytoriów.
            </p>
          ) : (
            trackedRepos.map((repo) => {
              const repoRes = resultsByRepo.get(repo.fullName.toLowerCase());
              const readyCount = repoRes
                ? repoRes.artifacts.filter(
                    (a) => getExpiryInfo(a.expiresAt, a.expired).status !== 'expired',
                  ).length
                : 0;
              const isSelected =
                activeSection === 'artifacts' &&
                selectedRepoFilter?.toLowerCase() === repo.fullName.toLowerCase();

              return (
                <button
                  key={repo.fullName}
                  type="button"
                  onClick={() => {
                    setActiveSection('artifacts');
                    setSelectedRepoFilter(repo.fullName);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-slate-200/80 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="truncate font-mono">{repo.fullName}</span>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                    {repoRes?.error ? '!' : readyCount}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* GitHub Account Footer */}
      <div className="shrink-0 border-t border-slate-200 p-3 dark:border-slate-800">
        {authStatus?.connected && authStatus.user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex min-w-0 items-center gap-2.5">
              {authStatus.user.avatar_url && isSafeHttpsUrl(authStatus.user.avatar_url) ? (
                <img
                  src={authStatus.user.avatar_url}
                  alt={authStatus.user.login}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {authStatus.user.login.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                  {authStatus.user.name || authStatus.user.login}
                </div>
                <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  @{authStatus.user.login}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              title="Wyloguj z GitHub"
              aria-label="Wyloguj z GitHub"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <GitHubConnectButton
            variant="sidebar"
            oauthConfigured={Boolean(authStatus?.oauthConfigured)}
            onConnected={() => void handleOAuthConnected()}
            onOpenSetup={() => {
              setActiveSection('setup');
              setMobileMenuOpen(false);
            }}
            label={
              authStatus?.serverTokenConfigured
                ? 'Połącz własne konto GitHub'
                : 'Połącz z GitHub'
            }
          />
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu boczne"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        {/* Top Bar (Contextual Breadcrumb + Clean Utility Actions + 1 Primary CTA) */}
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-3.5 backdrop-blur-xs sm:px-6 lg:h-14 lg:gap-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Otwórz nawigację"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Ścieżka" className="flex min-w-0 items-center gap-2 text-sm">
              <button
                type="button"
                onClick={() => {
                  setActiveSection('artifacts');
                  setSelectedRepoFilter(null);
                }}
                className="hidden whitespace-nowrap text-slate-500 transition-colors hover:text-slate-900 sm:inline dark:text-slate-400 dark:hover:text-slate-100"
              >
                ArtefaktHub
              </button>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {breadcrumbSection}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block">
              <PWAInstallButton variant="compact" />
            </div>

            <button
              type="button"
              onClick={() => void fetchAllArtifacts(trackedRepos)}
              disabled={loadingArtifacts || trackedRepos.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:px-3 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              title="Odśwież listę artefaktów z GitHub Actions"
              aria-label="Odśwież artefakty"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingArtifacts ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Odśwież</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              title={theme === 'dark' ? 'Przełącz na jasny motyw' : 'Przełącz na ciemny motyw'}
              aria-label={theme === 'dark' ? 'Jasny motyw' : 'Ciemny motyw'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="hidden h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>Dodaj aplikację</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 pt-5 pb-24 sm:space-y-6 sm:px-6 sm:py-6 lg:pb-8">
          {/* Page Heading */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {activeSection === 'setup'
                  ? 'Konfiguracja połączenia GitHub'
                  : activeSection === 'apps'
                    ? 'Śledzone aplikacje'
                    : selectedRepoFilter
                      ? selectedRepoFilter
                      : 'Gotowe artefakty z GitHub Actions'}
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {activeSection === 'setup'
                  ? 'Zarządzaj integracją GitHub OAuth, limitami zapytań i uprawnieniami pobierania.'
                  : activeSection === 'apps'
                    ? 'Najnowsze paczki i buildy z każdego repozytorium w przejrzystym podziale na aplikacje.'
                    : canDirectDownload
                      ? 'Wszystkie paczki buildów z Twoich repozytoriów gotowe do pobrania jednym kliknięciem.'
                      : 'Podgląd publicznych artefaktów GitHub Actions. Połącz konto GitHub, aby pobierać paczki ZIP bezpośrednio i przeglądać prywatne repozytoria.'}
              </p>
            </div>

            {activeSection === 'artifacts' && selectedRepoFilter && (
              <button
                type="button"
                onClick={() => setSelectedRepoFilter(null)}
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Pokaż ze wszystkich aplikacji
              </button>
            )}
          </div>

          {activeSection === 'setup' ? (
            <GitHubSetupView
              authStatus={authStatus}
              rateLimit={rateLimit}
              onConnected={() => void handleOAuthConnected()}
              onLogout={() => void handleLogout()}
            />
          ) : (
            <>
              {/* Summary Strip (Flat 4-column metric bar with hairline dividers) */}
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Śledzone aplikacje
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {summaryStats.reposCount}
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Gotowe artefakty
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {summaryStats.readyCount}
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Łączny rozmiar paczek
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatBytes(summaryStats.totalBytes)}
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Ostatnia kompilacja
                  </div>
                  <div className="mt-1 text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {summaryStats.latestTimestamp
                      ? formatRelativeTime(summaryStats.latestTimestamp)
                      : '—'}
                  </div>
                </div>
              </div>

              {/* Error Notices */}
              {globalError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{globalError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchAllArtifacts(trackedRepos)}
                    className="shrink-0 text-xs font-medium underline"
                  >
                    Spróbuj ponownie
                  </button>
                </div>
              )}

              {activeSection === 'artifacts' && repoErrors.length > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        Część repozytoriów zwróciła błąd ({repoErrors.length}):{' '}
                        {repoErrors.map((e) => `${e.repoFullName} — ${e.error}`).join(' · ')}
                      </span>
                    </span>
                    {!canDirectDownload && (
                      <button
                        type="button"
                        onClick={() => setActiveSection('setup')}
                        className="shrink-0 font-medium underline"
                      >
                        Skonfiguruj GitHub
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeSection === 'artifacts' ? (
                <>
                  {/* Filter & Search Toolbar */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-1 flex-wrap items-center gap-2.5">
                      <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Szukaj artefaktu, apki, gałęzi..."
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div
                        className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800/90"
                        role="tablist"
                        aria-label="Filtr statusu artefaktów"
                      >
                        {(
                          [
                            { id: 'ready', label: 'Gotowe' },
                            { id: 'latest', label: 'Najnowsze' },
                            { id: 'all', label: 'Wszystkie' },
                            { id: 'expired', label: 'Wygasłe' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === tab.id}
                            onClick={() => setStatusFilter(tab.id)}
                            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                              statusFilter === tab.id
                                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={platformFilter}
                        onChange={(e) =>
                          setPlatformFilter(e.target.value as 'all' | ArtifactPlatform)
                        }
                        aria-label="Filtruj według platformy"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value="all">Wszystkie platformy</option>
                        <option value="android">Android (APK / AAB)</option>
                        <option value="ios">iOS (IPA)</option>
                        <option value="windows">Windows (EXE / MSI)</option>
                        <option value="macos">macOS (DMG / PKG)</option>
                        <option value="linux">Linux (AppImage / DEB)</option>
                        <option value="web">Web / Dist</option>
                        <option value="other">Inne archiwa</option>
                      </select>

                      <select
                        value={sortMode}
                        onChange={(e) => setSortMode(e.target.value as SortMode)}
                        aria-label="Sortowanie"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value="newest">Sortuj: Najnowsze</option>
                        <option value="largest">Sortuj: Największe</option>
                        <option value="expiring">Sortuj: Wygasające wkrótce</option>
                        <option value="name">Sortuj: Nazwa A–Z</option>
                      </select>
                    </div>
                  </div>

                  {/* Unified Artifact Table */}
                  <ArtifactTable
                    artifacts={filteredArtifacts}
                    loading={loadingArtifacts}
                    canDirectDownload={canDirectDownload}
                    hasTrackedRepos={trackedRepos.length > 0}
                    onSelectRepo={(repoFullName) => setSelectedRepoFilter(repoFullName)}
                    onOpenAddModal={() => setAddModalOpen(true)}
                    onCopySuccess={showToast}
                  />
                </>
              ) : (
                <AppsGroupedView
                  trackedRepos={trackedRepos}
                  resultsByRepo={resultsByRepo}
                  loading={loadingArtifacts}
                  canDirectDownload={canDirectDownload}
                  onSelectRepo={(repoFullName) => {
                    setSelectedRepoFilter(repoFullName);
                    setActiveSection('artifacts');
                  }}
                  onRemoveRepo={handleRemoveRepo}
                  onOpenAddModal={() => setAddModalOpen(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Bar (< lg) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => {
              setActiveSection('artifacts');
              setSelectedRepoFilter(null);
            }}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeSection === 'artifacts'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Layers className="h-5 w-5" />
            <span>Artefakty</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveSection('apps');
              setSelectedRepoFilter(null);
            }}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeSection === 'apps'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FolderGit2 className="h-5 w-5" />
            <span>Aplikacje</span>
          </button>

          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
          >
            <Plus className="h-5 w-5" />
            <span>Dodaj</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveSection('setup');
              setSelectedRepoFilter(null);
            }}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeSection === 'setup'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Settings2 className="h-5 w-5" />
            <span>APK / GitHub</span>
          </button>
        </div>
      </nav>

      {/* Add Repo Modal */}
      <AddRepoModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        trackedRepos={trackedRepos}
        onAddRepos={handleAddRepos}
        canLoadOwnRepos={canDirectDownload}
        connectedLogin={authStatus?.user?.login ?? null}
      />

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-20 z-50 rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg lg:right-5 lg:bottom-5 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
