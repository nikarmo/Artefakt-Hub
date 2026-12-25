import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { GitHubUser } from '../types/github';
import { ArtefaktNative } from './nativeBridge';

// Plain-text file used before 1.5; moved to the Android Keystore on first start.
const LEGACY_SESSION_FILE = 'artefakthub-device-session.json';
// Also read by NewBuildJobService.java.
const SESSION_KEY = 'github-session';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const CUSTOM_CLIENT_ID_KEY = 'artefakthub.githubDeviceClientId.v1';
const DEFAULT_DEVICE_CLIENT_ID = (import.meta.env.VITE_GITHUB_CLIENT_ID || '').trim();

const TOKEN_PREFIX_RE = /^(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)/i;
const VALID_CLIENT_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

interface StoredDeviceSession {
  accessToken: string;
  user: GitHubUser;
  connectedAt: string;
  clientId?: string;
  /** Only GitHub Apps with expiring user tokens. */
  refreshToken?: string;
  expiresAt?: number;
}

export interface DeviceCodeStartSuccess {
  ok: true;
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type DeviceCodeStartResult = DeviceCodeStartSuccess | { ok: false; error: string };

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

export function validateGitHubClientId(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }
  if (TOKEN_PREFIX_RE.test(trimmed)) {
    return {
      ok: false,
      error:
        'To pole służy wyłącznie na publiczny Client ID aplikacji GitHub (np. Iv23li... lub Ov23li...), a nie na token osobisty (ghp_ / github_pat_).',
    };
  }
  if (!VALID_CLIENT_ID_RE.test(trimmed)) {
    return {
      ok: false,
      error: 'Podaj poprawny publiczny Client ID aplikacji GitHub (np. Iv23li... lub Ov23li...).',
    };
  }
  return { ok: true, value: trimmed };
}

/** GitHub App client ids start with "Iv"; OAuth App ids start with "Ov" or are plain hex. */
export function isGitHubAppClientId(clientId: string): boolean {
  return clientId.startsWith('Iv');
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

export function saveCustomDeviceClientId(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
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
    await ArtefaktNative.secureSet({ key: SESSION_KEY, value: JSON.stringify(session) });
  } catch {
    // Keep the session in memory; the user signs in again after a restart.
  }
}

