import { useEffect, useMemo, useState } from 'react';
import type { ArtifactItem } from '../types/github';
import { isNativeCapacitorApp } from '../lib/apiBase';
import { findUpdates, loadInstallRecords, type AppUpdate } from '../lib/appUpdates';
import { ArtefaktNative, type AppVersion } from '../lib/nativeBridge';

/** Android only: newer builds of apps that were installed through ArtefaktHub. */
export function useAppUpdates(artifacts: ArtifactItem[]): AppUpdate[] {
  const [installed, setInstalled] = useState<Map<string, AppVersion>>(new Map());

  useEffect(() => {
    if (!isNativeCapacitorApp()) return;
    let active = true;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      const names = [...new Set(loadInstallRecords().map((item) => item.packageName))];
      const found = new Map<string, AppVersion>();
      for (const packageName of names) {
        const app = await ArtefaktNative.getInstalledApp({ packageName }).catch(() => null);
        if (app?.installed) found.set(packageName, app);
      }
      if (active) setInstalled(found);
    };
    void check();
    // The system installer covers the app, so its result is known on return.
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);

  return useMemo(
    () => findUpdates(loadInstallRecords(), installed, artifacts),
    [installed, artifacts],
  );
}
