import type { ArtifactItem, RepoArtifactsResult, RepoTrack, TrackedRepo } from '../types/github';
import { isInstallerFile } from '../shared/zipRules';
import { matchApks, type ApkFit } from './apkMatch';
import type { ArtifactFilters } from './artifactFilters';

export interface ReleaseGroup {
  key: string;
  repoFullName: string;
  tag: string;
  prerelease: boolean;
  url: string;
  /** Upload time of the newest file. */
  createdAt: string;
  files: ArtifactItem[];
  /** Which APKs suit this phone, by file name. */
  fits: Map<string, ApkFit>;
}

/** Repositories saved before 1.6 have no "track" and show everything. */
export function tracksSource(repo: TrackedRepo, source: ArtifactItem['source']): boolean {
  if (!repo.track || repo.track === 'all') return true;
  return (repo.track === 'releases') === (source === 'release');
}

export function combineTracks(a: RepoTrack | undefined, b: RepoTrack | undefined): RepoTrack {
  return a && a === b ? a : 'all';
}

/** Adds repositories; one that is already tracked gains the newly chosen source. */
export function addTrackedRepos(current: TrackedRepo[], added: TrackedRepo[]): TrackedRepo[] {
  const incoming = new Map(added.map((repo) => [repo.fullName.toLowerCase(), repo]));
  let changed = false;
  const updated = current.map((repo) => {
    const key = repo.fullName.toLowerCase();
    const extra = incoming.get(key);
    if (!extra) return repo;
    incoming.delete(key);
    const track = combineTracks(repo.track, extra.track);
    if (track === (repo.track ?? 'all')) return repo;
    changed = true;
    return { ...repo, track };
  });
  return incoming.size > 0 || changed ? [...incoming.values(), ...updated] : current;
}

/** Drops files from sources the user does not track in that repository. */
export function applyTracks(
  results: RepoArtifactsResult[],
  repos: TrackedRepo[],
): RepoArtifactsResult[] {
  const byName = new Map(repos.map((repo) => [repo.fullName.toLowerCase(), repo]));
  return results.flatMap((result) => {
    const repo = byName.get(result.repoFullName.toLowerCase());
    if (!repo) return [];
    return [{ ...result, artifacts: result.artifacts.filter((a) => tracksSource(repo, a.source)) }];
  });
}

/** Pinned repositories first; otherwise the order stays as it was. */
export function sortPinned(repos: TrackedRepo[]): TrackedRepo[] {
  return [...repos].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}

const time = (iso: string) => Date.parse(iso) || 0;

/** Checksums, signatures and updater metadata go last; APKs go first on Android. */
function fileRank(file: ArtifactItem, preferAndroid: boolean, fit?: ApkFit): number {
  if (
    /\.(sha\d*|sha\d+sum|md5|sig|asc|minisig|pem|blockmap|ya?ml|json|txt|sbom)$/i.test(file.name)
  ) {
    return 3;
  }
  if (fit) return fit === 'best' ? -1 : 0.5;
  if (preferAndroid && /\.apk$/i.test(file.name)) return 0;
  return isInstallerFile(file.name) ? 1 : 2;
}

/** Newest release first. "latest" keeps one per repository, plus the newest stable one. */
export function groupReleases(
  items: ArtifactItem[],
  filters: Pick<ArtifactFilters, 'searchQuery' | 'platformFilter' | 'statusFilter'>,
  repoFullName: string | null,
  preferAndroid: boolean,
  deviceAbis: string[] = [],
): ReleaseGroup[] {
  const groups = new Map<string, ReleaseGroup>();
  for (const item of items) {
    if (item.source !== 'release') continue;
    if (repoFullName && item.repoFullName.toLowerCase() !== repoFullName.toLowerCase()) continue;
    const tag = item.releaseTag ?? '';
    const key = `${item.repoFullName}@${tag}`;
    const group = groups.get(key);
    if (group) {
      group.files.push(item);
      if (time(item.createdAt) > time(group.createdAt)) group.createdAt = item.createdAt;
    } else {
      groups.set(key, {
        key,
        repoFullName: item.repoFullName,
        tag,
        prerelease: item.prerelease,
        url: item.githubRunUrl,
        createdAt: item.createdAt,
        files: [item],
        fits: new Map(),
      });
    }
  }

  let list = [...groups.values()].sort((a, b) => time(b.createdAt) - time(a.createdAt));
  if (filters.statusFilter === 'latest') {
    const seen = new Map<string, 'prerelease' | 'stable'>();
    list = list.filter((group) => {
      const previous = seen.get(group.repoFullName);
      if (previous === 'stable' || (previous && group.prerelease)) return false;
      seen.set(group.repoFullName, group.prerelease ? 'prerelease' : 'stable');
      return true;
    });
  }

  const query = filters.searchQuery.trim().toLowerCase();
  return list.flatMap((group) => {
    const groupMatches =
      !query || `${group.repoFullName} ${group.tag}`.toLowerCase().includes(query);
    const fits = matchApks(
      group.files.map((file) => file.name),
      deviceAbis,
    );
    const files = group.files
      .filter(
        (file) =>
          (groupMatches || file.name.toLowerCase().includes(query)) &&
          (filters.platformFilter === 'all' || file.platform === filters.platformFilter),
      )
      .sort(
        (a, b) =>
          fileRank(a, preferAndroid, fits.get(a.name)) -
            fileRank(b, preferAndroid, fits.get(b.name)) || a.name.localeCompare(b.name, 'pl'),
      );
    return files.length > 0 ? [{ ...group, files, fits }] : [];
  });
}
