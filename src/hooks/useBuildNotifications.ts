import { useCallback, useEffect, useState } from 'react';
import type { RepoArtifactsResult, TrackedRepo } from '../types/github';
import { isNativeCapacitorApp } from '../lib/apiBase';
import { collectSeenIds } from '../lib/appUpdates';
import { ArtefaktNative } from '../lib/nativeBridge';
import { loadNotificationsEnabled, saveNotificationsEnabled } from '../lib/storage';

/** Android only: keeps the hourly background check in step with the tracked repositories. */
export function useBuildNotifications(
  trackedRepos: TrackedRepo[],
  results: RepoArtifactsResult[],
  onMessage: (message: string) => void,
) {
  const [enabled, setEnabled] = useState(loadNotificationsEnabled);

  const configure = useCallback(
    (askPermission: boolean) =>
      ArtefaktNative.configureNotifications({
        enabled: true,
        repos: trackedRepos.map((repo) => repo.fullName),
        tracks: Object.fromEntries(
          trackedRepos.flatMap((repo) =>
            repo.track && repo.track !== 'all' ? [[repo.fullName, repo.track]] : [],
          ),
        ),
        seen: collectSeenIds(results),
        askPermission,
      }),
    [trackedRepos, results],
  );

  useEffect(() => {
    if (enabled && isNativeCapacitorApp()) void configure(false).catch(() => {});
  }, [enabled, configure]);

  const toggle = useCallback(async () => {
    try {
      const result = enabled
        ? await ArtefaktNative.configureNotifications({ enabled: false })
        : await configure(true);
      setEnabled(result.enabled);
      saveNotificationsEnabled(result.enabled);
      if (!enabled && !result.enabled) {
        onMessage('Zezwól na powiadomienia ArtefaktHub w ustawieniach Androida.');
      }
    } catch {
      onMessage('Nie udało się zmienić ustawień powiadomień.');
    }
  }, [enabled, configure, onMessage]);

  return { enabled, toggle };
}
