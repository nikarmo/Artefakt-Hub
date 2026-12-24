import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthStatusResponse, GitHubUser } from '../types/github';
import { apiUrl, isNativeCapacitorApp } from '../lib/apiBase';
import { clearDeviceSession, restoreDeviceSession } from '../lib/githubDeviceAuth';

const STATUS_TIMEOUT_MS = 6000;

/** Who is signed in: on Android through Device Flow, on the web through the backend. */
export function useGitHubSession() {
  const [backendStatus, setBackendStatus] = useState<AuthStatusResponse | null>(null);
  const [deviceUser, setDeviceUser] = useState<GitHubUser | null>(null);
  /** False until the first check ends, so lists are not fetched twice on startup. */
  const [ready, setReady] = useState(false);

  const refreshStatus = useCallback(async () => {
    try {
      const resp = await fetch(apiUrl('/api/auth/status'), {
        credentials: 'include',
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.toLowerCase().includes('application/json')) {
        setBackendStatus((await resp.json()) as AuthStatusResponse);
      }
    } catch {
      // The Android app and the public mode work without the backend.
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const user = isNativeCapacitorApp() ? await restoreDeviceSession() : null;
      if (!active) return;
      if (user) {
        setDeviceUser(user);
      } else {
        await refreshStatus();
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [refreshStatus]);

  const status = useMemo<AuthStatusResponse | null>(
    () =>
      deviceUser
        ? {
            connected: true,
            oauthConfigured: true,
            serverTokenConfigured: false,
            canDirectDownload: true,
            user: deviceUser,
            callbackUrl: '',
          }
        : backendStatus,
    [deviceUser, backendStatus],
  );

  const logout = useCallback(async () => {
    if (deviceUser) {
      await clearDeviceSession();
      setDeviceUser(null);
      return;
    }
    const resp = await fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    await refreshStatus();
  }, [deviceUser, refreshStatus]);

  return { status, deviceUser, setDeviceUser, ready, refreshStatus, logout };
}
