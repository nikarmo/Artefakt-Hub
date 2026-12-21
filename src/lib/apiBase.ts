const DEFAULT_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const CUSTOM_API_BASE_KEY = 'artefakthub.apiBaseUrl.v1';

export function normalizeBackendUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function getDefaultApiBaseUrl(): string {
  return DEFAULT_API_BASE;
}

export function loadCustomApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = window.localStorage.getItem(CUSTOM_API_BASE_KEY) || '';
    const normalized = normalizeBackendUrl(stored);
    return normalized || '';
  } catch {
    return '';
  }
}

export function saveCustomApiBaseUrl(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const normalized = normalizeBackendUrl(raw);
  if (normalized === null) {
    return {
      ok: false,
      error: 'Podaj poprawny adres HTTPS serwera (np. https://twoja-apka.run.app).',
    };
  }
  try {
    if (normalized) {
      window.localStorage.setItem(CUSTOM_API_BASE_KEY, normalized);
    } else {
      window.localStorage.removeItem(CUSTOM_API_BASE_KEY);
    }
    return { ok: true, value: normalized };
  } catch {
    return { ok: false, error: 'Nie udało się zapisać adresu serwera.' };
  }
}

export function getApiBaseUrl(): string {
  return loadCustomApiBaseUrl() || DEFAULT_API_BASE;
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  if (!base) return normalizedPath;
  return `${base}${normalizedPath}`;
}

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}
