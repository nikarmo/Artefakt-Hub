import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { GitHubUser } from '../types/github';

const DEVICE_SESSION_FILE = 'artefakthub-device-session.json';
const CUSTOM_CLIENT_ID_KEY = 'artefakthub.githubDeviceClientId.v1';
const DEFAULT_DEVICE_CLIENT_ID = (import.meta.env.VITE_GITHUB_CLIENT_ID || '').trim();

const TOKEN_PREFIX_RE = /^(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)/i;
const VALID_CLIENT_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

interface StoredDeviceSession {
  accessToken: string;
  user: GitHubUser;
  connectedAt: string;
}

export interface DeviceCodeStartSuccess {
  ok: true;
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type DeviceCodeStartResult =
  | DeviceCodeStartSuccess
  | { ok: false; error: string };

export type DevicePollResult =
  | { status: 'connected'; user: GitHubUser }
  | { status: 'pending'; interval?: number }
  | { status: 'expired'; error: string }
  | { status: 'denied'; error: string }
  | { status: 'error'; error: string };

let memorySession: StoredDeviceSession | null = null;
let sessionLoaded = false;

export function getDefaultDeviceClientId(): string {
  return DEFAULT_DEVICE_CLIENT_ID;
}

export function validateGitHubClientId(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }
  if (TOKEN_PREFIX_RE.test(trimmed)) {
    return {
      ok: false,
      error:
        'To pole służy wyłącznie na publiczny Client ID aplikacji GitHub OAuth (np. Ov23li...), a nie na token osobisty (ghp_ / github_pat_).',
    };
  }
  if (!VALID_CLIENT_ID_RE.test(trimmed)) {
    return {
      ok: false,
      error: 'Podaj poprawny publiczny Client ID aplikacji GitHub OAuth (np. Ov23li...).',
    };
  }
  return { ok: true, value: trimmed };
}

export function loadCustomDeviceClientId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(CUSTOM_CLIENT_ID_KEY) || '';
    const check = validateGitHubClientId(raw);
    return check.ok ? check.value : '';
  } catch {
    return '';
  }
}

export function saveCustomDeviceClientId(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const check = validateGitHubClientId(raw);
  if (!check.ok) return check;
  try {
    if (check.value) {
      window.localStorage.setItem(CUSTOM_CLIENT_ID_KEY, check.value);
    } else {
      window.localStorage.removeItem(CUSTOM_CLIENT_ID_KEY);
    }
    return { ok: true, value: check.value };
  } catch {
    return { ok: false, error: 'Nie udało się zapisać Client ID.' };
  }
}

export function getActiveDeviceClientId(): string {
  return loadCustomDeviceClientId() || DEFAULT_DEVICE_CLIENT_ID;
}

export function getDeviceAccessToken(): string | null {
  return memorySession?.accessToken ?? null;
}

export function getDeviceUser(): GitHubUser | null {
  return memorySession?.user ?? null;
}

export function isDeviceSessionActive(): boolean {
  return Boolean(memorySession?.accessToken && memorySession?.user);
}

async function persistNativeSession(session: StoredDeviceSession): Promise<void> {
  memorySession = session;
  sessionLoaded = true;
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.writeFile({
      path: DEVICE_SESSION_FILE,
      data: JSON.stringify(session),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  } catch {
    // Keep session in memory even if filesystem write fails
  }
}

export async function restoreDeviceSession(): Promise<GitHubUser | null> {
  if (sessionLoaded) {
    return memorySession?.user ?? null;
  }
  sessionLoaded = true;

  if (!Capacitor.isNativePlatform()) {
    return memorySession?.user ?? null;
  }

  try {
    const read = await Filesystem.readFile({
      path: DEVICE_SESSION_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    const text = typeof read.data === 'string' ? read.data : '';
    if (!text) return null;
    const parsed = JSON.parse(text) as Partial<StoredDeviceSession>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      parsed.user &&
      typeof parsed.user.login === 'string'
    ) {
      memorySession = {
        accessToken: parsed.accessToken,
        user: {
          login: parsed.user.login,
          name: parsed.user.name ?? null,
          avatar_url: parsed.user.avatar_url || '',
          html_url: parsed.user.html_url || `https://github.com/${parsed.user.login}`,
        },
        connectedAt: parsed.connectedAt || new Date().toISOString(),
      };
      return memorySession.user;
    }
  } catch {
    // No saved session yet
  }
  return null;
}

export async function clearDeviceSession(): Promise<void> {
  memorySession = null;
  sessionLoaded = true;
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.deleteFile({
      path: DEVICE_SESSION_FILE,
      directory: Directory.Data,
    });
  } catch {
    // Ignore if file does not exist
  }
}

function parseJsonData<T>(data: unknown): T | null {
  if (data && typeof data === 'object') {
    return data as T;
  }
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function isAllowedGitHubVerificationUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' || parsed.hostname.endsWith('.github.com'))
    );
  } catch {
    return false;
  }
}

