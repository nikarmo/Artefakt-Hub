import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { AlertTriangle, Menu, Moon, Plus, Sun } from 'lucide-react';
import type { ArtifactItem, GitHubUser, RepoArtifactsResult, TrackedRepo } from './types/github';
import { formatRelativeTime, getExpiryInfo } from './lib/formatters';
import {
  DEFAULT_FILTERS,
  DEFAULT_RELEASE_FILTERS,
  filterArtifacts,
  type ArtifactFilters,
} from './lib/artifactFilters';
import {
  addTrackedRepos,
  applyTracks,
  groupReleases,
  sortPinned,
  tracksSource,
  type ReleaseGroup,
} from './lib/releases';
import { loadInstallRecords, saveInstallRecords } from './lib/appUpdates';
import {
  createBackup,
  parseBackup,
  readBackupFile,
  restoreRepos,
  saveBackupFile,
  shareBackupText,
  copyBackupText,
  backupMessage,
} from './lib/backup';
import {
  encryptBackup,
  encryptBackupAsText,
  isCutBackup,
  isEncryptedBackup,
} from './lib/backupCrypto';
import { findSharedRepo, type SharedRepo } from './lib/sharedLink';
import { canShareFiles } from './lib/fileActions';
import { loadTheme, loadTrackedRepos, saveTheme, saveTrackedRepos } from './lib/storage';
import {
  clearDirectoryHandle,
  loadDirectoryHandle,
  loadUnzipSettings,
  pickLocalUnzipDirectory,
  saveUnzipSettings,
  type DirHandleWithPerms,
  type UnzipFolderSettings,
} from './lib/folderUnzip';
import { isNativeCapacitorApp } from './lib/apiBase';
import {
  deviceSessionExpires,
  exportDeviceSession,
  importDeviceSession,
} from './lib/githubDeviceAuth';
import { ArtefaktNative, loadDeviceAbis } from './lib/nativeBridge';
import { useAndroidCompanion } from './hooks/useAndroidCompanion';
import { useAppUpdates } from './hooks/useAppUpdates';
import { useArtifacts } from './hooks/useArtifacts';
import { useBuildNotifications } from './hooks/useBuildNotifications';
import { useDownloads } from './hooks/useDownloads';
import { useGitHubSession } from './hooks/useGitHubSession';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useRefreshPhase } from './hooks/useRefreshPhase';
import { useSharedText } from './hooks/useSharedText';
import { AddRepoModal } from './components/AddRepoModal';
import { AndroidCompanionHint } from './components/AndroidCompanionHint';
import { AppsGroupedView } from './components/AppsGroupedView';
import { ArtifactContentsModal } from './components/ArtifactContentsModal';
import { ArtifactsToolbar } from './components/ArtifactsToolbar';
import { ArtifactTable } from './components/ArtifactTable';
import { BackupSection } from './components/BackupSection';
import { DownloadTray } from './components/DownloadTray';
import { GitHubSetupView } from './components/GitHubSetupView';
import { BottomTabBar, LandscapeRail, type ActiveSection } from './components/MobileNavigation';
import { LinkAppModal } from './components/LinkAppModal';
import { OfflineBanner } from './components/OfflineBanner';
import { PullToRefresh } from './components/PullToRefresh';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RefreshButton } from './components/RefreshButton';
import { ReleasesView } from './components/ReleasesView';
import { Sidebar } from './components/Sidebar';
import { SummaryStrip, type SummaryStats } from './components/SummaryStrip';
import { BuildsPanel } from './components/BuildsPanel';
import { UpdatesPanel } from './components/UpdatesPanel';

const SECTION_TITLES: Record<ActiveSection, { short: string | null; heading: string }> = {
  artifacts: { short: null, heading: 'Gotowe pliki z GitHub' },
  releases: { short: null, heading: 'Wydania (Releases)' },
  apps: { short: 'Moje aplikacje', heading: 'Śledzone aplikacje' },
  setup: { short: 'Ustawienia', heading: 'Ustawienia' },
};

