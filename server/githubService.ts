import type {
  GitHubRepoSummary,
  GitHubUser,
  RateLimitInfo,
  RepoTrack,
} from '../src/types/github.ts';
import {
  GITHUB_API_BASE,
  OWN_REPOS_PATH,
  fetchRepoFiles,
  fetchRepoPages,
  mapRepo,
  parseRateLimit,
  publicUserReposPath,
  type GitHubJsonFetcher,
} from '../src/shared/github.ts';

const VALID_SEGMENT_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const VALID_ID_RE = /^\d{1,15}$/;
const PUBLIC_CHECK_TTL_MS = 5 * 60 * 1000;
const PUBLIC_CHECK_MAX_ENTRIES = 1000;

export function isValidGitHubSegment(value: string): boolean {
  return value !== '.' && value !== '..' && VALID_SEGMENT_RE.test(value);
}

export function isValidArtifactId(value: string): boolean {
  return VALID_ID_RE.test(value);
}

export function isAllowedArtifactDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.github.com') ||
      host.endsWith('.blob.core.windows.net')
    );
  } catch {
    return false;
  }
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'artifact'
  );
}

function buildGitHubHeaders(
  token: string | null,
  accept = 'application/vnd.github+json',
): Record<string, string> {
  return {
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ArtefaktHub-Actions-Collector',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function createJsonFetcher(token: string | null): GitHubJsonFetcher {
  return async (path) => {
    const resp = await fetch(`${GITHUB_API_BASE}${path}`, { headers: buildGitHubHeaders(token) });
    return {
      status: resp.status,
      headers: Object.fromEntries(resp.headers.entries()),
      data: await resp.json().catch(() => null),
    };
  };
}

const publicChecks = new Map<string, { isPublic: boolean; expiresAt: number }>();

export function clearPublicRepoCache(): void {
  publicChecks.clear();
}

/**
 * The server's own GITHUB_TOKEN may read private repositories, and anyone can call this backend.
 * It is therefore only ever used on behalf of anonymous visitors for repositories GitHub
 * reports as public. Any doubt counts as "not public".
 */
export async function isPublicRepo(owner: string, repo: string, token: string): Promise<boolean> {
  const key = `${owner}/${repo}`.toLowerCase();
  const cached = publicChecks.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.isPublic;

  let isPublic = false;
  try {
    const resp = await createJsonFetcher(token)(`/repos/${owner}/${repo}`);
    if (resp.status >= 500 || resp.status === 403 || resp.status === 429) return false;
    const data = resp.data as { private?: boolean; visibility?: string } | null;
    isPublic =
      resp.status === 200 &&
      data?.private === false &&
      (data.visibility === undefined || data.visibility === 'public');
  } catch {
    return false;
  }

  if (publicChecks.size >= PUBLIC_CHECK_MAX_ENTRIES) publicChecks.clear();
  publicChecks.set(key, { isPublic, expiresAt: Date.now() + PUBLIC_CHECK_TTL_MS });
  return isPublic;
}

export async function fetchGitHubUser(token: string): Promise<GitHubUser | null> {
  const resp = await createJsonFetcher(token)('/user');
  const data = resp.data as Partial<GitHubUser> | null;
  if (resp.status !== 200 || !data?.login) return null;
  return {
    login: data.login,
    name: data.name ?? null,
    avatar_url: data.avatar_url ?? '',
    html_url: data.html_url ?? `https://github.com/${encodeURIComponent(data.login)}`,
  };
}

export function fetchAuthenticatedUserRepos(token: string) {
  return fetchRepoPages(OWN_REPOS_PATH, createJsonFetcher(token));
}

export function fetchPublicUserRepos(username: string, token: string | null) {
  return fetchRepoPages(publicUserReposPath(username), createJsonFetcher(token));
}

export async function fetchRepoInfo(
  owner: string,
  repo: string,
  token: string | null,
): Promise<{ repo: GitHubRepoSummary | null; rateLimit: RateLimitInfo; statusCode: number }> {
  const resp = await createJsonFetcher(token)(`/repos/${owner}/${repo}`);
  return {
    repo: resp.status === 200 ? mapRepo(resp.data as Parameters<typeof mapRepo>[0]) : null,
    rateLimit: parseRateLimit(resp.headers),
    statusCode: resp.status,
  };
}

export function fetchRepoArtifacts(
  owner: string,
  repo: string,
  token: string | null,
  track: RepoTrack,
) {
  return fetchRepoFiles(owner, repo, createJsonFetcher(token), Boolean(token), track);
}

export type ResolvedDownload =
  { ok: true; response: Response; filename: string } | { ok: false; status: number; error: string };

async function fetchWithSafeRedirect(url: string, headers: Record<string, string>) {
  // Manual redirect: the Authorization header must not reach the storage host.
  const first = await fetch(url, { headers, redirect: 'manual' });
  if (![301, 302, 303, 307, 308].includes(first.status)) return first;
  const location = first.headers.get('location');
  if (!location || !isAllowedArtifactDownloadUrl(location)) return null;
  return fetch(location, { redirect: 'follow' });
}

async function resolveDownload(
  metaPath: string,
  downloadPath: string,
  accept: string,
  token: string,
  nameFor: (rawName: string | undefined) => string,
): Promise<ResolvedDownload> {
  const meta = await createJsonFetcher(token)(metaPath);
  const info = (meta.status === 200 ? meta.data : {}) as { name?: string; expired?: boolean };
  if (info.expired) {
    return { ok: false, status: 410, error: 'Ten artefakt wygasł i nie można go już pobrać.' };
  }

  const resp = await fetchWithSafeRedirect(
    `${GITHUB_API_BASE}${downloadPath}`,
    buildGitHubHeaders(token, accept),
  );
  if (!resp) {
    return { ok: false, status: 500, error: 'Nieprawidłowy adres przekierowania z GitHub.' };
  }
  if (resp.ok && resp.body) {
    return { ok: true, response: resp, filename: nameFor(info.name) };
  }
  if (resp.status === 410) {
    return { ok: false, status: 410, error: 'Ten artefakt wygasł i został usunięty z GitHub.' };
  }
  if (resp.status === 401 || resp.status === 403) {
    return {
      ok: false,
      status: resp.status,
      error: 'Brak uprawnień do pobrania pliku. Połącz konto GitHub z dostępem do repozytorium.',
    };
  }
  return {
    ok: false,
    status: resp.status === 404 ? 404 : 500,
    error: `Nie udało się pobrać pliku (kod ${resp.status}).`,
  };
}

export function resolveArtifactDownload(
  owner: string,
  repo: string,
  artifactId: string,
  token: string,
): Promise<ResolvedDownload> {
  const path = `/repos/${owner}/${repo}/actions/artifacts/${artifactId}`;
  return resolveDownload(path, `${path}/zip`, 'application/vnd.github+json', token, (name) => {
    const base = sanitizeFilename(name || `artifact-${artifactId}`);
    return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
  });
}

export function resolveReleaseAssetDownload(
  owner: string,
  repo: string,
  assetId: string,
  token: string,
): Promise<ResolvedDownload> {
  const path = `/repos/${owner}/${repo}/releases/assets/${assetId}`;
  return resolveDownload(path, path, 'application/octet-stream', token, (name) =>
    sanitizeFilename(name || `asset-${assetId}`),
  );
}
