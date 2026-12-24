// Finds the Android version of a project that its author keeps in a separate repository.
import type { GitHubRepoSummary } from '../types/github.ts';
import { fetchRepoFiles, mapRepo, type GitHubJsonFetcher } from './github.ts';

const MAX_CHECKED = 3;
const PLATFORM_WORDS =
  /^(android|app|apk|mobile|desktop|ios|web|website|client|clients|server|core)$/;

/** "better-xcloud-android" -> "betterxcloud"; empty when only platform words are left. */
function coreName(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !PLATFORM_WORDS.test(word))
    .join('');
}

/** Other apps of the same author must not be suggested, so the names have to match. */
export function isAndroidCompanion(repoName: string, candidateName: string): boolean {
  if (repoName.toLowerCase() === candidateName.toLowerCase()) return false;
  if (!/android/i.test(candidateName)) return false;
  const candidate = coreName(candidateName);
  // An organization of one product often calls the repository just "android".
  return candidate === '' || candidate === coreName(repoName);
}

/** Resolves with null when there is none; throws when GitHub could not answer. */
export async function findAndroidCompanion(
  owner: string,
  repo: string,
  getJson: GitHubJsonFetcher,
): Promise<GitHubRepoSummary | null> {
  const query = encodeURIComponent(`android in:name user:${owner}`);
  const resp = await getJson(`/search/repositories?q=${query}&per_page=50`);
  if (resp.status !== 200) throw new Error(`HTTP ${resp.status}`);
  const items = (resp.data as { items?: Array<Parameters<typeof mapRepo>[0]> } | null)?.items ?? [];
  const candidates = items
    .map(mapRepo)
    .filter(
      (item) =>
        item.owner.toLowerCase() === owner.toLowerCase() && isAndroidCompanion(repo, item.name),
    )
    // An exact name match beats a bare "android".
    .sort((a, b) => coreName(b.name).length - coreName(a.name).length)
    .slice(0, MAX_CHECKED);

  for (const candidate of candidates) {
    const { result } = await fetchRepoFiles(
      candidate.owner,
      candidate.name,
      getJson,
      false,
      'releases',
    );
    if (result.artifacts.some((file) => /\.apk$/i.test(file.name))) return candidate;
  }
  return null;
}