export async function requestGitHubDeviceCode(clientIdInput?: string): Promise<DeviceCodeStartResult> {
  const clientId = (clientIdInput ?? getActiveDeviceClientId()).trim();
  const validation = validateGitHubClientId(clientId);
  if (!validation.ok || !validation.value) {
    return {
      ok: false,
      error: !validation.ok
        ? validation.error
        : 'Najpierw podaj publiczny Client ID swojej aplikacji GitHub OAuth (z włączoną opcją Device Flow).',
    };
  }

  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      error:
        'Bezpośrednie logowanie kodem (Device Flow) działa natywnie w aplikacji Android APK. W przeglądarce użyj standardowego połączenia OAuth lub tokenu serwerowego.',
    };
  }

  try {
    const body = `client_id=${encodeURIComponent(validation.value)}&scope=${encodeURIComponent('repo')}`;
    const resp = await CapacitorHttp.post({
      url: 'https://github.com/login/device/code',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data: body,
      connectTimeout: 12_000,
      readTimeout: 12_000,
    });

    const payload = parseJsonData<{
      device_code?: string;
      user_code?: string;
      verification_uri?: string;
      expires_in?: number;
      interval?: number;
      error?: string;
      error_description?: string;
    }>(resp.data);

    if (!payload) {
      return {
        ok: false,
        error: `Nieoczekiwana odpowiedź GitHub (HTTP ${resp.status}). Sprawdź Client ID.`,
      };
    }

    if (payload.error) {
      if (payload.error === 'device_flow_disabled' || payload.error === 'unauthorized_client') {
        return {
          ok: false,
          error:
            'W ustawieniach aplikacji GitHub OAuth App musisz zaznaczyć opcję „Enable Device Flow” i zapisać zmiany.',
        };
      }
      if (payload.error === 'Not Found' || payload.error === 'incorrect_client_credentials') {
        return {
          ok: false,
          error: 'Nieprawidłowy Client ID aplikacji GitHub OAuth.',
        };
      }
      return {
        ok: false,
        error: payload.error_description || `Błąd GitHub Device Flow: ${payload.error}`,
      };
    }

    if (
      !payload.device_code ||
      !payload.user_code ||
      !payload.verification_uri ||
      !isAllowedGitHubVerificationUrl(payload.verification_uri)
    ) {
      return {
        ok: false,
        error: `GitHub nie zwrócił poprawnego kodu logowania (HTTP ${resp.status}). Sprawdź Client ID i opcję Enable Device Flow.`,
      };
    }

    return {
      ok: true,
      deviceCode: payload.device_code,
      userCode: payload.user_code,
      verificationUri: payload.verification_uri,
      expiresIn: typeof payload.expires_in === 'number' && payload.expires_in > 0 ? payload.expires_in : 900,
      interval: typeof payload.interval === 'number' && payload.interval >= 5 ? payload.interval : 5,
    };
  } catch {
    return {
      ok: false,
      error: 'Nie udało się połączyć z github.com. Sprawdź połączenie z internetem.',
    };
  }
}

async function fetchAuthenticatedUserNative(accessToken: string): Promise<GitHubUser | null> {
  try {
    const resp = await CapacitorHttp.get({
      url: 'https://api.github.com/user',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      connectTimeout: 12_000,
      readTimeout: 12_000,
    });
    if (resp.status !== 200) return null;
    const raw = parseJsonData<{
      login?: string;
      name?: string | null;
      avatar_url?: string;
      html_url?: string;
    }>(resp.data);
    if (!raw?.login) return null;
    return {
      login: raw.login,
      name: raw.name ?? null,
      avatar_url: raw.avatar_url || '',
      html_url: raw.html_url || `https://github.com/${raw.login}`,
    };
  } catch {
    return null;
  }
}

export async function pollGitHubDeviceTokenOnce(
  clientId: string,
  deviceCode: string,
): Promise<DevicePollResult> {
  try {
    const body =
      `client_id=${encodeURIComponent(clientId)}` +
      `&device_code=${encodeURIComponent(deviceCode)}` +
      `&grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:device_code')}`;

    const resp = await CapacitorHttp.post({
      url: 'https://github.com/login/oauth/access_token',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data: body,
      connectTimeout: 12_000,
      readTimeout: 12_000,
    });

    const payload = parseJsonData<{
      access_token?: string;
      error?: string;
      error_description?: string;
      interval?: number;
    }>(resp.data);

    if (!payload) {
      return { status: 'error', error: 'Nieprawidłowa odpowiedź serwera GitHub.' };
    }

    if (payload.access_token) {
      const user = await fetchAuthenticatedUserNative(payload.access_token);
      if (!user) {
        return {
          status: 'error',
          error: 'Otrzymano token OAuth, ale nie udało się pobrać profilu użytkownika GitHub.',
        };
      }
      await persistNativeSession({
        accessToken: payload.access_token,
        user,
        connectedAt: new Date().toISOString(),
      });
      return { status: 'connected', user };
    }

    switch (payload.error) {
      case 'authorization_pending':
        return { status: 'pending' };
      case 'slow_down':
        return {
          status: 'pending',
          interval: typeof payload.interval === 'number' && payload.interval > 0 ? payload.interval : undefined,
        };
      case 'expired_token':
        return { status: 'expired', error: 'Kod wygasł. Wygeneruj nowy kod logowania.' };
      case 'access_denied':
        return { status: 'denied', error: 'Logowanie zostało anulowane na stronie GitHub.' };
      case 'device_flow_disabled':
        return {
          status: 'error',
          error: 'Opcja „Enable Device Flow” jest wyłączona w ustawieniach GitHub OAuth App.',
        };
      default:
        return {
          status: 'error',
          error: payload.error_description || payload.error || 'Nie udało się zakończyć logowania GitHub.',
        };
    }
  } catch {
    // Transient network hiccup while user is switching back from browser — keep polling
    return { status: 'pending' };
  }
}