function parseStoredSession(text: string): StoredDeviceSession | null {
  try {
    const parsed = JSON.parse(text) as Partial<StoredDeviceSession>;
    if (!parsed.accessToken || typeof parsed.user?.login !== 'string') return null;
    const { user } = parsed;
    return {
      accessToken: parsed.accessToken,
      user: {
        login: user.login,
        name: user.name ?? null,
        avatar_url: user.avatar_url || '',
        html_url: user.html_url || `https://github.com/${user.login}`,
      },
      connectedAt: parsed.connectedAt || new Date().toISOString(),
      clientId: parsed.clientId,
      refreshToken: parsed.refreshToken,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

async function deleteLegacySession(): Promise<void> {
  await Filesystem.deleteFile({ path: LEGACY_SESSION_FILE, directory: Directory.Data }).catch(
    () => {},
  );
}

async function takeLegacySession(): Promise<StoredDeviceSession | null> {
  try {
    const read = await Filesystem.readFile({
      path: LEGACY_SESSION_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    return typeof read.data === 'string' ? parseStoredSession(read.data) : null;
  } catch {
    return null;
  }
}

export async function restoreDeviceSession(): Promise<GitHubUser | null> {
  if (sessionLoaded || !Capacitor.isNativePlatform()) {
    return memorySession?.user ?? null;
  }
  sessionLoaded = true;

  const stored = await ArtefaktNative.secureGet({ key: SESSION_KEY }).catch(() => null);
  memorySession = stored?.value ? parseStoredSession(stored.value) : null;
  if (!memorySession) {
    const legacy = await takeLegacySession();
    if (legacy) await persistNativeSession(legacy);
  }
  await deleteLegacySession();
  return memorySession?.user ?? null;
}

export async function clearDeviceSession(): Promise<void> {
  memorySession = null;
  sessionLoaded = true;
  if (!Capacitor.isNativePlatform()) return;
  await ArtefaktNative.secureRemove({ key: SESSION_KEY }).catch(() => {});
  await deleteLegacySession();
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

export async function requestGitHubDeviceCode(
  clientIdInput?: string,
): Promise<DeviceCodeStartResult> {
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
    // GitHub Apps take read-only permissions from their settings and ignore scopes. OAuth Apps
    // have no read-only scope for private repositories, so they need the broad "repo".
    const body =
      `client_id=${encodeURIComponent(validation.value)}` +
      (isGitHubAppClientId(validation.value) ? '' : '&scope=repo');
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
            'W ustawieniach aplikacji GitHub musisz zaznaczyć opcję „Enable Device Flow” i zapisać zmiany.',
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
      expiresIn:
        typeof payload.expires_in === 'number' && payload.expires_in > 0 ? payload.expires_in : 900,
      interval:
        typeof payload.interval === 'number' && payload.interval >= 5 ? payload.interval : 5,
    };
  } catch {
    return {
      ok: false,
      error: 'Nie udało się połączyć z github.com. Sprawdź połączenie z internetem.',
    };
  }
}

/** "offline" when GitHub could not answer; null when it refused the token. */
async function checkToken(accessToken: string): Promise<GitHubUser | 'offline' | null> {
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
    if (resp.status === 401) return null;
    if (resp.status !== 200) return 'offline';
    const raw = parseJsonData<{
      login?: string;
      name?: string | null;
      avatar_url?: string;
      html_url?: string;
    }>(resp.data);
    if (!raw?.login) return 'offline';
    return {
      login: raw.login,
      name: raw.name ?? null,
      avatar_url: raw.avatar_url || '',
      html_url: raw.html_url || `https://github.com/${raw.login}`,
    };
  } catch {
    return 'offline';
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
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
      interval?: number;
    }>(resp.data);

    if (!payload) {
      return { status: 'error', error: 'Nieprawidłowa odpowiedź serwera GitHub.' };
    }

    if (payload.access_token) {
      const user = await checkToken(payload.access_token);
      if (!user || user === 'offline') {
        return {
          status: 'error',
          error: 'Otrzymano token OAuth, ale nie udało się pobrać profilu użytkownika GitHub.',
        };
      }
      await persistNativeSession({
        accessToken: payload.access_token,
        user,
        connectedAt: new Date().toISOString(),
        clientId,
        refreshToken: payload.refresh_token,
        expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 : undefined,
      });
      return { status: 'connected', user };
    }

    switch (payload.error) {
      case 'authorization_pending':
        return { status: 'pending' };
      case 'slow_down':
        return {
          status: 'pending',
          interval:
            typeof payload.interval === 'number' && payload.interval > 0
              ? payload.interval
              : undefined,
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
          error:
            payload.error_description ||
            payload.error ||
            'Nie udało się zakończyć logowania GitHub.',
        };
    }
  } catch {
    // Transient network hiccup while user is switching back from browser — keep polling
    return { status: 'pending' };
  }
}

let refreshInFlight: Promise<void> | null = null;

async function refreshSession(session: StoredDeviceSession): Promise<void> {
  try {
    // Tokens issued through Device Flow are refreshed without a client secret.
    const resp = await CapacitorHttp.post({
      url: 'https://github.com/login/oauth/access_token',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data:
        `client_id=${encodeURIComponent(session.clientId ?? '')}` +
        '&grant_type=refresh_token' +
        `&refresh_token=${encodeURIComponent(session.refreshToken ?? '')}`,
      connectTimeout: 12_000,
      readTimeout: 12_000,
    });
    const payload = parseJsonData<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    }>(resp.data);
    // Signed out in the meantime: do not bring the session back.
    if (!payload?.access_token || memorySession !== session) return;
    await persistNativeSession({
      ...session,
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token ?? session.refreshToken,
      expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 : undefined,
    });
  } catch {
    // Offline: the old token is tried and GitHub's 401 asks the user to sign in again.
  }
}

/** Renews an expiring GitHub App token. Call before using getDeviceAccessToken(). */
export async function ensureFreshSession(): Promise<void> {
  const session = memorySession;
  if (!session?.refreshToken || !session.expiresAt || !session.clientId) return;
  if (session.expiresAt - Date.now() > REFRESH_MARGIN_MS) return;
  // Refresh tokens are single use, so parallel requests must share one refresh.
  refreshInFlight ??= refreshSession(session).finally(() => {
    refreshInFlight = null;
  });
  await refreshInFlight;
}

/** The sign-in for an encrypted backup; null when nobody is signed in on this phone. */
export async function exportDeviceSession(): Promise<string | null> {
  await ensureFreshSession();
  return memorySession ? JSON.stringify(memorySession) : null;
}

/** GitHub App tokens that expire: GitHub replaces them, so an older copy stops working. */
export function deviceSessionExpires(): boolean {
  return Boolean(memorySession?.expiresAt);
}

export type SessionImport =
  { status: 'connected'; user: GitHubUser } | { status: 'kept' | 'rejected' | 'offline' };

/** Signs in with a session from a backup, after GitHub confirms that it still works. */
export async function importDeviceSession(source: string): Promise<SessionImport> {
  if (memorySession) return { status: 'kept' };
  const session = parseStoredSession(source);
  const clientId = validateGitHubClientId(session?.clientId ?? '');
  if (!session || !clientId.ok || !TOKEN_PREFIX_RE.test(session.accessToken)) {
    return { status: 'rejected' };
  }
  const imported = { ...session, clientId: clientId.value || undefined };
  memorySession = imported;
  await ensureFreshSession();
  // A refresh stores the new token itself, so from here on only memorySession is right.
  const current = memorySession;
  if (!current) return { status: 'rejected' };
  const user = await checkToken(current.accessToken);
  if (user && user !== 'offline') {
    await persistNativeSession({ ...current, user });
    return { status: 'connected', user };
  }
  // The renewed token replaced the one in the backup: losing it would break the backup.
  if (user === 'offline' && current !== imported) {
    return { status: 'connected', user: current.user };
  }
  await clearDeviceSession();
  return { status: user === 'offline' ? 'offline' : 'rejected' };
}
