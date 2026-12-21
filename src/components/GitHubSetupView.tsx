import { useState } from 'react';
import { Check, Copy, ExternalLink, LogOut, Smartphone } from 'lucide-react';
import type { AuthStatusResponse, RateLimitInfo } from '../types/github';
import { formatExactDate } from '../lib/formatters';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { GitHubConnectButton } from './GitHubConnectButton';
import { PWAInstallButton } from './PWAInstallButton';

interface GitHubSetupViewProps {
  authStatus: AuthStatusResponse | null;
  rateLimit: RateLimitInfo;
  onConnected: () => void;
  onLogout: () => void;
}

export function GitHubSetupView({
  authStatus,
  rateLimit,
  onConnected,
  onLogout,
}: GitHubSetupViewProps) {
  const [copiedCallback, setCopiedCallback] = useState(false);
  const { isInstalled, isNativeApp } = usePWAInstall();

  const callbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : authStatus?.callbackUrl || '';

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Connection Status */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Połączenie z kontem GitHub
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Połączenie konta GitHub odblokowuje bezpośrednie pobieranie paczek ZIP jednym
              kliknięciem, dostęp do prywatnych repozytoriów oraz limit 5000 zapytań na godzinę.
            </p>
          </div>

          {authStatus?.connected ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[40px] sm:min-h-0 sm:h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Rozłącz konto</span>
            </button>
          ) : (
            <GitHubConnectButton
              oauthConfigured={Boolean(authStatus?.oauthConfigured)}
              onConnected={onConnected}
            />
          )}
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-sm sm:grid-cols-3 dark:border-slate-800">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Status sesji</dt>
            <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
              {authStatus?.connected
                ? `Połączono (${authStatus.user?.login ? `@${authStatus.user.login}` : 'OAuth'})`
                : authStatus?.serverTokenConfigured
                  ? 'Aktywny token serwerowy'
                  : 'Tryb publiczny (bez logowania)'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Bezpośrednie pobieranie ZIP</dt>
            <dd
              className={`mt-1 font-medium ${
                authStatus?.canDirectDownload
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {authStatus?.canDirectDownload ? 'Aktywne' : 'Wymaga połączenia GitHub'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Limit GitHub API</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {rateLimit.remaining !== null && rateLimit.limit !== null
                ? `${rateLimit.remaining} / ${rateLimit.limit}`
                : '—'}
              {rateLimit.resetAt && (
                <span className="mt-0.5 block font-sans text-xs font-normal text-slate-500 dark:text-slate-400">
                  Reset: {formatExactDate(rateLimit.resetAt)}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* Mobile PWA & Android APK Pipeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Wersja mobilna (PWA) i Android APK
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              ArtefaktHub działa jako instalowalna aplikacja PWA oraz posiada skonfigurowany
              projekt Capacitor i workflow GitHub Actions automatycznie budujący plik Android APK.
            </p>
          </div>

          <div className="shrink-0">
            {isNativeApp ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Smartphone className="h-4 w-4" />
                <span>Uruchomiono jako aplikacja Android</span>
              </span>
            ) : isInstalled ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Smartphone className="h-4 w-4" />
                <span>Zainstalowano na urządzeniu (PWA)</span>
              </span>
            ) : (
              <PWAInstallButton variant="full" />
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-sm sm:grid-cols-2 dark:border-slate-800">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Workflow GitHub Actions</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
              .github/workflows/build-android-apk.yml
            </dd>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Uruchamia się przy każdym pushu do <code className="font-mono">main</code>, tagu{' '}
              <code className="font-mono">v*</code> lub ręcznie w zakładce Actions.
            </p>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Gotowy artefakt Android</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
              ArtefaktHub-android-apk-b&lt;nr&gt;
            </dd>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ID pakietu: <code className="font-mono">app.artefakthub.android</code>. Po wypchnięciu
              repo na GitHub możesz dodać je tutaj i pobierać kolejne APK bezpośrednio z panelu.
            </p>
          </div>
        </dl>

        <div className="mt-4 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <p>
            Opcjonalne sekrety w repozytorium GitHub do podpisywania paczki Release APK:{' '}
            <code className="font-mono text-slate-700 dark:text-slate-300">
              ANDROID_KEYSTORE_BASE64
            </code>
            ,{' '}
            <code className="font-mono text-slate-700 dark:text-slate-300">
              ANDROID_KEYSTORE_PASSWORD
            </code>
            ,{' '}
            <code className="font-mono text-slate-700 dark:text-slate-300">ANDROID_KEY_ALIAS</code>,{' '}
            <code className="font-mono text-slate-700 dark:text-slate-300">
              ANDROID_KEY_PASSWORD
            </code>
            . Bez nich pipeline automatycznie buduje gotowy do instalacji Debug APK.
          </p>
        </div>
      </section>

      {/* OAuth Setup Guide */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Konfiguracja GitHub OAuth App
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Aby włączyć logowanie GitHub OAuth w tej aplikacji, utwórz OAuth App w ustawieniach
          GitHub i dodaj klucze w panelu <span className="font-medium text-slate-700 dark:text-slate-200">Settings &gt; Secrets</span>.
        </p>

        <ol className="mt-5 space-y-4 text-sm text-slate-700 dark:text-slate-300">
          <li className="flex gap-3">
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">01.</span>
            <div className="space-y-1">
              <p>
                Otwórz panel deweloperski GitHub i wybierz{' '}
                <strong className="font-medium text-slate-900 dark:text-slate-100">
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
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">02.</span>
            <div className="min-w-0 flex-1 space-y-2">
              <p>
                Jako{' '}
                <strong className="font-medium text-slate-900 dark:text-slate-100">
                  Authorization callback URL
                </strong>{' '}
                wklej dokładny adres tej aplikacji:
              </p>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                  {callbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCallback()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedCallback ? (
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
          </li>

          <li className="flex gap-3">
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">03.</span>
            <div className="space-y-1.5">
              <p>
                Dodaj zmienne środowiskowe w{' '}
                <strong className="font-medium text-slate-900 dark:text-slate-100">
                  Settings &gt; Secrets
                </strong>
                :
              </p>
              <div className="space-y-1 font-mono text-xs text-slate-600 dark:text-slate-400">
                <div>GITHUB_CLIENT_ID — Client ID z GitHub OAuth App</div>
                <div>GITHUB_CLIENT_SECRET — Client Secret z GitHub OAuth App</div>
              </div>
              <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">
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
