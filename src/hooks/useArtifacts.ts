import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BatchArtifactsResponse,
  RateLimitInfo,
  RepoArtifactsResult,
  TrackedRepo,
} from '../types/github';
import { MAX_REPOS_PER_BATCH } from '../shared/github';
import { apiUrl, isNativeCapacitorApp } from '../lib/apiBase';
import {
  clearCachedResults,
  isNetworkFailure,
  loadCachedResults,
  mergeResults,
  saveCachedResults,
} from '../lib/artifactResults';
import { fetchBatchArtifactsDirect } from '../lib/directGithubClient';

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const AGE_CHECK_MS = 60 * 1000;
/** While builds are running, one of their repositories is checked this often. */
const BUILD_CHECK_MS = 20 * 1000;
/** Switching lists back and forth must not use up the GitHub limit (60 per hour signed out). */
const OPEN_REFRESH_MS = 10 * 1000;
const OPEN_REFRESH_SIGNED_OUT_MS = 60 * 1000;
const NO_LIMIT_INFO: RateLimitInfo = { remaining: null, limit: null, resetAt: null };

async function fetchFromBackend(repos: TrackedRepo[]): Promise<BatchArtifactsResponse> {
  const merged: BatchArtifactsResponse = {
    results: [],
    rateLimit: NO_LIMIT_INFO,
    authenticated: false,
  };
  for (let i = 0; i < repos.length; i += MAX_REPOS_PER_BATCH) {
    const batch = repos.slice(i, i + MAX_REPOS_PER_BATCH);
    const query = new URLSearchParams({
      repos: batch.map((repo) => repo.fullName).join(','),
      tracks: batch.map((repo) => repo.track ?? 'all').join(','),
    });
    const resp = await fetch(apiUrl(`/api/github/artifacts?${query}`), {
      credentials: 'include',
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || !contentType.toLowerCase().includes('application/json')) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as BatchArtifactsResponse;
    merged.results.push(...data.results);
    merged.rateLimit = data.rateLimit;
    merged.authenticated = data.authenticated;
  }
  return merged;
}

interface FetchOptions {
  deviceSignedIn: boolean;
  backendCanDownload: boolean;
}

async function fetchResults(
  repos: TrackedRepo[],
  { deviceSignedIn, backendCanDownload }: FetchOptions,
): Promise<{ data: BatchArtifactsResponse; notice: string | null }> {
  let notice: string | null = null;
  if (!deviceSignedIn && !(isNativeCapacitorApp() && !backendCanDownload)) {
    const data = await fetchFromBackend(repos).catch(() => null);
    if (data) return { data, notice };
    if (!isNativeCapacitorApp()) {
      notice = 'Backend serwera jest niedostępny. Dane pochodzą z publicznego api.github.com.';
    }
  }
  return { data: await fetchBatchArtifactsDirect(repos), notice };
}

interface UseArtifactsOptions extends FetchOptions {
  trackedRepos: TrackedRepo[];
  /** Session check finished. */
  ready: boolean;
  /** Changes when somebody signs in or out. */
  accountKey: string;
}

export function useArtifacts({
  trackedRepos,
  ready,
  accountKey,
  deviceSignedIn,
  backendCanDownload,
}: UseArtifactsOptions) {
  const [cached] = useState(loadCachedResults);
  const [results, setResults] = useState<RepoArtifactsResult[]>(cached?.results ?? []);
  /** When the visible data was last confirmed by GitHub. */
  const [updatedAt, setUpdatedAt] = useState<number | null>(cached?.savedAt ?? null);
  /** Repositories (lower case) refreshed on their own after the whole list. */
  const [repoUpdatedAt, setRepoUpdatedAt] = useState<Record<string, number>>({});
  const [stale, setStale] = useState(Boolean(cached));
  const [rateLimit, setRateLimit] = useState<RateLimitInfo>(NO_LIMIT_INFO);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  const requestId = useRef(0);
  /** The whole list is being fetched or about to be. */
  const fullLoad = useRef(false);
  const lastAttempt = useRef(0);
  const visibleResults = useRef(results);

  const refresh = useCallback(() => setRefreshCount((count) => count + 1), []);

  /** Called when the user opens a list with all repositories or comes back to the app. */
  const refreshOnOpen = useCallback(() => {
    if (fullLoad.current) return;
    const minAge = accountKey ? OPEN_REFRESH_MS : OPEN_REFRESH_SIGNED_OUT_MS;
    if (Date.now() - lastAttempt.current > minAge) refresh();
  }, [accountKey, refresh]);

  const forgetResults = useCallback(() => {
    requestId.current += 1;
    clearCachedResults();
    visibleResults.current = [];
    setResults([]);
    setUpdatedAt(null);
    setRepoUpdatedAt({});
    setStale(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const id = ++requestId.current;
    fullLoad.current = true;
    const isCurrent = () => id === requestId.current;

    const load = async () => {
      if (trackedRepos.length === 0) {
        fullLoad.current = false;
        visibleResults.current = [];
        setResults([]);
        setError(null);
        setLoading(false);
        clearCachedResults();
        return;
      }

      lastAttempt.current = Date.now();
      setLoading(true);
      setError(null);

      const { data, notice } = await fetchResults(trackedRepos, {
        deviceSignedIn,
        backendCanDownload,
      });
      // A newer request (or sign-out) replaced this one: its answer must not win.
      if (!isCurrent()) return;
      fullLoad.current = false;

      const merged = mergeResults(visibleResults.current, data.results);
      const allFailed = data.results.every(isNetworkFailure);
      visibleResults.current = merged;
      setResults(merged);
      setRateLimit(data.rateLimit);
      setLoading(false);
      setStale(allFailed);
      if (allFailed) {
        setError('Nie udało się połączyć z GitHub. Spróbuj odświeżyć za chwilę.');
        return;
      }
      setError(notice);
      setUpdatedAt(Date.now());
      setRepoUpdatedAt({});
      saveCachedResults({ savedAt: Date.now(), results: merged });
    };

    // Several changes in a row (sign-in plus refresh) end up as one request.
    const timer = window.setTimeout(() => void load(), 50);
    return () => window.clearTimeout(timer);
  }, [ready, trackedRepos, accountKey, deviceSignedIn, backendCanDownload, refreshCount]);

  /** Fetches one repository; the others keep their data. */
  const refreshRepo = useCallback(
    async (repoFullName: string) => {
      // The whole list is already on its way and includes this repository.
      if (!ready || fullLoad.current) return;
      const key = repoFullName.toLowerCase();
      const repo = trackedRepos.find((item) => item.fullName.toLowerCase() === key);
      if (!repo) return;
      // Everything is out of date, so one repository would not be enough.
      if (stale) {
        refresh();
        return;
      }
      const id = ++requestId.current;
      setLoading(true);
      const { data, notice } = await fetchResults([repo], {
        deviceSignedIn,
        backendCanDownload,
      });
      if (id !== requestId.current) return;

      setLoading(false);
      setRateLimit(data.rateLimit);
      const [fresh] = mergeResults(visibleResults.current, data.results);
      if (!fresh) return;
      const isSame = (item: RepoArtifactsResult) => item.repoFullName.toLowerCase() === key;
      const merged = visibleResults.current.some(isSame)
        ? visibleResults.current.map((item) => (isSame(item) ? fresh : item))
        : [...visibleResults.current, fresh];
      visibleResults.current = merged;
      setResults(merged);
      if (data.results.every(isNetworkFailure)) return;
      setError(notice);
      setRepoUpdatedAt((prev) => ({ ...prev, [key]: Date.now() }));
      if (updatedAt) saveCachedResults({ savedAt: updatedAt, results: merged });
    },
    [ready, trackedRepos, stale, refresh, deviceSignedIn, backendCanDownload, updatedAt],
  );

  // Follow running builds until their files appear. One repository at a time keeps the number
  // of requests the same however many builds are running.
  const buildTurn = useRef(0);
  const buildingRepos = results
    .filter((item) => item.buildRuns?.some((run) => run.state !== 'failed'))
    .map((item) => item.repoFullName)
    .join(',');
  useEffect(() => {
    if (!accountKey || !buildingRepos || stale || loading) return;
    const names = buildingRepos.split(',');
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      buildTurn.current += 1;
      void refreshRepo(names[buildTurn.current % names.length]);
    }, BUILD_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [accountKey, buildingRepos, stale, loading, refreshRepo]);

  // Coming back to the app or going online refreshes the list.
  useEffect(() => {
    const refreshIfOld = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - lastAttempt.current > AUTO_REFRESH_MS) refresh();
    };
    const refreshOnReturn = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      // A request that hung while the app was in the background must not block a new one.
      if (Date.now() - lastAttempt.current > AUTO_REFRESH_MS) refresh();
      else refreshOnOpen();
    };
    document.addEventListener('visibilitychange', refreshOnReturn);
    window.addEventListener('online', refresh);
    // An open app also keeps up; without an account GitHub allows too few requests for that.
    const timer = accountKey ? window.setInterval(refreshIfOld, AGE_CHECK_MS) : undefined;
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.removeEventListener('online', refresh);
    };
  }, [refresh, refreshOnOpen, accountKey]);

  return {
    results,
    updatedAt,
    repoUpdatedAt,
    stale,
    rateLimit,
    loading,
    error,
    refresh,
    refreshOnOpen,
    refreshRepo,
    forgetResults,
  };
}