interface Toast {
  message: string;
  onUndo?: () => void;
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [activeSection, setActiveSection] = useState<ActiveSection>('artifacts');
  const [selectedRepoFilter, setSelectedRepoFilter] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [inspectingArtifact, setInspectingArtifact] = useState<ArtifactItem | null>(null);
  const [filters, setFilters] = useState<ArtifactFilters>(DEFAULT_FILTERS);
  const [releaseFilters, setReleaseFilters] = useState<ArtifactFilters>(DEFAULT_RELEASE_FILTERS);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sharedRepo, setSharedRepo] = useState<SharedRepo | null>(null);
  /** Backup text received from another app. */
  const [incomingBackup, setIncomingBackup] = useState<{ text: string } | null>(null);
  const [linkingRepo, setLinkingRepo] = useState<TrackedRepo | null>(null);
  const [deviceAbis, setDeviceAbis] = useState<string[]>([]);
  const [unzipSettings, setUnzipSettings] = useState<UnzipFolderSettings>(loadUnzipSettings);
  const [directoryHandle, setDirectoryHandle] = useState<DirHandleWithPerms | null>(null);
  const [trackedRepos, setTrackedRepos] = useState<TrackedRepo[]>(loadTrackedRepos);

  // Pins and linked apps do not change what has to be fetched from GitHub.
  const fetchKey = trackedRepos
    .map((repo) => `${repo.fullName}:${repo.track ?? 'all'}`)
    .sort()
    .join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reposToFetch = useMemo(() => trackedRepos, [fetchKey]);
  const orderedRepos = useMemo(() => sortPinned(trackedRepos), [trackedRepos]);

  const showToast = useCallback((message: string) => setToast({ message }), []);
  const isOnline = useOnlineStatus();
  const session = useGitHubSession();
  const { status: authStatus, deviceUser } = session;
  const connected = Boolean(authStatus?.connected);
  const canDirectDownload = Boolean(authStatus?.canDirectDownload);

  const {
    results: fetchedResults,
    updatedAt: listUpdatedAt,
    repoUpdatedAt,
    stale,
    rateLimit,
    loading,
    error,
    refresh,
    refreshOnOpen,
    refreshRepo,
    forgetResults,
  } = useArtifacts({
    trackedRepos: reposToFetch,
    ready: session.ready,
    accountKey: authStatus?.user?.login ?? (connected ? 'connected' : ''),
    deviceSignedIn: Boolean(deviceUser),
    backendCanDownload: canDirectDownload && !deviceUser,
  });
  const results = useMemo(
    () => applyTracks(fetchedResults, trackedRepos),
    [fetchedResults, trackedRepos],
  );
  const updatedAt =
    (selectedRepoFilter && repoUpdatedAt[selectedRepoFilter.toLowerCase()]) || listUpdatedAt;
  const refreshPhase = useRefreshPhase(
    loading,
    Math.max(listUpdatedAt ?? 0, ...Object.values(repoUpdatedAt)),
  );
  const downloads = useDownloads({
    settings: unzipSettings,
    directoryHandle,
    trackedRepos,
    onMessage: showToast,
  });
  const notifications = useBuildNotifications(trackedRepos, results, showToast);

  // Theme on <html>, <meta name="theme-color"> and the Android system bars
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const barsColor = theme === 'dark' ? '#000000' : '#ffffff';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barsColor);
    if (Capacitor.isNativePlatform()) {
      void SystemBars.show().catch(() => {});
      void SystemBars.setStyle({
        style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      }).catch(() => {});
      void ArtefaktNative.setBarsColor({ color: barsColor }).catch(() => {});
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => saveTrackedRepos(trackedRepos), [trackedRepos]);
  useEffect(() => saveUnzipSettings(unzipSettings), [unzipSettings]);

  useEffect(() => {
    let mounted = true;
    void loadDirectoryHandle().then((handle) => {
      if (mounted && handle) setDirectoryHandle(handle);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.onUndo ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => void loadDeviceAbis().then(setDeviceAbis), []);

  const navigate = useCallback(
    (section: ActiveSection) => {
      setActiveSection(section);
      setSelectedRepoFilter(null);
      setMobileMenuOpen(false);
      if (section !== 'setup') refreshOnOpen();
    },
    [refreshOnOpen],
  );

  const selectRepo = useCallback(
    (repoFullName: string) => {
      const repo = trackedRepos.find(
        (item) => item.fullName.toLowerCase() === repoFullName.toLowerCase(),
      );
      setActiveSection((current) => {
        if (!repo) return 'artifacts';
        if (current === 'releases' && tracksSource(repo, 'release')) return current;
        return tracksSource(repo, 'actions') ? 'artifacts' : 'releases';
      });
      setSelectedRepoFilter(repoFullName);
      setMobileMenuOpen(false);
      void refreshRepo(repoFullName);
    },
    [refreshRepo, trackedRepos],
  );

  const clearIncomingBackup = useCallback(() => setIncomingBackup(null), []);
  const closeLinking = useCallback(() => setLinkingRepo(null), []);
  const openAddModal = useCallback(() => {
    setSharedRepo(null);
    setAddModalOpen(true);
    setMobileMenuOpen(false);
  }, []);

  const { refreshStatus, setDeviceUser } = session;
  const handleConnected = useCallback(async () => {
    await refreshStatus();
    refresh();
  }, [refreshStatus, refresh]);

  const handleDeviceConnected = useCallback(
    (user: GitHubUser) => {
      setDeviceUser(user);
      refresh();
      showToast(`Połączono z GitHub jako @${user.login}.`);
    },
    [setDeviceUser, refresh, showToast],
  );

  const handleLogout = async () => {
    try {
      await session.logout();
      forgetResults();
      refresh();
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

  const handleAddRepos = (newRepos: TrackedRepo[]) => {
    setTrackedRepos((prev) => addTrackedRepos(prev, newRepos));
    // Open the new repository right away, so its files (or a hint) are in sight.
    if (activeSection === 'releases' && newRepos.length === 1) {
      setSelectedRepoFilter(newRepos[0].fullName);
    }
    showToast(
      newRepos.length === 1
        ? `Dodano repozytorium ${newRepos[0].fullName}`
        : `Dodano repozytoria: ${newRepos.length}`,
    );
  };

  const handleRemoveRepo = (fullName: string) => {
    const isSame = (repo: TrackedRepo) => repo.fullName.toLowerCase() === fullName.toLowerCase();
    const index = trackedRepos.findIndex(isSame);
    const removed = trackedRepos[index];
    if (!removed) return;
    setTrackedRepos((prev) => prev.filter((repo) => !isSame(repo)));
    setToast({
      message: `Usunięto ${fullName}`,
      onUndo: () =>
        setTrackedRepos((prev) =>
          prev.some(isSame) ? prev : [...prev.slice(0, index), removed, ...prev.slice(index)],
        ),
    });
  };

  const handleUpdateRepo = (fullName: string, changes: Partial<TrackedRepo>) =>
    setTrackedRepos((prev) =>
      prev.map((repo) => (repo.fullName === fullName ? { ...repo, ...changes } : repo)),
    );

  useSharedText((text) => {
    setMobileMenuOpen(false);
    if (isEncryptedBackup(text) || isCutBackup(text)) {
      setAddModalOpen(false);
      navigate('setup');
      setIncomingBackup({ text });
      return;
    }
    const shared = findSharedRepo(text);
    if (!shared) {
      showToast('Udostępniony tekst nie zawiera adresu repozytorium GitHub.');
      return;
    }
    const known = trackedRepos.find(
      (repo) => repo.fullName.toLowerCase() === shared.fullName.toLowerCase(),
    );
    if (known) {
      setAddModalOpen(false);
      selectRepo(known.fullName);
      return;
    }
    setSharedRepo(shared);
    setAddModalOpen(true);
  });

  const backupContent = async (withLogin: boolean) =>
    createBackup(
      { repos: trackedRepos, settings: unzipSettings, installs: loadInstallRecords() },
      withLogin ? await exportDeviceSession() : null,
    );
  const handleSaveBackup = async (password: string, withLogin: boolean) => {
    try {
      const content = await backupContent(withLogin && Boolean(password));
      showToast(await saveBackupFile(password ? await encryptBackup(content, password) : content));
    } catch {
      showToast('Nie udało się zapisać kopii.');
    }
  };
  const handleSendBackup = async (
    password: string,
    withLogin: boolean,
    target: 'share' | 'copy',
  ) => {
    try {
      const message = backupMessage(
        await encryptBackupAsText(await backupContent(withLogin), password),
      );
      const result = await (target === 'share'
        ? shareBackupText(message)
        : copyBackupText(message));
      if (result) showToast(result);
    } catch {
      showToast(
        target === 'share'
          ? 'Nie udało się udostępnić kopii.'
          : 'Nie udało się skopiować kopii do schowka.',
      );
    }
  };
  const handleRestoreBackup = async (content: string | null, wasEncrypted: boolean) => {
    const backup = content === null ? null : parseBackup(content);
    if (!backup) {
      showToast(
        content && isCutBackup(content)
          ? 'Tekst kopii jest niepełny. Skopiuj całą wiadomość, razem z nawiasem ] na końcu.'
          : 'To nie jest kopia zapasowa ArtefaktHub.',
      );
      return;
    }
    const previous = {
      repos: trackedRepos,
      settings: unzipSettings,
      installs: loadInstallRecords(),
    };
    const isKnown = (uid: string, launchedAt: number) =>
      previous.installs.some((item) => item.uid === uid && item.launchedAt === launchedAt);
    saveInstallRecords([
      ...previous.installs,
      ...backup.installs.filter((item) => !isKnown(item.uid, item.launchedAt)),
    ]);
    setTrackedRepos(restoreRepos(trackedRepos, backup.repos));
    setUnzipSettings((prev) => ({ ...prev, ...backup.settings }));
    const message = `Wczytano kopię, repozytoria: ${backup.repos.length}.`;
    const onUndo = () => {
      saveInstallRecords(previous.installs);
      setTrackedRepos(previous.repos);
      setUnzipSettings(previous.settings);
    };
    setToast({ message, onUndo });

    // A readable file could come from anyone, so it must not sign in to an account.
    if (!backup.session || !wasEncrypted || !isNativeCapacitorApp()) return;
    const login = await importDeviceSession(backup.session);
    if (login.status === 'connected') session.setDeviceUser(login.user);
    const loginMessage = {
      connected: login.status === 'connected' ? `Zalogowano jako @${login.user.login}.` : '',
      kept: 'Pozostajesz na obecnym koncie GitHub.',
      rejected: 'Zapisane logowanie wygasło, zaloguj się ponownie.',
      offline: 'Brak połączenia z GitHub: wczytaj kopię ponownie, aby się zalogować.',
    }[login.status];
    setToast({ message: `${message} ${loginMessage}`, onUndo });
  };

  const resultsByRepo = useMemo(
    () => new Map(results.map((item) => [item.repoFullName.toLowerCase(), item])),
    [results],
  );

  const allFiles = useMemo(() => results.flatMap((item) => item.artifacts), [results]);
  const buildArtifacts = useMemo(
    () => allFiles.filter((item) => item.source === 'actions'),
    [allFiles],
  );
  const releaseFiles = useMemo(
    () => allFiles.filter((item) => item.source === 'release'),
    [allFiles],
  );
  const repoErrors = useMemo(
    () => [...resultsByRepo.values()].filter((item) => item.error),
    [resultsByRepo],
  );
  const builds = useMemo(
    () =>
      stale || !isOnline
        ? []
        : results
            .filter(
              (item) =>
                !selectedRepoFilter ||
                item.repoFullName.toLowerCase() === selectedRepoFilter.toLowerCase(),
            )
            .flatMap((item) =>
              (item.buildRuns ?? []).map((run) => ({ ...run, repoFullName: item.repoFullName })),
            )
            .sort(
              (a, b) =>
                Number(a.state === 'failed') - Number(b.state === 'failed') ||
                Date.parse(b.since) - Date.parse(a.since),
            ),
    [results, selectedRepoFilter, stale, isOnline],
  );
  const hiddenCount = useMemo(
    () =>
      [...resultsByRepo.entries()]
        .filter(([name]) => !selectedRepoFilter || name === selectedRepoFilter.toLowerCase())
        .reduce((sum, [, item]) => sum + (item.hiddenCount ?? 0), 0),
    [resultsByRepo, selectedRepoFilter],
  );

  const releaseRepos = useMemo(
    () => trackedRepos.filter((repo) => tracksSource(repo, 'release')),
    [trackedRepos],
  );
  const readyBuildCount = useMemo(
    () =>
      buildArtifacts.filter(
        (item) => getExpiryInfo(item.expiresAt, item.expired).status !== 'expired',
      ).length,
    [buildArtifacts],
  );

  const summaryStats = useMemo<SummaryStats>(() => {
    const files =
      activeSection === 'releases'
        ? releaseFiles
        : activeSection === 'artifacts'
          ? buildArtifacts
          : allFiles;
    const ready = files.filter(
      (item) => getExpiryInfo(item.expiresAt, item.expired).status !== 'expired',
    );
    return {
      reposCount:
        activeSection === 'releases'
          ? releaseRepos.length
          : activeSection === 'artifacts'
            ? trackedRepos.filter((repo) => tracksSource(repo, 'actions')).length
            : trackedRepos.length,
      readyCount: ready.length,
      totalBytes: ready.reduce((sum, item) => sum + item.sizeInBytes, 0),
      latestTimestamp: files.reduce<string | null>(
        (latest, item) =>
          !latest || Date.parse(item.createdAt) > Date.parse(latest) ? item.createdAt : latest,
        null,
      ),
    };
  }, [activeSection, allFiles, buildArtifacts, releaseFiles, releaseRepos, trackedRepos]);

  const filteredArtifacts = useMemo(
    () => filterArtifacts(buildArtifacts, filters, selectedRepoFilter),
    [buildArtifacts, filters, selectedRepoFilter],
  );
  const releases = useMemo(
    () =>
      groupReleases(
        releaseFiles,
        releaseFilters,
        selectedRepoFilter,
        isNativeCapacitorApp(),
        deviceAbis,
      ),
    [releaseFiles, releaseFilters, selectedRepoFilter, deviceAbis],
  );
  const reposWithoutReleaseFiles = useMemo(
    () =>
      releaseRepos
        .filter((repo) => {
          const result = resultsByRepo.get(repo.fullName.toLowerCase());
          return (
            result && !result.error && !result.artifacts.some((item) => item.source === 'release')
          );
        })
        .map((repo) => repo.fullName),
    [releaseRepos, resultsByRepo],
  );
  const isInSelectedRepo = (item: ArtifactItem) =>
    !selectedRepoFilter || item.repoFullName.toLowerCase() === selectedRepoFilter.toLowerCase();
  const selectedRepo = trackedRepos.find((repo) => repo.fullName === selectedRepoFilter);
  const selectedResult = selectedRepo && resultsByRepo.get(selectedRepo.fullName.toLowerCase());
  const lacksApk =
    activeSection === 'releases' &&
    !loading &&
    (isNativeCapacitorApp() || releaseFilters.platformFilter === 'android') &&
    Boolean(selectedResult && !selectedResult.error) &&
    !releaseFiles.some((item) => isInSelectedRepo(item) && /\.apk$/i.test(item.name));
  const companion = useAndroidCompanion(lacksApk && selectedRepo ? selectedRepo.fullName : null);
  const companionTracked = releaseRepos.some(
    (repo) => repo.fullName.toLowerCase() === companion?.full_name.toLowerCase(),
  );
  const openCompanion = () => {
    if (!companion) return;
    if (companionTracked) {
      selectRepo(companion.full_name);
      return;
    }
    handleAddRepos([
      {
        fullName: companion.full_name,
        owner: companion.owner,
        name: companion.name,
        description: companion.description,
        private: companion.private,
        htmlUrl: companion.html_url,
        addedAt: new Date().toISOString(),
        track: 'releases',
      },
    ]);
  };
  const { updates, installed } = useAppUpdates(allFiles, trackedRepos, deviceAbis);
  const getNotes = (release: ReleaseGroup) =>
    resultsByRepo.get(release.repoFullName.toLowerCase())?.releaseNotes?.[release.tag];
  /** Shows the files of an update that the user has to choose from. */
  const openUpdateFiles = (artifact: ArtifactItem) => {
    if (artifact.source === 'release') {
      setReleaseFilters(DEFAULT_RELEASE_FILTERS);
      setActiveSection('releases');
    } else {
      setFilters(DEFAULT_FILTERS);
      setActiveSection('artifacts');
    }
    setSelectedRepoFilter(artifact.repoFullName);
  };

  const folderLabel =
    directoryHandle?.name ??
    (unzipSettings.flatInFolder ? 'Pobrane' : unzipSettings.subfolderName || 'Pobrane');

  const sidebar = (
    <Sidebar
      activeSection={activeSection}
      selectedRepoFilter={selectedRepoFilter}
      trackedRepos={orderedRepos}
      resultsByRepo={resultsByRepo}
      readyCount={readyBuildCount}
      releaseCount={releaseFiles.length}
      authStatus={authStatus}
      onNavigate={navigate}
      onSelectRepo={selectRepo}
      onAddRepo={openAddModal}
      onClose={() => setMobileMenuOpen(false)}
      onConnected={handleConnected}
      onLogout={() => void handleLogout()}
    />
  );

  return (
    <div className="flex min-h-dvh bg-slate-50 text-slate-900 dark:bg-black dark:text-zinc-100">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-zinc-800/90 dark:bg-zinc-950">
        {sidebar}
      </aside>

      <LandscapeRail activeSection={activeSection} onNavigate={navigate} onAddRepo={openAddModal} />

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
            {sidebar}
          </aside>
        </div>
      )}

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
                onClick={() => navigate('artifacts')}
                className="hidden whitespace-nowrap text-slate-500 transition-colors hover:text-slate-900 sm:inline dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                ArtefaktHub
              </button>
              <span className="hidden text-slate-300 sm:inline dark:text-zinc-700">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-zinc-100">
                {SECTION_TITLES[activeSection].short ??
                  selectedRepoFilter ??
                  (activeSection === 'releases' ? 'Wszystkie wydania' : 'Wszystkie artefakty')}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block">
              <PWAInstallButton variant="compact" />
            </div>

            <RefreshButton
              loading={loading}
              phase={refreshPhase}
              disabled={trackedRepos.length === 0}
              onClick={refresh}
            />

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
              onClick={openAddModal}
              className="hidden h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>Dodaj aplikację</span>
            </button>
          </div>
        </header>

        <PullToRefresh
          enabled={
            activeSection !== 'setup' &&
            trackedRepos.length > 0 &&
            !mobileMenuOpen &&
            !addModalOpen &&
            !linkingRepo &&
            !inspectingArtifact
          }
          loading={loading}
          onRefresh={refresh}
        />

        {/* Main Workspace Viewport */}
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 pt-5 pb-24 sm:space-y-6 sm:px-6 sm:pt-6 sm:pb-24 lg:pb-8 landscape-compact:space-y-3.5 landscape-compact:px-4 landscape-compact:pt-3 landscape-compact:pb-5">
          {/* Page Heading */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight break-words text-slate-900 landscape-compact:text-lg dark:text-zinc-100">
                {selectedRepoFilter ?? SECTION_TITLES[activeSection].heading}
              </h1>
              {activeSection !== 'setup' && (
                <p
                  className={`mt-1 text-sm landscape-compact:mt-0.5 landscape-compact:text-xs ${
                    stale || !isOnline
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {updatedAt
                    ? `${stale || !isOnline ? 'Zapisana kopia listy, stan' : 'Aktualizacja'}: ${formatRelativeTime(new Date(updatedAt).toISOString())}`
                    : 'Pobieranie listy plików...'}
                </p>
              )}
            </div>

            {(activeSection === 'artifacts' || activeSection === 'releases') &&
              selectedRepoFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedRepoFilter(null)}
                  className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Pokaż ze wszystkich aplikacji
                </button>
              )}
          </div>

          {selectedRepo &&
            (activeSection === 'artifacts' || activeSection === 'releases') &&
            tracksSource(selectedRepo, 'actions') &&
            tracksSource(selectedRepo, 'release') && (
              <div
                role="tablist"
                aria-label="Rodzaj plików"
                className="inline-flex rounded-lg bg-slate-200/70 p-0.5 dark:border dark:border-zinc-800 dark:bg-zinc-950"
              >
                {(['artifacts', 'releases'] as const).map((section) => (
                  <button
                    key={section}
                    type="button"
                    role="tab"
                    aria-selected={activeSection === section}
                    onClick={() => setActiveSection(section)}
                    className={`min-h-[36px] rounded-md px-4 text-xs font-medium transition-colors ${
                      activeSection === section
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {section === 'artifacts' ? 'Artefakty' : 'Wydania'}
                  </button>
                ))}
              </div>
            )}

          {activeSection === 'setup' ? (
            <GitHubSetupView
              authStatus={authStatus}
              deviceUser={deviceUser}
              rateLimit={rateLimit}
              sampleRepo={trackedRepos[0]?.fullName}
              unzipSettings={unzipSettings}
              directoryName={directoryHandle?.name ?? null}
              backup={
                <BackupSection
                  login={
                    deviceUser ? { name: deviceUser.login, expires: deviceSessionExpires() } : null
                  }
                  incoming={incomingBackup}
                  onIncomingTaken={clearIncomingBackup}
                  onSave={handleSaveBackup}
                  onSend={handleSendBackup}
                  onRestore={handleRestoreBackup}
                  readFile={readBackupFile}
                />
              }
              notificationsEnabled={notifications.enabled}
              onToggleNotifications={notifications.toggle}
              onUpdateUnzipSettings={setUnzipSettings}
              onPickDirectory={handlePickDirectory}
              onClearDirectory={handleClearDirectory}
              onConnected={handleConnected}
              onDeviceConnected={handleDeviceConnected}
              onDeviceLogout={handleLogout}
              onLogout={() => void handleLogout()}
            />
          ) : (
            <>
              <UpdatesPanel
                updates={updates}
                onShowFiles={openUpdateFiles}
                onInstall={(artifact) => downloads.download(artifact, { install: true })}
              />
              {activeSection !== 'releases' && <BuildsPanel builds={builds} />}
              <SummaryStrip stats={summaryStats} />

              {/* Error Notices */}
              {error && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-zinc-950 dark:text-red-400"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('setup')}
                      className="text-xs font-medium underline"
                    >
                      Diagnostyka połączenia
                    </button>
                    <button
                      type="button"
                      onClick={() => refresh()}
                      className="text-xs font-medium underline"
                    >
                      Spróbuj ponownie
                    </button>
                  </div>
                </div>
              )}

              {activeSection !== 'apps' && !stale && repoErrors.length > 0 && (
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
                        onClick={() => navigate('setup')}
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
                  <ArtifactsToolbar
                    filters={filters}
                    onChange={(changes) => setFilters((prev) => ({ ...prev, ...changes }))}
                    canDirectDownload={canDirectDownload}
                    autoUnzip={unzipSettings.autoUnzip}
                    folderLabel={folderLabel}
                    onToggleAutoUnzip={() =>
                      setUnzipSettings((prev) => ({ ...prev, autoUnzip: !prev.autoUnzip }))
                    }
                    onOpenSetup={() => navigate('setup')}
                  />
                  <ArtifactTable
                    artifacts={filteredArtifacts}
                    loading={loading}
                    canDirectDownload={canDirectDownload}
                    autoUnzip={unzipSettings.autoUnzip}
                    hasCustomFolder={Boolean(directoryHandle)}
                    hasTrackedRepos={trackedRepos.length > 0}
                    hiddenByFilters={
                      filteredArtifacts.length === 0
                        ? buildArtifacts.filter(isInSelectedRepo).length
                        : 0
                    }
                    onClearFilters={() => setFilters({ ...DEFAULT_FILTERS, statusFilter: 'all' })}
                    onSelectRepo={selectRepo}
                    onInspectContents={setInspectingArtifact}
                    onDownloadArtifact={downloads.download}
                    onShareArtifact={downloads.share}
                    onOpenAddModal={openAddModal}
                    onCopySuccess={showToast}
                  />
                  {hiddenCount > 0 && (
                    <p className="text-center text-xs text-slate-500 dark:text-zinc-400">
                      Starsze artefakty, których tu nie widać: {hiddenCount}. Znajdziesz je na
                      stronie GitHub Actions.
                    </p>
                  )}
                </>
              ) : activeSection === 'releases' ? (
                <>
                  <ArtifactsToolbar
                    releases
                    filters={releaseFilters}
                    onChange={(changes) => setReleaseFilters((prev) => ({ ...prev, ...changes }))}
                    canDirectDownload={canDirectDownload}
                    autoUnzip={unzipSettings.autoUnzip}
                    folderLabel={folderLabel}
                    onToggleAutoUnzip={() => {}}
                    onOpenSetup={() => navigate('setup')}
                  />
                  {companion && (
                    <AndroidCompanionHint
                      companionName={companion.full_name}
                      alreadyTracked={companionTracked}
                      onOpen={openCompanion}
                    />
                  )}
                  <ReleasesView
                    releases={releases}
                    getNotes={getNotes}
                    loading={loading}
                    emptyRepos={selectedRepoFilter ? [] : reposWithoutReleaseFiles}
                    hasReleaseRepos={releaseRepos.length > 0}
                    hiddenByFilters={
                      releases.length === 0 ? releaseFiles.filter(isInSelectedRepo).length : 0
                    }
                    onClearFilters={() => setReleaseFilters(DEFAULT_RELEASE_FILTERS)}
                    canShare={canShareFiles() && (canDirectDownload || isNativeCapacitorApp())}
                    busyIds={downloads.busyIds}
                    onDownload={downloads.download}
                    onShare={downloads.share}
                    onSelectRepo={selectRepo}
                    onAddRepo={openAddModal}
                    onMessage={showToast}
                  />
                  <p className="text-center text-xs text-slate-500 dark:text-zinc-400">
                    Lista obejmuje 10 ostatnich wydań każdego repozytorium.
                  </p>
                </>
              ) : (
                <AppsGroupedView
                  trackedRepos={orderedRepos}
                  resultsByRepo={resultsByRepo}
                  loading={loading}
                  canDirectDownload={canDirectDownload}
                  autoUnzip={unzipSettings.autoUnzip}
                  hasCustomFolder={Boolean(directoryHandle)}
                  onSelectRepo={selectRepo}
                  onInspectContents={setInspectingArtifact}
                  onDownloadArtifact={downloads.download}
                  onRemoveRepo={handleRemoveRepo}
                  deviceAbis={deviceAbis}
                  onUpdateRepo={handleUpdateRepo}
                  onLinkApp={isNativeCapacitorApp() ? setLinkingRepo : undefined}
                  getInstalledVersion={(name) => installed.get(name)?.versionName}
                  onOpenAddModal={openAddModal}
                />
              )}
            </>
          )}
        </main>
      </div>

      <BottomTabBar activeSection={activeSection} onNavigate={navigate} onAddRepo={openAddModal} />

      <AddRepoModal
        open={addModalOpen}
        defaultTrack={sharedRepo?.track ?? (activeSection === 'releases' ? 'releases' : 'all')}
        initialInput={sharedRepo?.fullName ?? ''}
        onClose={() => setAddModalOpen(false)}
        trackedRepos={trackedRepos}
        onAddRepos={handleAddRepos}
        canLoadOwnRepos={connected}
        connectedLogin={authStatus?.user?.login ?? null}
        useDirectMode={Boolean(deviceUser) || isNativeCapacitorApp()}
      />

      {linkingRepo && (
        <LinkAppModal
          repo={linkingRepo}
          onClose={closeLinking}
          onChoose={(installedApp) => {
            handleUpdateRepo(linkingRepo.fullName, { installedApp });
            closeLinking();
          }}
        />
      )}

      {inspectingArtifact && (
        <ArtifactContentsModal
          artifact={inspectingArtifact}
          onClose={() => setInspectingArtifact(null)}
          onDownload={downloads.download}
          onShare={downloads.share}
        />
      )}

      <div className="fixed right-4 bottom-20 left-4 z-50 flex flex-col items-end gap-2 lg:right-5 lg:bottom-5 landscape-compact:bottom-4 pointer-events-none">
        <DownloadTray downloads={downloads.active} onCancel={downloads.cancel} />
        <div role="status" aria-live="polite">
          {toast && (
            <div className="rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs flex items-center gap-3 font-medium text-white shadow-lg dark:border-zinc-800 dark:bg-zinc-100 dark:text-black">
              <span className="min-w-0 break-words">{toast.message}</span>
              {toast.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onUndo?.();
                    setToast(null);
                  }}
                  className="pointer-events-auto -my-2 min-h-[44px] shrink-0 px-1 font-semibold text-blue-300 dark:text-blue-700"
                >
                  Cofnij
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
