import type { ArtifactItem, ArtifactPlatform, ArtifactSource } from '../types/github';
import { artifactStem } from './appUpdates';
import { getExpiryInfo } from './formatters';

export type StatusFilter = 'ready' | 'latest' | 'all' | 'expired';
export type SortMode = 'newest' | 'largest' | 'name' | 'expiring';

export interface ArtifactFilters {
  searchQuery: string;
  statusFilter: StatusFilter;
  sourceFilter: 'all' | ArtifactSource;
  platformFilter: 'all' | ArtifactPlatform;
  sortMode: SortMode;
}

export const DEFAULT_FILTERS: ArtifactFilters = {
  searchQuery: '',
  statusFilter: 'ready',
  sourceFilter: 'all',
  platformFilter: 'all',
  sortMode: 'newest',
};

const isExpired = (item: ArtifactItem) =>
  getExpiryInfo(item.expiresAt, item.expired).status === 'expired';
const time = (iso: string) => Date.parse(iso) || 0;
/** Release assets never expire, so they sort after everything that does. */
const expiryTime = (item: ArtifactItem) => Date.parse(item.expiresAt) || Number.MAX_SAFE_INTEGER;

const COMPARATORS: Record<SortMode, (a: ArtifactItem, b: ArtifactItem) => number> = {
  newest: (a, b) => time(b.createdAt) - time(a.createdAt),
  largest: (a, b) => b.sizeInBytes - a.sizeInBytes,
  name: (a, b) => a.name.localeCompare(b.name, 'pl'),
  expiring: (a, b) => expiryTime(a) - expiryTime(b),
};

export function filterArtifacts(
  artifacts: ArtifactItem[],
  filters: ArtifactFilters,
  repoFullName: string | null,
): ArtifactItem[] {
  const query = filters.searchQuery.trim().toLowerCase();
  const repo = repoFullName?.toLowerCase();

  let list = artifacts.filter((item) => {
    if (repo && item.repoFullName.toLowerCase() !== repo) return false;
    if (filters.statusFilter !== 'all') {
      if (isExpired(item) !== (filters.statusFilter === 'expired')) return false;
    }
    if (filters.sourceFilter !== 'all' && item.source !== filters.sourceFilter) return false;
    if (filters.platformFilter !== 'all' && item.platform !== filters.platformFilter) return false;
    return (
      !query ||
      [item.name, item.repoFullName, item.headBranch, item.headSha, item.releaseTag].some((text) =>
        text?.toLowerCase().includes(query),
      )
    );
  });

  if (filters.statusFilter === 'latest') {
    // One entry per app variant: names usually differ only by version or build number.
    const newest = new Map<string, ArtifactItem>();
    for (const item of [...list].sort(COMPARATORS.newest)) {
      const key = `${item.source}:${item.repoFullName.toLowerCase()}:${artifactStem(item.name)}`;
      if (!newest.has(key)) newest.set(key, item);
    }
    list = [...newest.values()];
  }
  return list.sort(COMPARATORS[filters.sortMode]);
}
