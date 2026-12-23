import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { apiUrl, getApiBaseUrl, getDefaultApiBaseUrl, isNativeCapacitorApp } from './apiBase';
import { APP_VERSION_INFO } from './appVersion';
import type { AuthStatusResponse, BatchArtifactsResponse } from '../types/github';

export type DiagnosticStepStatus = 'ok' | 'warn' | 'error';

export interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: DiagnosticStepStatus;
  summary: string;
  details?: string;
}

export interface ConnectionDiagnosticReport {
  timestamp: string;
  appVersion: string;
  platform: string;
  appOrigin: string;
  online: boolean;
  activeBackendUrl: string;
  defaultBackendUrl: string;
  checks: DiagnosticCheckItem[];
  diagnosis: string;
  rawText: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function describeFetchError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'Przekroczono czas oczekiwania (10s timeout)';
  }
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  return String(err);
}

export async function runConnectionDiagnostics(sampleRepo?: string): Promise<ConnectionDiagnosticReport> {
  const timestamp = new Date().toISOString();
  const appVersion = APP_VERSION_INFO.fullLabel;
  const isNative = isNativeCapacitorApp();
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone));
  const platform = isNative
    ? 'Android APK (Capacitor)'
    : isStandalone
      ? 'PWA (zainstalowana)'
      : 'Przeglądarka webowa';

  const appOrigin = typeof window !== 'undefined' ? window.location.origin : '(brak)';
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const activeBackendUrl = getApiBaseUrl() || appOrigin;
  const defaultBackendUrl = getDefaultApiBaseUrl() || '(ten sam host)';

  const checks: DiagnosticCheckItem[] = [];
  let diagnosis = 'Wszystkie testy połączenia zakończyły się pomyślnie.';

  // Check 1: Network online state
  checks.push({
    id: 'network',
    label: 'Połączenie sieciowe urządzenia',
    status: online ? 'ok' : 'error',
    summary: online ? 'Urządzenie jest online' : 'Brak połączenia z internetem (offline)',
    details: `Platforma: ${platform} • Origin: ${appOrigin}`,
  });

  // Check 2: /api/auth/status with credentials: 'include'
  const statusUrl = apiUrl('/api/auth/status');
  const t0 = performance.now();
  let authData: AuthStatusResponse | null = null;
  let statusSucceeded = false;

  try {
    const resp = await fetchWithTimeout(statusUrl, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    const elapsed = Math.round(performance.now() - t0);
    const contentType = resp.headers.get('content-type') || '(brak)';

    if (!resp.ok) {
      const bodyPreview = (await resp.text()).slice(0, 180).replace(/\s+/g, ' ').trim();
      checks.push({
        id: 'auth-status',
        label: 'Endpoint backendu (/api/auth/status)',
        status: 'error',
        summary: `Błąd HTTP ${resp.status} (${elapsed} ms)`,
        details: `URL: ${statusUrl}\nContent-Type: ${contentType}\nOdpowiedź: ${bodyPreview || '(pusta)'}`,
      });
      diagnosis =
        resp.status === 404
          ? 'Serwer zwrócił HTTP 404 — aplikacja pod tym adresem nie jest jeszcze opublikowana (Publish w AI Studio). Opublikuj ją i wklej publiczny adres Cloud Run w polu „Adres serwera backendu”.'
          : resp.status === 401 || resp.status === 403
            ? 'Serwer odrzucił dostęp (401/403). Sprawdź, czy aplikacja została opublikowana publicznie i czy adres backendu jest aktualny.'
            : `Backend zwrócił kod HTTP ${resp.status}. Sprawdź logi serwera lub poprawność adresu backendu.`;
    } else if (!contentType.toLowerCase().includes('application/json')) {
      const bodyPreview = (await resp.text()).slice(0, 180).replace(/\s+/g, ' ').trim();
      checks.push({
        id: 'auth-status',
        label: 'Endpoint backendu (/api/auth/status)',
        status: 'error',
        summary: `Otrzymano ${contentType} zamiast JSON (${elapsed} ms)`,
        details: `URL: ${statusUrl}\nPodgląd: ${bodyPreview || '(pusta odpowiedź)'}`,
      });
      diagnosis =
        'Serwer zwrócił stronę HTML zamiast API JSON — aplikacja pod tym adresem wymaga logowania Google albo nie jest opublikowanym backendem Cloud Run.';
    } else {
      authData = (await resp.json()) as AuthStatusResponse;
      statusSucceeded = true;
      const modeLabel = authData.connected
        ? `OAuth (@${authData.user?.login || 'połączono'})`
        : authData.serverTokenConfigured
          ? `Serwerowy GITHUB_TOKEN${authData.user?.login ? ` (@${authData.user.login})` : ''}`
          : 'Tryb publiczny (brak tokenu na serwerze)';
      checks.push({
        id: 'auth-status',
        label: 'Endpoint backendu (/api/auth/status)',
        status: authData.canDirectDownload ? 'ok' : 'warn',
        summary: `HTTP 200 (${elapsed} ms) • ${modeLabel}`,
        details: `URL: ${statusUrl}\nserverTokenConfigured: ${String(authData.serverTokenConfigured)} • oauthConfigured: ${String(authData.oauthConfigured)} • canDirectDownload: ${String(authData.canDirectDownload)}`,
      });
      if (!authData.canDirectDownload) {
        diagnosis =
          'Połączenie z backendem działa, ale na serwerze nie wykryto GITHUB_TOKEN ani sesji OAuth. Dodaj GITHUB_TOKEN w AI Studio (Settings > Secrets) i opublikuj ponownie.';
      }
    }
  } catch (err) {
    const elapsed = Math.round(performance.now() - t0);
    const errText = describeFetchError(err);
    checks.push({
      id: 'auth-status',
      label: 'Endpoint backendu (/api/auth/status)',
      status: 'error',
      summary: `Błąd połączenia (${elapsed} ms): ${errText}`,
      details: `URL: ${statusUrl}`,
    });

    // Native CapacitorHttp probe bypasses WebView CORS to reveal exact HTTP status (e.g. 404 or 302)
    let nativeHandledDiagnosis = false;
    if (Capacitor.isNativePlatform()) {
      try {
        const nativeResp = await CapacitorHttp.get({
          url: statusUrl,
          connectTimeout: 8000,
          readTimeout: 8000,
        });
        const serverHeader =
          nativeResp.headers?.['server'] || nativeResp.headers?.['Server'] || '(brak)';
        const contentType =
          nativeResp.headers?.['content-type'] || nativeResp.headers?.['Content-Type'] || '(brak)';
        const finalUrl = nativeResp.url || statusUrl;
        checks.push({
          id: 'native-http',
          label: 'Natywny test HTTP Android (omija CORS)',
          status: nativeResp.status === 200 ? 'warn' : 'error',
          summary: `HTTP ${nativeResp.status} • Server: ${serverHeader} • ${contentType}`,
          details: `Final URL: ${finalUrl}`,
        });

        if (nativeResp.status === 404) {
          diagnosis =
            'Backend zwrócił HTTP 404 — adres ais-pre nie jest uruchomiony ani opublikowany. Kliknij Publish/Deploy w AI Studio, aby uruchomić publiczny serwer Cloud Run, i wpisz jego adres w polu „Adres serwera backendu”. Publiczne repozytoria działają w międzyczasie bezpośrednio przez api.github.com.';
          nativeHandledDiagnosis = true;
        } else if (finalUrl.includes('accounts.google.com') || nativeResp.status === 401 || nativeResp.status === 403) {
          diagnosis =
            'Ten adres backendu wymaga logowania kontem Google (przekierowanie na accounts.google.com). Użyj publicznie udostępnionego adresu Cloud Run po kliknięciu Publish w AI Studio.';
          nativeHandledDiagnosis = true;
        } else if (nativeResp.status === 200) {
          diagnosis =
            'Serwer zwrócił HTTP 200 natywnie, ale WebView zablokował odpowiedź przez CORS (brak nagłówków Access-Control-Allow-Origin/Credentials). Zaktualizuj i opublikuj ponownie backend.';
          nativeHandledDiagnosis = true;
        }
      } catch (nativeErr) {
        checks.push({
          id: 'native-http',
          label: 'Natywny test HTTP Android (omija CORS)',
          status: 'error',
          summary: `Błąd natywny: ${describeFetchError(nativeErr)}`,
        });
      }
    }

    if (!nativeHandledDiagnosis) {
      // Fallback probe: credentials: 'omit' vs no-cors
      try {
        await fetchWithTimeout(statusUrl, {
          method: 'GET',
          mode: 'no-cors',
          cache: 'no-store',
        });
        checks.push({
          id: 'no-cors-probe',
          label: 'Test osiągalności hosta (no-cors)',
          status: 'warn',
          summary: 'Host odpowiada sieciowo, ale WebView zablokował odpowiedź (404 / 302 / brak CORS)',
          details:
            'Adres ais-pre zwraca HTTP 404 jeśli aplikacja nie została opublikowana przez Publish w AI Studio, lub wymaga logowania Google. W międzyczasie aplikacja korzysta z bezpośredniego trybu publicznego api.github.com.',
        });
        diagnosis =
          'Backend pod tym adresem nie odpowiada prawidłowo (najczęściej HTTP 404 przed publikacją w AI Studio lub wymagane logowanie Google). Opublikuj aplikację (Publish) i wpisz publiczny adres Cloud Run w „Adres serwera backendu”.';
      } catch (noCorsErr) {
        checks.push({
          id: 'no-cors-probe',
          label: 'Test osiągalności hosta (no-cors)',
          status: 'error',
          summary: `Host nieosiągalny: ${describeFetchError(noCorsErr)}`,
        });
        diagnosis =
          'Nie udało się nawiązać żadnego połączenia TCP/HTTPS z serwerem. Sprawdź internet w telefonie, VPN/DNS oraz poprawność adresu serwera backendu.';
      }
    }
  }

  // Check 3: Direct public GitHub API check (works even without backend)
  const tGh = performance.now();
  try {
    const ghResp = await fetchWithTimeout('https://api.github.com/rate_limit', {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    const elapsedGh = Math.round(performance.now() - tGh);
    if (ghResp.ok) {
      const ghData = (await ghResp.json()) as {
        resources?: { core?: { remaining?: number; limit?: number } };
      };
      const rem = ghData.resources?.core?.remaining ?? '?';
      const lim = ghData.resources?.core?.limit ?? '?';
      checks.push({
        id: 'direct-github',
        label: 'Bezpośrednie połączenie z api.github.com (tryb awaryjny)',
        status: 'ok',
        summary: `HTTP 200 (${elapsedGh} ms) • Publiczny limit: ${rem}/${lim}`,
        details: 'Przeglądanie publicznych repozytoriów i artefaktów działa bezpośrednio z telefonu bez backendu.',
      });
    } else {
      checks.push({
        id: 'direct-github',
        label: 'Bezpośrednie połączenie z api.github.com (tryb awaryjny)',
        status: 'warn',
        summary: `HTTP ${ghResp.status} (${elapsedGh} ms)`,
      });
    }
  } catch (ghErr) {
    checks.push({
      id: 'direct-github',
      label: 'Bezpośrednie połączenie z api.github.com (tryb awaryjny)',
      status: 'error',
      summary: `Błąd: ${describeFetchError(ghErr)}`,
    });
  }

  // Check 4: GitHub Artifacts API via backend (only if backend /api/auth/status responded with JSON)
  if (statusSucceeded) {
    const repoToTest = sampleRepo?.trim() || 'tauri-apps/tauri';
    const artifactsUrl = apiUrl(`/api/github/artifacts?repos=${encodeURIComponent(repoToTest)}`);
    const t1 = performance.now();
    try {
      const resp = await fetchWithTimeout(artifactsUrl, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      const elapsed = Math.round(performance.now() - t1);
      if (!resp.ok) {
        checks.push({
          id: 'github-api',
          label: `Test GitHub API przez backend (${repoToTest})`,
          status: 'error',
          summary: `Błąd HTTP ${resp.status} (${elapsed} ms)`,
        });
        diagnosis = `Backend działa, ale zapytanie do GitHub API zwróciło HTTP ${resp.status}.`;
      } else {
        const data = (await resp.json()) as BatchArtifactsResponse;
        const first = data.results?.[0];
        const rateText =
          data.rateLimit?.remaining !== null && data.rateLimit?.limit !== null
            ? `${data.rateLimit.remaining}/${data.rateLimit.limit}`
            : 'nieznany';

        if (first?.error) {
          checks.push({
            id: 'github-api',
            label: `Test GitHub API przez backend (${repoToTest})`,
            status: 'warn',
            summary: `Odpowiedź z błędem (${elapsed} ms): ${first.error}`,
            details: `Limit GitHub API: ${rateText} • Uwierzytelnione: ${String(data.authenticated)}`,
          });
          diagnosis = `Połączenie z backendem działa, ale GitHub zgłosił błąd dla ${repoToTest}: ${first.error}`;
        } else {
          checks.push({
            id: 'github-api',
            label: `Test GitHub API przez backend (${repoToTest})`,
            status: 'ok',
            summary: `OK (${elapsed} ms) • Artefakty: ${first?.totalCount ?? 0} • Limit API: ${rateText}`,
            details: `Uwierzytelnione zapytanie: ${String(data.authenticated)}`,
          });
        }
      }
    } catch (err) {
      const elapsed = Math.round(performance.now() - t1);
      checks.push({
        id: 'github-api',
        label: `Test GitHub API przez backend (${repoToTest})`,
        status: 'error',
        summary: `Błąd (${elapsed} ms): ${describeFetchError(err)}`,
      });
      diagnosis = 'Endpoint /api/auth/status odpowiedział, ale zapytanie o artefakty nie powiodło się.';
    }
  }

  const rawLines = [
    `=== ArtefaktHub — Raport diagnostyczny ===`,
    `Czas: ${timestamp}`,
    `Wersja aplikacji: ${appVersion}`,
    `Platforma: ${platform}`,
    `Origin: ${appOrigin}`,
    `Online: ${online}`,
    `Aktywny backend: ${activeBackendUrl}`,
    `Domyślny backend (build): ${defaultBackendUrl}`,
    ``,
    ...checks.map(
      (c) =>
        `[${c.status.toUpperCase()}] ${c.label}: ${c.summary}${c.details ? `\n  ${c.details.replace(/\n/g, '\n  ')}` : ''}`,
    ),
    ``,
    `Diagnoza: ${diagnosis}`,
  ];

  return {
    timestamp,
    appVersion,
    platform,
    appOrigin,
    online,
    activeBackendUrl,
    defaultBackendUrl,
    checks,
    diagnosis,
    rawText: rawLines.join('\n'),
  };
}
