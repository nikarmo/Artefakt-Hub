import { useState } from 'react';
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
  Smartphone,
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
  onUpdateUnzipSettings,
  onPickDirectory,
  onClearDirectory,
  onConnected,
  onDeviceConnected,
  onDeviceLogout,
  onLogout,
}: GitHubSetupViewProps) {
  const [copiedField, setCopiedField] = useState<
    'homepage' | 'callback' | 'tokenName' | 'diagReport' | null
  >(null);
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

  const handleCopy = async (
    field: 'homepage' | 'callback' | 'tokenName' | 'diagReport',
    value: string,
  ) => {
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
      <GitHubDeviceLoginCard
        deviceUser={deviceUser}
        onDeviceConnected={onDeviceConnected}
        onDeviceLogout={onDeviceLogout}
      />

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
                    ? 'Aktywny token serwerowy'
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

      {/* Mobile PWA & Android APK Pipeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Wersja mobilna (PWA) i Android APK
            </h2>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
              ArtefaktHub działa jako instalowalna aplikacja PWA oraz posiada skonfigurowany
              projekt Capacitor i workflow GitHub Actions automatycznie budujący plik Android APK.
            </p>
          </div>

          <div className="shrink-0 self-start">
            {isNativeApp ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Smartphone className="h-4 w-4" />
                <span>Android APK · {APP_VERSION_INFO.shortLabel}</span>
              </span>
            ) : isInstalled ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Smartphone className="h-4 w-4" />
                <span>PWA · {APP_VERSION_INFO.shortLabel}</span>
              </span>
            ) : (
              <PWAInstallButton variant="full" />
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-sm sm:grid-cols-3 dark:border-zinc-800/90">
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
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Workflow GitHub Actions</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 dark:text-zinc-100">
              .github/workflows/build-android-apk.yml
            </dd>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Pobiera wersję z tagu <code className="font-mono">v*</code> lub{' '}
              <code className="font-mono">package.json</code> i automatycznie podbija{' '}
              <code className="font-mono">versionCode</code>.
            </p>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-zinc-400">Gotowy artefakt Android</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 dark:text-zinc-100">
              ArtefaktHub-android-v{APP_VERSION_INFO.version}-b&lt;nr&gt;
            </dd>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              ID pakietu: <code className="font-mono">app.artefakthub.android</code>. Po wypchnięciu
              repo na GitHub możesz dodać je tutaj i pobierać kolejne APK bezpośrednio z panelu.
            </p>
          </div>
        </dl>

        <div className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-zinc-800/90 dark:text-zinc-400">
          <p>
            Workflow automatycznie utrzymuje stały klucz podpisu Debug w cache GitHub Actions (a po
            dodaniu sekretów{' '}
            <code className="font-mono text-slate-700 dark:text-zinc-300">
              ANDROID_KEYSTORE_BASE64
            </code>
            ,{' '}
            <code className="font-mono text-slate-700 dark:text-zinc-300">
              ANDROID_KEYSTORE_PASSWORD
            </code>
            ,{' '}
            <code className="font-mono text-slate-700 dark:text-zinc-300">ANDROID_KEY_ALIAS</code>,{' '}
            <code className="font-mono text-slate-700 dark:text-zinc-300">
              ANDROID_KEY_PASSWORD
            </code>{' '}
            podpisuje paczkę permanentnym kluczem Release) oraz zwiększa{' '}
            <code className="font-mono">versionCode</code> — dzięki temu nowe wersje APK instalują
            się jako aktualizacja bez odinstalowywania aplikacji.
          </p>
        </div>

        {/* Backend Server URL for Mobile APK */}
        <div className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 dark:border-zinc-800/90">
          <div>
            <label
              htmlFor="backend-url-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Adres serwera backendu (dla aplikacji Android APK)
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              Aplikacja mobilna łączy się z tym serwerem i automatycznie korzysta ze skonfigurowanych
              tam sekretów GitHub (<code className="font-mono">GITHUB_TOKEN</code> / OAuth) — bez
              zapisywania kluczy na telefonie.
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
      </section>

      {/* GITHUB_TOKEN Quick Setup Guide */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Szybka konfiguracja: serwerowy GITHUB_TOKEN (opcjonalnie dla Web)
            </h2>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
              Przydatne w wersji webowej z backendem — jeden token w Secrets automatycznie włącza
              pobieranie bez logowania OAuth. Na Androidzie nie jest wymagane przy użyciu Device
              Flow.
            </p>
          </div>
          {authStatus?.serverTokenConfigured && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>Token aktywny</span>
            </span>
          )}
        </div>

        <ol className="mt-5 space-y-4 text-sm text-slate-700 dark:text-zinc-300">
          <li className="flex gap-3">
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
              01.
            </span>
            <div className="space-y-1.5">
              <p>
                Wygeneruj nowy{' '}
                <strong className="font-medium text-slate-900 dark:text-zinc-100">
                  Fine-grained personal access token
                </strong>{' '}
                w ustawieniach GitHub:
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <a
                  href="https://github.com/settings/personal-access-tokens/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>Nowy Fine-grained token (zalecane)</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://github.com/settings/tokens/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:underline dark:text-zinc-400"
                >
                  <span>lub Classic token</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </li>

          <li className="flex gap-3">
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
              02.
            </span>
            <div className="space-y-1.5">
              <p>
                Ustaw dostęp i minimalne uprawnienia{' '}
                <strong className="font-medium text-slate-900 dark:text-zinc-100">
                  tylko do odczytu
                </strong>
                :
              </p>
              <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:border-zinc-800 dark:bg-black dark:text-zinc-300">
                <div>
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    Repository access:
                  </span>{' '}
                  All repositories (lub wybrane repozytoria z artefaktami)
                </div>
                <div>
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    Repository permissions → Actions:
                  </span>{' '}
                  <code className="font-mono">Read-only</code>
                </div>
                <div>
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    Repository permissions → Metadata:
                  </span>{' '}
                  <code className="font-mono">Read-only</code> (zaznacza się automatycznie)
                </div>
                <div className="pt-1 text-slate-500 dark:text-zinc-400">
                  Dla Classic tokena wystarczy zaznaczyć zakres{' '}
                  <code className="font-mono">repo</code> (dla prywatnych i publicznych repo).
                </div>
              </div>
            </div>
          </li>

          <li className="flex gap-3">
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-zinc-500">
              03.
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <p>
                Kliknij{' '}
                <strong className="font-medium text-slate-900 dark:text-zinc-100">
                  Generate token
                </strong>
                , skopiuj wynik (<code className="font-mono text-xs">github_pat_...</code> lub{' '}
                <code className="font-mono text-xs">ghp_...</code>) i dodaj go w AI Studio w{' '}
                <strong className="font-medium text-slate-900 dark:text-zinc-100">
                  Settings &gt; Secrets
                </strong>{' '}
                pod nazwą:
              </p>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-black">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800 dark:text-zinc-200">
                  GITHUB_TOKEN
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy('tokenName', 'GITHUB_TOKEN')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
                >
                  {copiedField === 'tokenName' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      <span>Skopiowano</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Kopiuj nazwę</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Po zapisaniu sekretu (i opublikowaniu wersji Shared dla aplikacji Android APK)
                bezpośrednie pobieranie, auto-unzip oraz dostęp do prywatnych repozytoriów włączą się
                automatycznie.
              </p>
            </div>
          </li>
        </ol>
      </section>

      {/* OAuth Setup Guide */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
        <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          Konfiguracja GitHub OAuth App (opcjonalnie)
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
          Aby włączyć logowanie GitHub OAuth w tej aplikacji, utwórz OAuth App w ustawieniach
          GitHub i dodaj klucze w panelu{' '}
          <span className="font-medium text-slate-700 dark:text-zinc-200">Settings &gt; Secrets</span>{' '}
          w AI Studio (klucze są bezpiecznie przechowywane wyłącznie po stronie serwera).
        </p>

        <ol className="mt-5 space-y-4 text-sm text-slate-700 dark:text-zinc-300">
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
                Wypełnij pola adresów w formularzu GitHub OAuth App (dla bieżącego środowiska Dev /
                podglądu lub po publikacji dla adresu Shared):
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
                Wskazówka: GitHub OAuth App pozwala na jeden adres callback na aplikację. Do testów
                w podglądzie (Dev) podaj powyższy adres Homepage URL oraz ten sam adres z końcówką{' '}
                <code className="font-mono">/auth/callback</code>, a po opublikowaniu aplikacji
                zaktualizuj oba pola do adresu wersji Shared.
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
              <p className="pt-1 text-xs text-slate-500 dark:text-zinc-400">
                Alternatywnie możesz ustawić serwerowy token <code className="font-mono">GITHUB_TOKEN</code>{' '}
                w Secrets, aby automatycznie włączyć bezpośrednie pobieranie artefaktów.
              </p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
