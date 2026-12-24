import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Github,
  Loader2,
  LogOut,
  Settings2,
  Smartphone,
  X,
} from 'lucide-react';
import type { GitHubUser } from '../types/github';
import { isSafeHttpsUrl } from '../lib/formatters';
import { isNativeCapacitorApp } from '../lib/apiBase';
import {
  getActiveDeviceClientId,
  getDefaultDeviceClientId,
  loadCustomDeviceClientId,
  pollGitHubDeviceTokenOnce,
  requestGitHubDeviceCode,
  saveCustomDeviceClientId,
  type DeviceCodeStartSuccess,
} from '../lib/githubDeviceAuth';

interface GitHubDeviceLoginCardProps {
  deviceUser: GitHubUser | null;
  onDeviceConnected: (user: GitHubUser) => void;
  onDeviceLogout: () => Promise<void>;
}

export function GitHubDeviceLoginCard({
  deviceUser,
  onDeviceConnected,
  onDeviceLogout,
}: GitHubDeviceLoginCardProps) {
  const isNative = isNativeCapacitorApp();
  const defaultClientId = getDefaultDeviceClientId();
  const [clientIdInput, setClientIdInput] = useState<string>(() => loadCustomDeviceClientId());
  const [activeClientId, setActiveClientId] = useState<string>(() => getActiveDeviceClientId());
  const [showClientConfig, setShowClientConfig] = useState<boolean>(() => !getActiveDeviceClientId());
  const [configMsg, setConfigMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [starting, setStarting] = useState(false);
  const [pendingCode, setPendingCode] = useState<DeviceCodeStartSuccess | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);

  const stopFlowTimers = () => {
    cancelledRef.current = true;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (countdownRef.current !== null) {
      window.clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopFlowTimers();
    };
  }, []);

  const handleSaveClientId = () => {
    const res = saveCustomDeviceClientId(clientIdInput);
    if (!res.ok) {
      setConfigMsg({ type: 'err', text: res.error });
      return;
    }
    setClientIdInput(res.value);
    const nextActive = res.value || defaultClientId;
    setActiveClientId(nextActive);
    setConfigMsg({
      type: 'ok',
      text: res.value
        ? 'Zapisano publiczny Client ID. Możesz teraz zalogować się kodem GitHub.'
        : defaultClientId
          ? 'Przywrócono domyślny Client ID z builda APK.'
          : 'Wyczyszczono Client ID.',
    });
    if (nextActive) {
      setShowClientConfig(false);
    }
  };

  const handleCancelFlow = () => {
    stopFlowTimers();
    setPendingCode(null);
    setSecondsLeft(0);
    setFlowError(null);
  };

  const handleStartDeviceFlow = async () => {
    stopFlowTimers();
    setFlowError(null);
    setStarting(true);

    const clientIdToUse = activeClientId.trim();
    const res = await requestGitHubDeviceCode(clientIdToUse);
    setStarting(false);

    if (!res.ok) {
      setFlowError(res.error);
      if (!clientIdToUse) {
        setShowClientConfig(true);
      }
      return;
    }

    cancelledRef.current = false;
    setPendingCode(res);
    setSecondsLeft(res.expiresIn);

    // Copy user code right away as a convenience if clipboard allows
    try {
      await navigator.clipboard.writeText(res.userCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore if clipboard requires direct click
    }

    const expiresAtMs = Date.now() + res.expiresIn * 1000;
    countdownRef.current = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        stopFlowTimers();
        setPendingCode(null);
        setFlowError('Kod logowania wygasł. Wygeneruj nowy kod.');
      }
    }, 1000);

    let currentIntervalSec = Math.max(5, res.interval);
    const scheduleNextPoll = () => {
      if (cancelledRef.current) return;
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelledRef.current) return;
        const pollRes = await pollGitHubDeviceTokenOnce(clientIdToUse, res.deviceCode);
        if (cancelledRef.current) return;

        if (pollRes.status === 'connected') {
          stopFlowTimers();
          setPendingCode(null);
          setFlowError(null);
          onDeviceConnected(pollRes.user);
          return;
        }

        if (pollRes.status === 'pending') {
          if (pollRes.interval && pollRes.interval > currentIntervalSec) {
            currentIntervalSec = pollRes.interval;
          }
          scheduleNextPoll();
          return;
        }

        stopFlowTimers();
        setPendingCode(null);
        setFlowError(pollRes.error);
      }, currentIntervalSec * 1000);
    };

    scheduleNextPoll();
  };

  const handleCopyCode = async () => {
    if (!pendingCode) return;
    try {
      await navigator.clipboard.writeText(pendingCode.userCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const formatCountdown = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <section className="rounded-xl border border-blue-200/90 bg-white p-5 sm:p-6 dark:border-blue-900/60 dark:bg-zinc-950">
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <Smartphone className="mt-1 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <h2 className="break-words text-base leading-snug font-semibold text-slate-900 dark:text-zinc-100">
              Tryb samodzielny Android (bez backendu — GitHub Device Flow)
            </h2>
          </div>
          <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
            Łączy aplikację Android APK bezpośrednio z GitHubem — bez publikowania serwera, bez
            CORS i bez zapisywania sekretów. Pobiera artefakty i rozpakowuje ZIP lokalnie na
            telefonie.
          </p>
        </div>

        {deviceUser ? (
          <button
            type="button"
            onClick={() => void onDeviceLogout()}
            className="inline-flex min-h-[40px] shrink-0 self-start items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 sm:min-h-0 sm:h-9 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Rozłącz konto</span>
          </button>
        ) : (
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            {activeClientId && (
              <button
                type="button"
                onClick={() => setShowClientConfig((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-300 dark:hover:bg-zinc-900"
                title="Zmień publiczny Client ID"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Client ID</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleStartDeviceFlow()}
              disabled={starting || Boolean(pendingCode) || !isNative}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9"
            >
              {starting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Github className="h-4 w-4" />
              )}
              <span>{starting ? 'Generowanie kodu...' : 'Zaloguj kodem GitHub'}</span>
            </button>
          </div>
        )}
      </div>

      {!isNative && !deviceUser && (
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-zinc-800 dark:bg-black dark:text-zinc-400">
          Logowanie bezpośrednie Device Flow aktywuje się automatycznie w zainstalowanej aplikacji
          Android APK (w przeglądarce webowej korzystaj z sekcji połączenia backendowego poniżej).
        </p>
      )}

      {/* Active Native Device Session */}
      {deviceUser && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-900/60 dark:bg-black">
          <div className="flex min-w-0 items-center gap-3">
            {deviceUser.avatar_url && isSafeHttpsUrl(deviceUser.avatar_url) ? (
              <img
                src={deviceUser.avatar_url}
                alt={deviceUser.login}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-full border border-slate-200 object-cover dark:border-zinc-800"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {deviceUser.login.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                {deviceUser.name || deviceUser.login}{' '}
                <span className="font-mono text-xs font-normal text-slate-500 dark:text-zinc-400">
                  (@{deviceUser.login})
                </span>
              </div>
              <div className="text-xs text-emerald-700 dark:text-emerald-400">
                Połączono bezpośrednio z GitHub · prywatne repo, pobieranie i lokalny unzip aktywne
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Device Code Prompt */}
      {pendingCode && !deviceUser && (
        <div className="mt-4 space-y-4 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/60 dark:bg-black">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                Krok 1 — Skopiuj poniższy kod jednorazowy:
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <code className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-mono text-2xl font-bold tracking-[0.2em] text-slate-900 select-all dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100">
                  {pendingCode.userCode}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Skopiowano</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Kopiuj kod</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelFlow}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-900"
              aria-label="Anuluj logowanie"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-zinc-800">
            <div className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Krok 2 — Otwórz stronę aktywacji GitHub, wklej kod i zatwierdź dostęp:
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={pendingCode.verificationUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700"
              >
                <span>Otwórz github.com/login/device</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                <span>Oczekiwanie na potwierdzenie ({formatCountdown(secondsLeft)})</span>
              </span>
            </div>
          </div>
        </div>
      )}

      {flowError && (
        <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
          {flowError}
        </p>
      )}

      {/* Public Client ID Configuration for Device Flow */}
      {!deviceUser && showClientConfig && (
        <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-zinc-800/90">
          <div>
            <label
              htmlFor="device-client-id-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Publiczny Client ID aplikacji GitHub OAuth (wymagany dla Device Flow)
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              Client ID jest publicznym identyfikatorem aplikacji (nie jest sekretem). Możesz go
              wpisać tutaj albo ustawić raz jako zmienną repozytorium{' '}
              <code className="font-mono">GITHUB_CLIENT_ID</code> w GitHub, aby wbudowywał się w
              każdy nowy APK.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="device-client-id-input"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={clientIdInput}
              onChange={(e) => {
                setClientIdInput(e.target.value);
                setConfigMsg(null);
              }}
              placeholder={defaultClientId || 'np. Ov23liXXXXXXXXXXXXXX'}
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-black dark:text-zinc-100 dark:placeholder:text-zinc-600"
            />
            <button
              type="button"
              onClick={handleSaveClientId}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 px-3.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
            >
              Zapisz Client ID
            </button>
          </div>

          {configMsg && (
            <p
              className={`text-xs ${
                configMsg.type === 'err'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {configMsg.text}
            </p>
          )}

          <ol className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-zinc-800 dark:bg-black dark:text-zinc-400">
            <li>
              <span className="font-mono text-slate-400 dark:text-zinc-500">1.</span> Otwórz{' '}
              <a
                href="https://github.com/settings/developers"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                github.com/settings/developers
              </a>{' '}
              → <strong className="text-slate-800 dark:text-zinc-200">OAuth Apps</strong> → utwórz
              nową lub otwórz istniejącą aplikację (pola Homepage/Callback mogą mieć np.{' '}
              <code className="font-mono">https://github.com</code>).
            </li>
            <li>
              <span className="font-mono text-slate-400 dark:text-zinc-500">2.</span> Zaznacz
              checkbox{' '}
              <strong className="text-slate-800 dark:text-zinc-200">Enable Device Flow</strong> i
              kliknij <strong className="text-slate-800 dark:text-zinc-200">Update application</strong>{' '}
              (Client Secret nie jest w ogóle potrzebny).
            </li>
            <li>
              <span className="font-mono text-slate-400 dark:text-zinc-500">3.</span> Skopiuj
              publiczny <strong className="text-slate-800 dark:text-zinc-200">Client ID</strong> i
              wklej powyżej, a potem kliknij{' '}
              <strong className="text-slate-800 dark:text-zinc-200">Zaloguj kodem GitHub</strong>.
            </li>
          </ol>
        </div>
      )}
    </section>
  );
}
