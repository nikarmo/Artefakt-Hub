import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderCheck,
  FolderOpen,
  Loader2,
  LogOut,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AuthStatusResponse, GitHubUser, RateLimitInfo } from '../types/github';
import { formatExactDate } from '../lib/formatters';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  sanitizeFolderName,
  supportsDirectoryPicker,
  type UnzipFolderSettings,
} from '../lib/folderUnzip';
import { CollapsibleSection } from './CollapsibleSection';
import { GitHubConnectButton } from './GitHubConnectButton';
import { GitHubDeviceLoginCard } from './GitHubDeviceLoginCard';
import { PWAInstallButton } from './PWAInstallButton';
import {
  getApiBaseUrl,
  getDefaultApiBaseUrl,
  loadCustomApiBaseUrl,
  saveCustomApiBaseUrl,
} from '../lib/apiBase';
import {
  runConnectionDiagnostics,
  type ConnectionDiagnosticReport,
} from '../lib/connectionDiagnostics';
import { APP_VERSION_INFO } from '../lib/appVersion';

interface GitHubSetupViewProps {
  authStatus: AuthStatusResponse | null;
  deviceUser: GitHubUser | null;
  rateLimit: RateLimitInfo;
  sampleRepo?: string;
  unzipSettings: UnzipFolderSettings;
  directoryName: string | null;
  /** Backup of the repository list. */
  backup: ReactNode;
  notificationsEnabled: boolean;
  onToggleNotifications: () => Promise<void>;
  onUpdateUnzipSettings: (next: UnzipFolderSettings) => void;
  onPickDirectory: () => Promise<void>;
  onClearDirectory: () => Promise<void>;
  onConnected: () => void;
  onDeviceConnected: (user: GitHubUser) => void;
  onDeviceLogout: () => Promise<void>;
  onLogout: () => void;
}

