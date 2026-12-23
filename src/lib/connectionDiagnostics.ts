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
        resp.status === 401 || resp.status === 403
          ? 'Serwer odrzucił dostęp (401/403). Sprawdź, czy aplikacja w AI Studio została opublikowana publicznie (Shared URL) i czy adres backendu jest aktualny.'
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
        'Serwer zwrócił stronę HTML zamiast API JSON — najczęstsza przyczyna to przekierowanie na ekran logowania Google (aplikacja Shared w AI Studio nie jest udostępniona publicznie) albo błędny adres backendu.';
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
          'Połączenie z backendem działa, ale na serwerze nie wykryto GITHUB_TOKEN ani sesji OAuth. Dodaj GITHUB_TOKEN w AI Studio (Settings > Secrets) i opublikuj ponownie wersję Shared.';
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

    // Fallback probe 1: credentials: 'omit' (distinguishes CORS credentials header issue)
    let omitSucceeded = false;
    try {
      const omitResp = await fetchWithTimeout(statusUrl, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
      });
      omitSucceeded = omitResp.ok;
      checks.push({
        id: 'cors-omit',
        label: 'Test zapasowy (bez cookies / credentials: omit)',
        status: omitResp.ok ? 'warn' : 'error',
        summary: `HTTP ${omitResp.status} (${omitResp.headers.get('content-type') || 'brak typu'})`,
        details: omitResp.ok
          ? 'Zapytanie bez cookies przeszło, a z cookies zostało zablokowane przez CORS.'
          : 'Zapytanie bez cookies również nie powiodło się.',
      });
    } catch (omitErr) {
      checks.push({
        id: 'cors-omit',
        label: 'Test zapasowy (bez cookies / credentials: omit)',
        status: 'error',
        summary: `Błąd: ${describeFetchError(omitErr)}`,
      });
    }

    if (omitSucceeded) {
      diagnosis =
        'Backend działa, ale blokuje zapytania z cookies (brak Access-Control-Allow-Credentials). Opublikuj ponownie najnowszą wersję aplikacji w AI Studio, aby zaktualizować serwer Shared.';
    } else {
      // Fallback probe 2: mode: 'no-cors' (distinguishes CORS/Google-login redirect from offline/DNS)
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
          summary: 'Host odpowiada sieciowo, ale przeglądarka/WebView zablokowała odpowiedź przez CORS',
          details:
            'Najczęściej oznacza to, że Shared URL w AI Studio wymaga logowania Google (przekierowanie 302 na accounts.google.com) albo backend ma starą wersję bez nagłówków CORS dla Android APK.',
        });
        diagnosis =
          'Serwer jest osiągalny w sieci, ale blokuje CORS (często przez przekierowanie na ekran logowania Google na adresie ais-pre/ais-dev). Upewnij się, że aplikacja jest opublikowana publicznie (Share / Cloud Run bez wymogu logowania) oraz że adres backendu w ustawieniach wskazuje poprawny serwer.';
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

  // Check 3: GitHub Artifacts API probe (only if backend /api/auth/status responded with JSON)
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
          label: `Test GitHub API (${repoToTest})`,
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
            label: `Test GitHub API (${repoToTest})`,
            status: 'warn',
            summary: `Odpowiedź z błędem (${elapsed} ms): ${first.error}`,
            details: `Limit GitHub API: ${rateText} • Uwierzytelnione: ${String(data.authenticated)}`,
          });
          diagnosis = `Połączenie z backendem działa, ale GitHub zgłosił błąd dla ${repoToTest}: ${first.error}`;
        } else {
          checks.push({
            id: 'github-api',
            label: `Test GitHub API (${repoToTest})`,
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
        label: `Test GitHub API (${repoToTest})`,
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
