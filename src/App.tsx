import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import {
  AlertTriangle,
  FolderGit2,
  FolderOpen,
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
  GitHubUser,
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
import {
  clearDirectoryHandle,
  downloadAndSaveToConfiguredTarget,
  loadDirectoryHandle,
  loadUnzipSettings,
  pickLocalUnzipDirectory,
  saveBytesToConfiguredTarget,
  saveUnzipSettings,
  shareExtractedArtifactFile,
  shareExtractedBytes,
  type UnzipFolderSettings,
} from './lib/folderUnzip';
import { AddRepoModal } from './components/AddRepoModal';
import { ArtifactTable } from './components/ArtifactTable';
import { AppsGroupedView } from './components/AppsGroupedView';
import { ArtifactContentsModal } from './components/ArtifactContentsModal';
import { GitHubConnectButton } from './components/GitHubConnectButton';
import { GitHubSetupView } from './components/GitHubSetupView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { apiUrl, isNativeCapacitorApp } from './lib/apiBase';
import { APP_VERSION_INFO } from './lib/appVersion';
import {
  extractArtifactFileDirect,
  fetchBatchArtifactsDirect,
} from './lib/directGithubClient';
import {
  clearDeviceSession,
  isDeviceSessionActive,
  restoreDeviceSession,
} from './lib/githubDeviceAuth';
import { clearLocalZipCache } from './lib/localZipService';

type ActiveSection = 'artifacts' | 'apps' | 'setup';
type StatusFilter = 'ready' | 'latest' | 'all' | 'expired';
type SortMode = 'newest' | 'largest' | 'name' | 'expiring';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [activeSection, setActiveSection] = useState<ActiveSection>('artifacts');
  const [selectedRepoFilter, setSelectedRepoFilter] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [inspectingArtifact, setInspectingArtifact] = useState<ArtifactItem | null>(null);

  const [unzipSettings, setUnzipSettings] = useState<UnzipFolderSettings>(() =>
    loadUnzipSettings(),
  );
  const [directoryHandle, setDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const [trackedRepos, setTrackedRepos] = useState<TrackedRepo[]>(() => loadTrackedRepos());
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [deviceUser, setDeviceUser] = useState<GitHubUser | null>(null);
  const [deviceSessionChecked, setDeviceSessionChecked] = useState<boolean>(() => !isNativeCapacitorApp());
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

  // Sync OLED dark mode class on <html>, <meta name="theme-color">, and Capacitor SystemBars
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff');
    }
    if (Capacitor.isNativePlatform()) {
      void SystemBars.show().catch(() => {});
      void SystemBars.setStyle({
        style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      }).catch(() => {});
    }
    saveTheme(theme);
  }, [theme]);

  // Persist tracked repos
  useEffect(() => {
    saveTrackedRepos(trackedRepos);
  }, [trackedRepos]);

  // Persist unzip folder settings
  useEffect(() => {
    saveUnzipSettings(unzipSettings);
  }, [unzipSettings]);

  // Restore saved FileSystemDirectoryHandle from IndexedDB
  useEffect(() => {
    let mounted = true;
    void loadDirectoryHandle().then((handle) => {
      if (mounted && handle) {
        setDirectoryHandle(handle);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const effectiveAuthStatus = useMemo<AuthStatusResponse | null>(() => {
    if (deviceUser) {
      return {
        connected: true,
        oauthConfigured: true,
        serverTokenConfigured: false,
        canDirectDownload: true,
        user: deviceUser,
        callbackUrl: '',
      };
    }
    return authStatus;
  }, [deviceUser, authStatus]);

  const useDirectMode = Boolean(deviceUser) || isNativeCapacitorApp();

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch(apiUrl('/api/auth/status'), { credentials: 'include' });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.toLowerCase().includes('application/json')) {
        const data = (await resp.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
    } catch {
      // Non-fatal on initial load (native APK runs standalone without backend)
    }
  }, []);

  const fetchAllArtifacts = useCallback(
    async (reposList: TrackedRepo[]) => {
      if (reposList.length === 0) {
        setResults([]);
        setGlobalError(null);
        return;
      }

      setLoadingArtifacts(true);
      setGlobalError(null);
      const repoNames = reposList.map((r) => r.fullName);

      // In native standalone mode (with Device Flow signed in) or direct-first APK, call GitHub directly
      if (isDeviceSessionActive() || (isNativeCapacitorApp() && !authStatus?.canDirectDownload)) {
        try {
          const directData = await fetchBatchArtifactsDirect(repoNames);
          setResults(directData.results);
          if (directData.rateLimit) {
            setRateLimit(directData.rateLimit);
          }
          setLoadingArtifacts(false);
          return;
        } catch {
          // Fall through to backend attempt if direct failed
        }
      }

      try {
        const query = encodeURIComponent(repoNames.join(','));
        const resp = await fetch(apiUrl(`/api/github/artifacts?repos=${query}`), {
          credentials: 'include',
        });
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.toLowerCase().includes('application/json')) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as BatchArtifactsResponse;
        setResults(data.results);
        if (data.rateLimit) {
          setRateLimit(data.rateLimit);
        }
      } catch {
        try {
          const directData = await fetchBatchArtifactsDirect(repoNames);
          setResults(directData.results);
          if (directData.rateLimit) {
            setRateLimit(directData.rateLimit);
          }
          if (!isNativeCapacitorApp()) {
            setGlobalError(
              'Backend serwera jest niedostępny — działam bezpośrednio przez publiczne api.github.com.',
            );
          }
        } catch {
          setGlobalError('Nie udało się pobrać artefaktów z GitHub API. Spróbuj odświeżyć za chwilę.');
        }
      } finally {
        setLoadingArtifacts(false);
      }
    },
    [authStatus?.canDirectDownload],
  );

  // Restore native Android Device Flow session on startup before initial artifact fetch
  useEffect(() => {
    let active = true;
    void restoreDeviceSession().then((restoredUser) => {
      if (!active) return;
      if (restoredUser) {
        setDeviceUser(restoredUser);
      }
      setDeviceSessionChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isNativeCapacitorApp()) {
      void fetchAuthStatus();
    } else if (deviceSessionChecked && !deviceUser) {
      // Optional backend check only if standalone Device Flow is not signed in
      void fetchAuthStatus();
    }
  }, [fetchAuthStatus, deviceSessionChecked, deviceUser]);

  useEffect(() => {
    if (!deviceSessionChecked) return;
    void fetchAllArtifacts(trackedRepos);
  }, [trackedRepos, fetchAllArtifacts, deviceSessionChecked, deviceUser]);

  const handleOAuthConnected = useCallback(async () => {
    await fetchAuthStatus();
    showToast('Połączono z GitHub. Pobieranie i auto-unzip są aktywne.');
    void fetchAllArtifacts(trackedRepos);
  }, [fetchAuthStatus, fetchAllArtifacts, trackedRepos, showToast]);

  const handleDeviceConnected = useCallback(
    (user: GitHubUser) => {
      setDeviceUser(user);
      setGlobalError(null);
      showToast(`Połączono bezpośrednio jako @${user.login} (bez backendu).`);
      void fetchAllArtifacts(trackedRepos);
    },
    [fetchAllArtifacts, trackedRepos, showToast],
  );

  const handleDeviceLogout = useCallback(async () => {
    await clearDeviceSession();
    clearLocalZipCache();
    setDeviceUser(null);
    showToast('Rozłączono konto GitHub na tym urządzeniu.');
  }, [showToast]);

  const handleLogout = async () => {
    if (deviceUser) {
      await handleDeviceLogout();
      return;
    }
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

  const handlePickDirectory = async () => {
    const result = await pickLocalUnzipDirectory();
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    setDirectoryHandle(result.handle);
    showToast(`Ustawiono folder docelowy: ${result.handle.name}`);
  };

  const handleClearDirectory = async () => {
    await clearDirectoryHandle();
    setDirectoryHandle(null);
    showToast('Przywrócono domyślny folder Pobrane przeglądarki.');
  };

  const handleDownloadUrl = useCallback(
    async (downloadUrl: string, fallbackFilename: string) => {
      const result = await downloadAndSaveToConfiguredTarget({
        downloadUrl,
        fallbackFilename,
        settings: unzipSettings,
        directoryHandle,
      });
      if (!result.ok) {
        showToast(result.error);
        return;
      }
      if (result.installStatus === 'launched') {
        showToast(`Uruchomiono instalator: ${result.filename}`);
      } else if (result.installMessage) {
        showToast(result.installMessage);
      } else if (directoryHandle || result.savedLocation.startsWith('Dokumenty/')) {
        showToast(`Zapisano: ${result.savedLocation}`);
      } else {
        showToast(`Rozpoczęto pobieranie: ${result.filename}`);
      }
    },
    [unzipSettings, directoryHandle, showToast],
  );

  const handleDownloadDirectEntry = useCallback(
    async (artifact: ArtifactItem, entryPath?: string) => {
      showToast(
        entryPath
          ? 'Pobieranie i rozpakowywanie wybranego pliku...'
          : 'Pobieranie archiwum bezpośrednio z GitHub...',
      );
      const extracted = await extractArtifactFileDirect(artifact, {
        autoUnzip: false,
        entryPath,
      });
      if (!extracted.ok) {
        showToast(extracted.error);
        return;
      }
      const saved = await saveBytesToConfiguredTarget({
        bytes: extracted.bytes,
        filename: extracted.filename,
        contentType: extracted.contentType,
        settings: unzipSettings,
        directoryHandle,
      });
      if (!saved.ok) {
        showToast(saved.error);
        return;
      }
      if (saved.installStatus === 'launched') {
        showToast(`Uruchomiono instalator: ${saved.filename}`);
      } else if (saved.installMessage) {
        showToast(saved.installMessage);
      } else {
        showToast(`Zapisano: ${saved.savedLocation}`);
      }
    },
    [unzipSettings, directoryHandle, showToast],
  );

  const handleShareDirectEntry = useCallback(
    async (artifact: ArtifactItem, entryPath?: string) => {
      showToast('Przygotowywanie pliku do udostępnienia...');
      const extracted = await extractArtifactFileDirect(artifact, {
        autoUnzip: !entryPath && unzipSettings.autoUnzip,
        entryPath,
      });
      if (!extracted.ok) {
        showToast(extracted.error);
        return;
      }
      const shared = await shareExtractedBytes({
        bytes: extracted.bytes,
        filename: extracted.filename,
        contentType: extracted.contentType,
      });
      if (!shared.ok) {
        showToast(shared.error);
        return;
      }
      showToast(`Udostępniono: ${shared.filename}`);
    },
    [unzipSettings.autoUnzip, showToast],
  );

  const handleDownloadArtifact = useCallback(
    async (artifact: ArtifactItem) => {
      if (isDeviceSessionActive()) {
        showToast(
          unzipSettings.autoUnzip
            ? 'Pobieranie i lokalne rozpakowywanie z GitHub...'
            : 'Pobieranie paczki ZIP z GitHub...',
        );
        const extracted = await extractArtifactFileDirect(artifact, {
          autoUnzip: unzipSettings.autoUnzip,
        });
        if (!extracted.ok) {
          showToast(extracted.error);
          return;
        }
        const saved = await saveBytesToConfiguredTarget({
          bytes: extracted.bytes,
          filename: extracted.filename,
          contentType: extracted.contentType,
          settings: unzipSettings,
          directoryHandle,
        });
        if (!saved.ok) {
          showToast(saved.error);
          return;
        }
        if (saved.installStatus === 'launched') {
          showToast(`Uruchomiono instalator: ${saved.filename}`);
        } else if (saved.installMessage) {
          showToast(saved.installMessage);
        } else {
          showToast(`Zapisano: ${saved.savedLocation}`);
        }
        return;
      }

      const base = apiUrl(artifact.directDownloadPath);
      const url = unzipSettings.autoUnzip ? `${base}?unzip=1` : base;
      await handleDownloadUrl(url, `${artifact.name}.zip`);
    },
    [unzipSettings, directoryHandle, handleDownloadUrl, showToast],
  );

  const handleShareUrl = useCallback(
    async (downloadUrl: string, fallbackFilename: string) => {
      const result = await shareExtractedArtifactFile({
        downloadUrl,
        fallbackFilename,
      });
      if (!result.ok) {
        showToast(result.error);
        return;
      }
      showToast(`Udostępniono: ${result.filename}`);
    },
    [showToast],
  );

  const handleShareArtifact = useCallback(
    async (artifact: ArtifactItem) => {
      if (isDeviceSessionActive()) {
        await handleShareDirectEntry(artifact);
        return;
      }
      const base = apiUrl(artifact.directDownloadPath);
      const url = unzipSettings.autoUnzip ? `${base}?unzip=1` : base;
      await handleShareUrl(url, `${artifact.name}.zip`);
    },
    [unzipSettings.autoUnzip, handleShareDirectEntry, handleShareUrl],
  );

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

  const repoErrors = useMemo(() => results.filter((r) => Boolean(r.error)), [results]);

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

  const canDirectDownload = Boolean(effectiveAuthStatus?.canDirectDownload);

  const breadcrumbSection =
    activeSection === 'setup'
      ? 'Konfiguracja i APK'
      : activeSection === 'apps'
        ? 'Moje aplikacje'
        : selectedRepoFilter
          ? selectedRepoFilter
          : 'Wszystkie artefakty';

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand Wordmark */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 landscape-compact:h-11 landscape-compact:px-4 dark:border-zinc-800/90">
        <button
          type="button"
          onClick={() => {
            setActiveSection('artifacts');
            setSelectedRepoFilter(null);
            setMobileMenuOpen(false);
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
          onClick={() => setMobileMenuOpen(false)}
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
              setActiveSection('artifacts');
              setSelectedRepoFilter(null);
              setMobileMenuOpen(false);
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
                setAddModalOpen(true);
                setMobileMenuOpen(false);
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
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors landscape-compact:py-1.5 ${
                      isSelected
                        ? 'bg-slate-200/80 font-medium text-slate-900 dark:bg-zinc-900 dark:text-zinc-100'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900/70 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="truncate font-mono">{repo.fullName}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-zinc-500">
                      {repoRes?.error ? '!' : readyCount}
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
        {effectiveAuthStatus?.connected && effectiveAuthStatus.user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-black">
            <div className="flex min-w-0 items-center gap-2.5">
              {effectiveAuthStatus.user.avatar_url &&
              isSafeHttpsUrl(effectiveAuthStatus.user.avatar_url) ? (
                <img
                  src={effectiveAuthStatus.user.avatar_url}
                  alt={effectiveAuthStatus.user.login}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-zinc-800"
                />
              ) : (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-zinc-900 dark:text-zinc-200">
                  {effectiveAuthStatus.user.login.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
                  {effectiveAuthStatus.user.name || effectiveAuthStatus.user.login}
                </div>
                <div className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  @{effectiveAuthStatus.user.login}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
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
            oauthConfigured={
              isNativeCapacitorApp() ? false : Boolean(effectiveAuthStatus?.oauthConfigured)
            }
            onConnected={() => void handleOAuthConnected()}
            onOpenSetup={() => {
              setActiveSection('setup');
              setMobileMenuOpen(false);
            }}
            label={
              isNativeCapacitorApp()
                ? 'Zaloguj kodem GitHub'
                : effectiveAuthStatus?.serverTokenConfigured
                  ? 'Połącz własne konto GitHub'
                  : 'Połącz z GitHub'
            }
          />
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-slate-50 text-slate-900 dark:bg-black dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-zinc-800/90 dark:bg-zinc-950">
        {sidebarContent}
      </aside>

      {/* Compact Landscape Navigation Rail (phones in landscape < lg, frees bottom vertical space) */}
      <nav
        aria-label="Nawigacja horyzontalna"
        className="sticky top-0 z-30 hidden h-dvh w-[68px] shrink-0 flex-col items-center justify-center gap-1 border-r border-slate-200 bg-white/95 py-2 pl-[env(safe-area-inset-left)] backdrop-blur-md landscape-compact:flex lg:hidden dark:border-zinc-800/90 dark:bg-zinc-950/95"
      >
        <button
          type="button"
          onClick={() => {
            setActiveSection('artifacts');
            setSelectedRepoFilter(null);
          }}
          className={`flex min-h-[48px] w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
            activeSection === 'artifacts'
              ? 'bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
              : 'text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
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
          className={`flex min-h-[48px] w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
            activeSection === 'apps'
              ? 'bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
              : 'text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
          }`}
        >
          <FolderGit2 className="h-5 w-5" />
          <span>Aplikacje</span>
        </button>

        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="flex min-h-[48px] w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-blue-400"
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
          className={`flex min-h-[48px] w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
            activeSection === 'setup'
              ? 'bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
              : 'text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
          }`}
        >
          <Settings2 className="h-5 w-5" />
          <span>Ustawienia</span>
        </button>
      </nav>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu boczne"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-dvh w-72 max-w-[85vw] border-r border-slate-200 bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] dark:border-zinc-800/90 dark:bg-zinc-950">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex min-h-12 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-3.5 pt-[env(safe-area-inset-top)] pr-[max(0.875rem,env(safe-area-inset-right))] backdrop-blur-xs sm:px-6 lg:min-h-14 lg:gap-6 landscape-compact:min-h-11 landscape-compact:px-4 dark:border-zinc-800/90 dark:bg-black/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden landscape-compact:h-9 landscape-compact:w-9 dark:text-zinc-300 dark:hover:bg-zinc-900"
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
                className="hidden whitespace-nowrap text-slate-500 transition-colors hover:text-slate-900 sm:inline dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                ArtefaktHub
              </button>
              <span className="hidden text-slate-300 sm:inline dark:text-zinc-700">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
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
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:px-3 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
              title="Odśwież listę artefaktów z GitHub Actions"
              aria-label="Odśwież artefakty"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingArtifacts ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Odśwież</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
              title={theme === 'dark' ? 'Przełącz na jasny motyw' : 'Przełącz na ciemny motyw OLED'}
              aria-label={theme === 'dark' ? 'Jasny motyw' : 'Ciemny motyw OLED'}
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
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 pt-5 pb-24 sm:space-y-6 sm:px-6 sm:pt-6 sm:pb-24 lg:pb-8 landscape-compact:space-y-3.5 landscape-compact:px-4 landscape-compact:pt-3 landscape-compact:pb-5">
          {/* Page Heading */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 landscape-compact:text-lg dark:text-zinc-100">
                {activeSection === 'setup'
                  ? 'Konfiguracja połączenia, Unzip i APK'
                  : activeSection === 'apps'
                    ? 'Śledzone aplikacje'
                    : selectedRepoFilter
                      ? selectedRepoFilter
                      : 'Gotowe artefakty z GitHub Actions'}
              </h1>
              <p className="mt-1 text-sm text-slate-500 landscape-compact:mt-0.5 landscape-compact:text-xs dark:text-zinc-400">
                {activeSection === 'setup'
                  ? 'Zarządzaj integracją GitHub OAuth, folderem rozpakowywania (QuickShare) i budowaniem Android APK.'
                  : activeSection === 'apps'
                    ? 'Najnowsze paczki i buildy z każdego repozytorium w przejrzystym podziale na aplikacje.'
                    : canDirectDownload
                      ? 'Wszystkie paczki buildów gotowe do pobrania i automatycznego rozpakowania jednym kliknięciem.'
                      : 'Podgląd publicznych artefaktów GitHub Actions. Połącz konto GitHub, aby pobierać i rozpakowywać paczki jednym kliknięciem.'}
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
              authStatus={effectiveAuthStatus}
              deviceUser={deviceUser}
              rateLimit={rateLimit}
              sampleRepo={trackedRepos[0]?.fullName}
              unzipSettings={unzipSettings}
              directoryName={directoryHandle?.name ?? null}
              onUpdateUnzipSettings={setUnzipSettings}
              onPickDirectory={handlePickDirectory}
              onClearDirectory={handleClearDirectory}
              onConnected={() => void handleOAuthConnected()}
              onDeviceConnected={handleDeviceConnected}
              onDeviceLogout={handleDeviceLogout}
              onLogout={() => void handleLogout()}
            />
          ) : (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 landscape-compact:grid-cols-4 landscape-compact:divide-y-0 dark:divide-zinc-800/90 dark:border-zinc-800/90 dark:bg-zinc-950">
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Śledzone aplikacje
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
                    {summaryStats.reposCount}
                  </div>
                </div>
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Gotowe artefakty
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
                    {summaryStats.readyCount}
                  </div>
                </div>
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Łączny rozmiar paczek
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
                    {formatBytes(summaryStats.totalBytes)}
                  </div>
                </div>
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Ostatnia kompilacja
                  </div>
                  <div className="mt-1 text-base font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-sm dark:text-zinc-100">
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
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-zinc-950 dark:text-red-400"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{globalError}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveSection('setup')}
                      className="text-xs font-medium underline"
                    >
                      Diagnostyka połączenia
                    </button>
                    <button
                      type="button"
                      onClick={() => void fetchAllArtifacts(trackedRepos)}
                      className="text-xs font-medium underline"
                    >
                      Spróbuj ponownie
                    </button>
                  </div>
                </div>
              )}

              {activeSection === 'artifacts' && repoErrors.length > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-zinc-950 dark:text-amber-300"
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
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Szukaj artefaktu, apki, gałęzi..."
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                        />
                      </div>

                      <div
                        className="inline-flex max-w-full items-center overflow-x-auto rounded-lg bg-slate-200/70 p-0.5 dark:border dark:border-zinc-800 dark:bg-zinc-950"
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
                                ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                                : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canDirectDownload && (
                        <>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={unzipSettings.autoUnzip}
                            onClick={() =>
                              setUnzipSettings((prev) => ({
                                ...prev,
                                autoUnzip: !prev.autoUnzip,
                              }))
                            }
                            className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                              unzipSettings.autoUnzip
                                ? 'border-blue-600/40 bg-blue-600/10 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900'
                            }`}
                            title="Automatycznie rozpakowuj pojedyncze pliki i instalatory (APK, EXE, DMG)"
                          >
                            <span
                              className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                                unzipSettings.autoUnzip
                                  ? 'bg-blue-600'
                                  : 'bg-slate-300 dark:bg-zinc-700'
                              }`}
                            >
                              <span
                                className={`h-3 w-3 rounded-full bg-white transition-transform ${
                                  unzipSettings.autoUnzip ? 'translate-x-3' : 'translate-x-0'
                                }`}
                              />
                            </span>
                            <span>Auto-unzip</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveSection('setup')}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
                            title="Ustaw folder docelowy rozpakowywania (np. QuickShare)"
                          >
                            <FolderOpen className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
                            <span className="max-w-[110px] truncate font-mono">
                              {directoryHandle
                                ? directoryHandle.name
                                : unzipSettings.flatInFolder
                                  ? 'Pobrane'
                                  : unzipSettings.subfolderName || 'Pobrane'}
                            </span>
                          </button>
                        </>
                      )}

                      <select
                        value={platformFilter}
                        onChange={(e) =>
                          setPlatformFilter(e.target.value as 'all' | ArtifactPlatform)
                        }
                        aria-label="Filtruj według platformy"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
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
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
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
                    autoUnzip={unzipSettings.autoUnzip}
                    hasCustomFolder={Boolean(directoryHandle)}
                    hasTrackedRepos={trackedRepos.length > 0}
                    onSelectRepo={(repoFullName) => setSelectedRepoFilter(repoFullName)}
                    onInspectContents={(artifact) => setInspectingArtifact(artifact)}
                    onDownloadArtifact={handleDownloadArtifact}
                    onShareArtifact={handleShareArtifact}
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
                  autoUnzip={unzipSettings.autoUnzip}
                  hasCustomFolder={Boolean(directoryHandle)}
                  onSelectRepo={(repoFullName) => {
                    setSelectedRepoFilter(repoFullName);
                    setActiveSection('artifacts');
                  }}
                  onInspectContents={(artifact) => setInspectingArtifact(artifact)}
                  onDownloadArtifact={handleDownloadArtifact}
                  onRemoveRepo={handleRemoveRepo}
                  onOpenAddModal={() => setAddModalOpen(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Bar (portrait / tall mobile < lg; hidden in compact landscape where Left Rail is active) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md landscape-compact:hidden lg:hidden dark:border-zinc-800/90 dark:bg-black/95"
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
                : 'text-slate-500 dark:text-zinc-500'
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
                : 'text-slate-500 dark:text-zinc-500'
            }`}
          >
            <FolderGit2 className="h-5 w-5" />
            <span>Aplikacje</span>
          </button>

          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-blue-600 dark:text-zinc-500 dark:hover:text-blue-400"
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
                : 'text-slate-500 dark:text-zinc-500'
            }`}
          >
            <Settings2 className="h-5 w-5" />
            <span>Ustawienia</span>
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
        connectedLogin={effectiveAuthStatus?.user?.login ?? null}
        useDirectMode={useDirectMode}
      />

      {/* ZIP Contents Inspector Modal */}
      <ArtifactContentsModal
        artifact={inspectingArtifact}
        useDirectMode={Boolean(deviceUser)}
        onClose={() => setInspectingArtifact(null)}
        onDownloadUrl={handleDownloadUrl}
        onShareUrl={handleShareUrl}
        onDownloadDirectEntry={handleDownloadDirectEntry}
        onShareDirectEntry={handleShareDirectEntry}
      />

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-20 z-50 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg lg:right-5 lg:bottom-5 landscape-compact:bottom-4 dark:border-zinc-800 dark:bg-zinc-100 dark:text-black"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