export function GitHubSetupView({
  authStatus,
  deviceUser,
  rateLimit,
  sampleRepo,
  unzipSettings,
  directoryName,
  backup,
  notificationsEnabled,
  onToggleNotifications,
  onUpdateUnzipSettings,
  onPickDirectory,
  onClearDirectory,
  onConnected,
  onDeviceConnected,
  onDeviceLogout,
  onLogout,
}: GitHubSetupViewProps) {
  const [copiedField, setCopiedField] = useState<'homepage' | 'callback' | 'diagReport' | null>(
    null,
  );
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() => loadCustomApiBaseUrl());
  const [backendUrlMsg, setBackendUrlMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagReport, setDiagReport] = useState<ConnectionDiagnosticReport | null>(null);
  const { isInstalled, isNativeApp } = usePWAInstall();

  const defaultBackendUrl = getDefaultApiBaseUrl();
  const activeBackendUrl = getApiBaseUrl();

  const handleRunDiagnostics = async () => {
    setDiagRunning(true);
    try {
      const report = await runConnectionDiagnostics(sampleRepo);
      setDiagReport(report);
    } finally {
      setDiagRunning(false);
    }
  };

  const handleSaveBackendUrl = () => {
    const res = saveCustomApiBaseUrl(backendUrlInput);
    if (!res.ok) {
      setBackendUrlMsg({ type: 'err', text: res.error });
      return;
    }
    setBackendUrlInput(res.value);
    setBackendUrlMsg({
      type: 'ok',
      text: res.value
        ? `Zapisano adres serwera: ${res.value}`
        : 'Przywrócono domyślny adres serwera.',
    });
    onConnected();
  };

  const homepageUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : (authStatus?.callbackUrl || '').replace(/\/auth\/callback\/?$/, '');

  const callbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : authStatus?.callbackUrl || '';

  const handleCopy = async (field: 'homepage' | 'callback' | 'diagReport', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current));
      }, 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const effectiveTargetPreview = isNativeApp
    ? unzipSettings.flatInFolder || !unzipSettings.subfolderName
      ? 'Dokumenty/<plik>'
      : `Dokumenty/${unzipSettings.subfolderName}/<plik>`
    : directoryName
      ? unzipSettings.flatInFolder || !unzipSettings.subfolderName
        ? `${directoryName}/<plik>`
        : `${directoryName}/${unzipSettings.subfolderName}/<plik>`
      : 'Pobrane (domyślny folder przeglądarki)';

  const canPickFolder = supportsDirectoryPicker();

  return (
    <div className="max-w-3xl space-y-6">
      {/* Standalone Android Device Flow Login (Zero Backend Required) */}
      {isNativeApp && (
        <GitHubDeviceLoginCard
          deviceUser={deviceUser}
          onDeviceConnected={onDeviceConnected}
          onDeviceLogout={onDeviceLogout}
        />
      )}

      {/* Connection Status Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Status połączenia z GitHub
            </h2>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
              Połączenie konta GitHub (przez Device Flow na Androidzie albo backend na Web)
              odblokowuje bezpośrednie pobieranie, lokalne rozpakowywanie paczek, dostęp do
              prywatnych repozytoriów oraz limit 5000 zapytań na godzinę.
            </p>
          </div>

          {!isNativeApp &&
            (authStatus?.connected ? (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-0 sm:h-9 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Rozłącz konto</span>
              </button>
            ) : (
              <GitHubConnectButton
                oauthConfigured={Boolean(authStatus?.oauthConfigured)}
                onConnected={onConnected}
              />
            ))}
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-sm sm:grid-cols-3 dark:border-zinc-800/90">
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Status sesji</dt>
            <dd className="mt-1 font-medium text-slate-900 dark:text-zinc-100">
              {deviceUser
                ? `Samodzielny APK (@${deviceUser.login})`
                : authStatus?.connected
                  ? `Połączono (${authStatus.user?.login ? `@${authStatus.user.login}` : 'OAuth'})`
                  : authStatus?.serverTokenConfigured
                    ? 'Bez logowania (repozytoria publiczne)'
                    : 'Tryb publiczny (bez logowania)'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Pobieranie i rozpakowanie</dt>
            <dd
              className={`mt-1 font-medium ${
                authStatus?.canDirectDownload
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {authStatus?.canDirectDownload
                ? deviceUser
                  ? 'Aktywne (lokalnie w APK)'
                  : 'Aktywne'
                : 'Wymaga połączenia GitHub'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Limit GitHub API</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-zinc-100">
              {rateLimit.remaining !== null && rateLimit.limit !== null
                ? `${rateLimit.remaining} / ${rateLimit.limit}`
                : '—'}
              {rateLimit.resetAt && (
                <span className="mt-0.5 block font-sans text-xs font-normal text-slate-500 dark:text-zinc-400">
                  Reset: {formatExactDate(rateLimit.resetAt)}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* On-Demand Connection Diagnostics */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Diagnostyka połączenia
            </h2>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
              Sprawdź połączenie z GitHub API, status trybu samodzielnego Device Flow oraz
              ewentualny serwer backendu.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            {diagReport && (
              <button
                type="button"
                onClick={() => void handleCopy('diagReport', diagReport.rawText)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                {copiedField === 'diagReport' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Skopiowano</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Kopiuj raport</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunDiagnostics()}
              disabled={diagRunning}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
            >
              {diagRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Activity className="h-3.5 w-3.5" />
              )}
              <span>{diagRunning ? 'Testowanie...' : 'Testuj połączenie'}</span>
            </button>
          </div>
        </div>

        {diagReport && (
          <div className="mt-5 space-y-3 border-t border-slate-200 pt-5 dark:border-zinc-800/90">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-zinc-800 dark:bg-black dark:text-zinc-200">
              <div className="font-medium text-slate-900 dark:text-zinc-100">Diagnoza</div>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-zinc-300">
                {diagReport.diagnosis}
              </p>
            </div>

            <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 dark:divide-zinc-800/90 dark:border-zinc-800/90">
              {diagReport.checks.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2.5 bg-white px-3.5 py-2.5 text-xs dark:bg-black"
                >
                  {item.status === 'ok' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : item.status === 'warn' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900 dark:text-zinc-100">
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-slate-600 dark:text-zinc-300">{item.summary}</div>
                    {item.details && (
                      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        {item.details}
                      </pre>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Unzip & Target Folder (QuickShare) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Rozpakowywanie (Unzip) i folder docelowy / QuickShare
            </h2>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
              Rozpakuj pobrane artefakty (np. <code className="font-mono">.apk</code>,{' '}
              <code className="font-mono">.exe</code>, <code className="font-mono">.dmg</code>) od
              razu bez archiwum ZIP i zapisuj je w wybranym folderze obserwowanym przez QuickShare.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={unzipSettings.autoUnzip}
            onClick={() =>
              onUpdateUnzipSettings({
                ...unzipSettings,
                autoUnzip: !unzipSettings.autoUnzip,
              })
            }
            className={`inline-flex min-h-[40px] shrink-0 self-start items-center gap-2 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-0 sm:h-9 ${
              unzipSettings.autoUnzip
                ? 'border-blue-600/40 bg-blue-600/10 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-zinc-800 dark:bg-black dark:text-zinc-300'
            }`}
          >
            <span
              className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                unzipSettings.autoUnzip ? 'bg-blue-600' : 'bg-slate-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`h-3 w-3 rounded-full bg-white transition-transform ${
                  unzipSettings.autoUnzip ? 'translate-x-3' : 'translate-x-0'
                }`}
              />
            </span>
            <span>Auto-unzip: {unzipSettings.autoUnzip ? 'Włączone' : 'Wyłączone'}</span>
          </button>
        </div>

        <div className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-zinc-800/90">
          {/* Selected local folder (File System Access API) */}
          {!isNativeApp && (
            <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-black">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-zinc-100">
                  {directoryName ? (
                    <FolderCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <FolderOpen className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" />
                  )}
                  <span>
                    {directoryName
                      ? `Wybrany folder lokalny: ${directoryName}`
                      : 'Brak przypiętego folderu lokalnego (zapis do Pobrane)'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  {canPickFolder
                    ? 'Wskaż np. folder QuickShare — aplikacja zapisze rozpakowane pliki bezpośrednio w nim.'
                    : 'Bezpośredni zapis do folderu działa w Chrome/Edge (otwartym w osobnej karcie) oraz w aplikacji Android APK.'}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {directoryName && (
                  <button
                    type="button"
                    onClick={() => void onClearDirectory()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    title="Usuń przypięty folder"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Resetuj</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onPickDirectory()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{directoryName ? 'Zmień folder' : 'Wybierz folder'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Subfolder & Flat mode setting */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="unzip-subfolder-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
              >
                Domyślny podfolder rozpakowywania
              </label>
              <input
                id="unzip-subfolder-input"
                type="text"
                disabled={unzipSettings.flatInFolder}
                value={unzipSettings.subfolderName}
                onChange={(e) =>
                  onUpdateUnzipSettings({
                    ...unzipSettings,
                    subfolderName: sanitizeFolderName(e.target.value),
                  })
                }
                placeholder="ArtefaktHub"
                className="mt-1.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:opacity-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-100 dark:placeholder:text-zinc-600"
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                Używany wewnątrz wybranego folderu lokalnego oraz w Android APK (
                <code className="font-mono">Dokumenty/</code>).
              </p>
            </div>

            <div className="flex flex-col justify-between gap-2">
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Struktura zapisu i auto-instalacja
                </span>
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={unzipSettings.flatInFolder}
                    onChange={(e) =>
                      onUpdateUnzipSettings({
                        ...unzipSettings,
                        flatInFolder: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-zinc-700 dark:bg-black"
                  />
                  <span>Zapisuj płasko bez podfolderu (od razu widoczne w QuickShare)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={unzipSettings.autoInstallApk}
                    onChange={(e) =>
                      onUpdateUnzipSettings({
                        ...unzipSettings,
                        autoInstallApk: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-zinc-700 dark:bg-black"
                  />
                  <span>
                    Uruchamiaj instalator Androida od razu po rozpakowaniu pliku{' '}
                    <code className="font-mono">.apk</code>
                  </span>
                </label>
              </div>

              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Docelowa ścieżka:{' '}
                <code className="font-mono text-slate-800 dark:text-zinc-200">
                  {effectiveTargetPreview}
                </code>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Background notifications */}
      {isNativeApp && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
          <label className="flex cursor-pointer items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-base font-semibold text-slate-900 dark:text-zinc-100">
                Powiadomienia o nowych buildach
              </span>
              <span className="mt-1 block text-sm text-slate-500 dark:text-zinc-400">
                Android sprawdza śledzone repozytoria mniej więcej co godzinę, także przy zamkniętej
                aplikacji.
              </span>
            </span>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={() => void onToggleNotifications()}
              className="h-5 w-5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-zinc-700 dark:bg-black"
            />
          </label>
        </section>
      )}

      {backup}

      {/* Version and installation */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <dl className="text-sm">
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Zainstalowana wersja</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-zinc-100">
              {APP_VERSION_INFO.fullLabel}
            </dd>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              {APP_VERSION_INFO.buildDate
                ? `Build: ${formatExactDate(APP_VERSION_INFO.buildDate)}`
                : 'Wersjonowanie SemVer z package.json + numer builda CI.'}
            </p>
          </div>
        </dl>
        {!isNativeApp && !isInstalled && <PWAInstallButton variant="full" />}
      </section>

      {isNativeApp && (
        <CollapsibleSection title="Własny serwer backendu" hint="Opcjonalne">
          {/* Backend Server URL for Mobile APK */}
          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="backend-url-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
              >
                Adres serwera backendu (dla aplikacji Android APK)
              </label>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                Potrzebny tylko bez logowania kodem GitHub. Po zalogowaniu aplikacja łączy się z
                GitHubem bezpośrednio.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="backend-url-input"
                type="url"
                value={backendUrlInput}
                onChange={(e) => {
                  setBackendUrlInput(e.target.value);
                  setBackendUrlMsg(null);
                }}
                placeholder={defaultBackendUrl || homepageUrl}
                className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-black dark:text-zinc-100 dark:placeholder:text-zinc-600"
              />
              <div className="flex shrink-0 items-center gap-2">
                {backendUrlInput && (
                  <button
                    type="button"
                    onClick={() => {
                      saveCustomApiBaseUrl('');
                      setBackendUrlInput('');
                      setBackendUrlMsg({
                        type: 'ok',
                        text: 'Przywrócono domyślny adres serwera.',
                      });
                      onConnected();
                    }}
                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    Domyślny
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveBackendUrl}
                  className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                >
                  Zapisz adres
                </button>
              </div>
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              Aktywny backend:{' '}
              <code className="font-mono text-slate-700 dark:text-zinc-300">
                {activeBackendUrl || homepageUrl}
              </code>
            </div>
            {backendUrlMsg && (
              <p
                className={`text-xs ${
                  backendUrlMsg.type === 'err'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {backendUrlMsg.text}
              </p>
            )}
          </div>
        </CollapsibleSection>
      )}

      {!isNativeApp && (
        <CollapsibleSection
          title="Jak skonfigurować logowanie GitHub na serwerze"
          hint="Instrukcja dla osoby, która uruchamia ArtefaktHub"
        >
          <ol className="space-y-4 text-sm text-slate-700 dark:text-zinc-300">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
                01.
              </span>
              <div className="space-y-1">
                <p>
                  Otwórz panel deweloperski GitHub i wybierz{' '}
                  <strong className="font-medium text-slate-900 dark:text-zinc-100">
                    New OAuth App
                  </strong>
                  .
                </p>
                <a
                  href="https://github.com/settings/developers"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>github.com/settings/developers</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </li>

            <li className="flex gap-3">
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
                02.
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                <p>
                  Wypełnij pola adresów w formularzu GitHub OAuth App (dla bieżącego środowiska Dev
                  / podglądu lub po publikacji dla adresu Shared):
                </p>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Homepage URL
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-black">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800 dark:text-zinc-200">
                      {homepageUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('homepage', homepageUrl)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
                    >
                      {copiedField === 'homepage' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Skopiowano</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Kopiuj</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Authorization callback URL
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-black">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800 dark:text-zinc-200">
                      {callbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('callback', callbackUrl)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
                    >
                      {copiedField === 'callback' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Skopiowano</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Kopiuj</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Wskazówka: GitHub OAuth App pozwala na jeden adres callback na aplikację. Do
                  testów w podglądzie (Dev) podaj powyższy adres Homepage URL oraz ten sam adres z
                  końcówką <code className="font-mono">/auth/callback</code>, a po opublikowaniu
                  aplikacji zaktualizuj oba pola do adresu wersji Shared.
                </p>
              </div>
            </li>

            <li className="flex gap-3">
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
                03.
              </span>
              <div className="space-y-1.5">
                <p>
                  Dodaj zmienne środowiskowe w AI Studio w{' '}
                  <strong className="font-medium text-slate-900 dark:text-zinc-100">
                    Settings &gt; Secrets
                  </strong>
                  :
                </p>
                <div className="space-y-1 font-mono text-xs text-slate-600 dark:text-zinc-400">
                  <div>GITHUB_CLIENT_ID — Client ID z GitHub OAuth App</div>
                  <div>GITHUB_CLIENT_SECRET — Client Secret z GitHub OAuth App</div>
                </div>
              </div>
            </li>
          </ol>
        </CollapsibleSection>
      )}

      {!isNativeApp && (
        <CollapsibleSection
          title="Token serwera (GITHUB_TOKEN)"
          hint={authStatus?.serverTokenConfigured ? 'Ustawiony' : 'Opcjonalny'}
        >
          <div className="space-y-3 text-sm text-slate-600 dark:text-zinc-300">
            <p>
              Pozwala odwiedzającym pobierać artefakty z repozytoriów publicznych bez logowania i
              podnosi limit zapytań do 5000 na godzinę. Do repozytoriów prywatnych serwer nigdy go
              nie użyje: wymagają one zalogowania się na własne konto.
            </p>
            <p>
              Wystarczy token z dostępem{' '}
              <strong className="font-medium text-slate-900 dark:text-zinc-100">
                Public repositories (read-only)
              </strong>
              . Zapisz go w sekretach serwera pod nazwą{' '}
              <code className="font-mono text-xs">GITHUB_TOKEN</code>.
            </p>
            <a
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              <span>Utwórz token na GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </CollapsibleSection>
      )}
    </div>
  );
}
