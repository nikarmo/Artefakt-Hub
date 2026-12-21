import { useEffect, useRef, useState } from 'react';
import { Github, Loader2 } from 'lucide-react';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin';
import { apiUrl } from '../lib/apiBase';

interface GitHubConnectButtonProps {
  oauthConfigured: boolean;
  onConnected: () => void;
  onOpenSetup?: () => void;
  variant?: 'primary' | 'secondary' | 'sidebar';
  label?: string;
}

export function GitHubConnectButton({
  oauthConfigured,
  onConnected,
  onOpenSetup,
  variant = 'primary',
  label = 'Połącz z GitHub',
}: GitHubConnectButtonProps) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        onConnected();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'Autoryzacja GitHub nie powiodła się.',
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onConnected]);

  const handleConnect = async () => {
    if (!oauthConfigured && onOpenSetup) {
      onOpenSetup();
      return;
    }

    setError(null);
    setConnecting(true);
    try {
      const response = await fetch(apiUrl('/api/auth/url'), { credentials: 'include' });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        setConnecting(false);
        setError(data.error || 'Nie udało się rozpocząć logowania GitHub.');
        return;
      }

      const popup = window.open(data.url, 'oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnecting(false);
        setError('Zezwól na wyskakujące okna w przeglądarce, aby połączyć konto GitHub.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          const statusRes = await fetch(apiUrl('/api/auth/status'), { credentials: 'include' });
          if (statusRes.ok) {
            const status = (await statusRes.json()) as { connected?: boolean };
            if (status.connected) {
              onConnected();
            }
          }
        } catch {
          // Ignore transient status check errors when user closes popup
        }
      }, 500);
    } catch {
      setConnecting(false);
      setError('Błąd połączenia z serwerem autoryzacji.');
    }
  };

  const baseClass =
    variant === 'sidebar'
      ? 'flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'
      : variant === 'secondary'
        ? 'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800'
        : 'inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 disabled:opacity-50';

  return (
    <div className={variant === 'sidebar' ? 'w-full' : 'inline-flex flex-col items-start'}>
      <button
        type="button"
        onClick={() => void handleConnect()}
        disabled={connecting}
        className={baseClass}
      >
        {connecting ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        ) : (
          <Github className="h-4 w-4 shrink-0" />
        )}
        <span>{connecting ? 'Łączenie...' : label}</span>
      </button>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
