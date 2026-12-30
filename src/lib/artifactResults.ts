import type { RepoArtifactsResult } from '../types/github';

const CACHE_KEY = 'artefakthub_results_cache_v1';
const MAX_CACHED_PER_SOURCE = 50;
const MAX_CACHED_NOTES = 2;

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
          // They will have finished long before the copy is shown.
          activeRuns: undefined,
          releaseNotes: Object.fromEntries(
            Object.entries(item.releaseNotes ?? {}).slice(0, MAX_CACHED_NOTES),
          ),
          artifacts: (['actions', 'release'] as const).flatMap((source) =>
            item.artifacts.filter((a) => a.source === source).slice(0, MAX_CACHED_PER_SOURCE),
          ),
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
