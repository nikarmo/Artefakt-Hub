import type { RepoArtifactsResult } from '../types/github';

const CACHE_KEY = 'artefakthub_results_cache_v1';
const MAX_CACHED_PER_REPO = 50;

export interface CachedResults {
  savedAt: number;
  results: RepoArtifactsResult[];
}

export function loadCachedResults(): CachedResults | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null') as CachedResults;
    return parsed && typeof parsed.savedAt === 'number' && Array.isArray(parsed.results)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export function saveCachedResults(cache: CachedResults): void {
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        savedAt: cache.savedAt,
        results: cache.results.map((item) => ({
          ...item,
          artifacts: item.artifacts.slice(0, MAX_CACHED_PER_REPO),
        })),
      }),
    );
  } catch {
    // Quota exceeded: offline mode shows the previous copy.
  }
}

/** Private repositories may be listed, so signing out removes the copy. */
export function clearCachedResults(): void {
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    // Storage unavailable.
  }
}

/** A failure without an HTTP status is a network problem: keep showing what we had. */
export function isNetworkFailure(result: RepoArtifactsResult): boolean {
  return Boolean(result.error) && result.statusCode === undefined;
}

export function mergeResults(
  previous: RepoArtifactsResult[],
  next: RepoArtifactsResult[],
): RepoArtifactsResult[] {
  const known = new Map(previous.map((item) => [item.repoFullName.toLowerCase(), item]));
  return next.map((item) => {
    const old = known.get(item.repoFullName.toLowerCase());
    return old && isNetworkFailure(item) ? { ...old, error: item.error } : item;
  });
}
