// GitHub mapping and fetching rules shared by the Express backend and the client,
// so both show the same platforms, limits and error messages.
import type {
  ArtifactItem,
  ArtifactPlatform,
  BuildRun,
  GitHubRepoSummary,
  RateLimitInfo,
  RepoArtifactsResult,
  RepoTrack,
} from '../types/github.ts';

export const GITHUB_API_BASE = 'https://api.github.com';
export const PAGE_SIZE = 100;
export const MAX_ARTIFACT_PAGES = 3;
export const MAX_REPO_PAGES = 5;
export const RELEASES_PER_REPO = 10;
const RECENT_RUNS = 20;
const FAILED_RUN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FAILED_CONCLUSIONS = ['failure', 'timed_out', 'startup_failure'];
const MAX_NOTES_LENGTH = 8000;
/** The backend refuses more repositories per request; clients split longer lists. */
export const MAX_REPOS_PER_BATCH = 25;

export interface GitHubJsonResponse {
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  data: unknown;
}

export type GitHubJsonFetcher = (path: string) => Promise<GitHubJsonResponse>;

const PLATFORM_RULES: Array<{
  platform: ArtifactPlatform;
  words: string[];
  extensions: Array<[needle: string, label: string]>;
  fallback: string;
}> = [
  {
    platform: 'android',
    words: ['apk', 'aab', 'android'],
    extensions: [['aab', 'AAB']],
    fallback: 'APK',
  },
  {
    platform: 'ios',
    words: ['ios', 'ipa', 'iphone', 'ipad', 'xcode', 'xcarchive'],
    extensions: [],
    fallback: 'IPA',
  },
  {
    platform: 'windows',
    words: [
      'win',
      'win32',
      'win64',
      'windows',
      'msvc',
      'mingw',
      'exe',
      'msi',
      'msix',
      'nsis',
      'setup',
    ],
    extensions: [
      ['msi', 'MSI'],
      ['exe', 'EXE'],
    ],
    fallback: 'WIN',
  },
  {
    platform: 'macos',
    words: ['mac', 'macos', 'darwin', 'osx', 'apple', 'dmg', 'pkg'],
    extensions: [
      ['dmg', 'DMG'],
      ['pkg', 'PKG'],
    ],
    fallback: 'macOS',
  },
  {
    platform: 'linux',
    words: [
      'linux',
      'ubuntu',
      'debian',
      'appimage',
      'deb',
      'rpm',
      'flatpak',
      'snap',
      'musl',
      'gnu',
    ],
    extensions: [
      ['appimage', 'AppImage'],
      ['deb', 'DEB'],
      ['rpm', 'RPM'],
    ],
    fallback: 'Linux',
  },
  {
    platform: 'web',
    words: [
      'web',
      'dist',
      'build',
      'static',
      'site',
      'bundle',
      'frontend',
      'spa',
      'pwa',
      'storybook',
      'docs',
      'pages',
    ],
    extensions: [],
    fallback: 'WEB',
  },
];

export function inferArtifactPlatform(name: string): {
  platform: ArtifactPlatform;
  detectedExtension: string;
} {
  // Split on every separator, underscore included ("app_android" must match "android").
  const words = new Set(name.toLowerCase().split(/[^a-z0-9]+/));
  for (const rule of PLATFORM_RULES) {
    if (!rule.words.some((word) => words.has(word))) continue;
    const match = rule.extensions.find(([needle]) => words.has(needle));
    return { platform: rule.platform, detectedExtension: match ? match[1] : rule.fallback };
  }
  return { platform: 'other', detectedExtension: 'ZIP' };
}

export function parseRateLimit(headers: Record<string, string>): RateLimitInfo {
  const read = (name: string): number | null => {
    const value = Number.parseInt(headers[name] ?? '', 10);
    return Number.isFinite(value) ? value : null;
  };
  const reset = read('x-ratelimit-reset');
  return {
    remaining: read('x-ratelimit-remaining'),
    limit: read('x-ratelimit-limit'),
    resetAt: reset ? new Date(reset * 1000).toISOString() : null,
  };
}

interface RawRepo {
  full_name: string;
  name: string;
  owner?: { login?: string };
  description?: string | null;
  private?: boolean;
  html_url?: string;
  default_branch?: string;
  pushed_at?: string | null;
  language?: string | null;
  stargazers_count?: number;
}

export function mapRepo(raw: RawRepo): GitHubRepoSummary {
  return {
    full_name: raw.full_name,
    owner: raw.owner?.login || raw.full_name.split('/')[0] || '',
    name: raw.name,
    description: raw.description ?? null,
    private: Boolean(raw.private),
    html_url: raw.html_url || `https://github.com/${raw.full_name}`,
    default_branch: raw.default_branch || 'main',
    pushed_at: raw.pushed_at ?? null,
    language: raw.language ?? null,
    stargazers_count: raw.stargazers_count ?? 0,
  };
}

interface RawArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  created_at: string;
  updated_at: string;
  expires_at: string;
  digest?: string | null;
  workflow_run?: { id?: number; head_branch?: string; head_sha?: string } | null;
}

interface RawRelease {
  tag_name: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  target_commitish?: string;
  body?: string | null;
  assets?: Array<{
    id: number;
    name: string;
    size: number;
    state?: string;
    created_at: string;
    updated_at: string;
    browser_download_url: string;
    digest?: string | null;
  }>;
}

export function mapArtifact(raw: RawArtifact, owner: string, repo: string): ArtifactItem {
  const runId = raw.workflow_run?.id ?? null;
  const actionsUrl = `https://github.com/${owner}/${repo}/actions`;
  return {
    uid: `a:${raw.id}`,
    source: 'actions',
    releaseTag: null,
    prerelease: false,
    releaseAssetUrl: null,
    id: raw.id,
    name: raw.name,
    repoFullName: `${owner}/${repo}`,
    owner,
    repo,
    sizeInBytes: raw.size_in_bytes,
    expired: Boolean(raw.expired),
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    expiresAt: raw.expires_at,
    workflowRunId: runId,
    headBranch: raw.workflow_run?.head_branch ?? null,
    headSha: raw.workflow_run?.head_sha ?? null,
    githubRunUrl: runId ? `${actionsUrl}/runs/${runId}#artifacts` : actionsUrl,
    directDownloadPath: `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/artifacts/${raw.id}/download`,
    digest: raw.digest ?? null,
    ...inferArtifactPlatform(raw.name),
  };
}

interface RawRun {
  id: number;
  name?: string | null;
  display_title?: string | null;
  head_branch?: string | null;
  status?: string | null;
  conclusion?: string | null;
  workflow_id?: number;
  created_at: string;
  updated_at?: string;
  run_started_at?: string | null;
}

/**
 * Unfinished runs and recent failures, newest first. A failure is left out once the same
 * workflow has run again on that branch.
 */
export function mapBuildRuns(
  data: unknown,
  owner: string,
  repo: string,
  now = Date.now(),
): BuildRun[] {
  const runs = (data as { workflow_runs?: RawRun[] } | null)?.workflow_runs ?? [];
  const seen = new Set<string>();
  // GitHub lists the newest runs first.
  return runs.flatMap((run) => {
    const key = `${run.workflow_id ?? run.name}:${run.head_branch}`;
    const isLatest = !seen.has(key);
    seen.add(key);

    const endedAt = run.updated_at || run.created_at;
    const failed =
      run.status === 'completed' &&
      isLatest &&
      FAILED_CONCLUSIONS.includes(run.conclusion ?? '') &&
      now - Date.parse(endedAt) < FAILED_RUN_MAX_AGE_MS;
    if (!run.status || (run.status === 'completed' && !failed)) return [];
    return [
      {
        id: run.id,
        title: run.display_title || run.name || `#${run.id}`,
        workflow: run.name ?? '',
        branch: run.head_branch ?? null,
        state: failed ? 'failed' : run.status === 'in_progress' ? 'running' : 'queued',
        since: failed ? endedAt : run.run_started_at || run.created_at,
        url: `https://github.com/${owner}/${repo}/actions/runs/${run.id}`,
      } satisfies BuildRun,
    ];
  });
}

export function mapReleaseAssets(raw: RawRelease, owner: string, repo: string): ArtifactItem[] {
  if (raw.draft) return [];
  return (raw.assets ?? [])
    .filter((asset) => !asset.state || asset.state === 'uploaded')
    .map((asset) => ({
      uid: `r:${asset.id}`,
      source: 'release' as const,
      releaseTag: raw.tag_name,
      prerelease: Boolean(raw.prerelease),
      releaseAssetUrl: asset.browser_download_url,
      id: asset.id,
      name: asset.name,
      repoFullName: `${owner}/${repo}`,
      owner,
      repo,
      sizeInBytes: asset.size,
      expired: false,
      createdAt: asset.created_at,
      updatedAt: asset.updated_at,
      expiresAt: '',
      workflowRunId: null,
      headBranch: null,
      headSha: null,
      githubRunUrl: raw.html_url,
      directDownloadPath: `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/release-assets/${asset.id}/download`,
      digest: asset.digest ?? null,
      ...inferArtifactPlatform(asset.name),
    }));
}

export function describeGitHubError(
  status: number,
  rateLimit: RateLimitInfo,
  authenticated: boolean,
): string {
  if (status === 404) {
    return authenticated
      ? 'Nie znaleziono repozytorium lub Twoje konto GitHub nie ma do niego dostępu.'
      : 'Repozytorium nie istnieje lub jest prywatne (prywatne wymaga połączenia z GitHub).';
  }
  if (status === 401) return 'Sesja GitHub wygasła. Połącz konto ponownie.';
  if ((status === 403 || status === 429) && rateLimit.remaining === 0) {
    return authenticated
      ? 'Wyczerpano limit zapytań GitHub API. Spróbuj ponownie po jego odnowieniu.'
      : 'Wyczerpano publiczny limit GitHub API (60/h). Połącz konto GitHub, aby zwiększyć go do 5000/h.';
  }
  if (status === 403) return 'Brak uprawnień do tego repozytorium.';
  return `Błąd GitHub API (${status}).`;
}

const isOk = (status: number) => status >= 200 && status < 300;

export function parseRepoTrack(value: string | undefined): RepoTrack {
  return value === 'actions' || value === 'releases' ? value : 'all';
}

const NOT_FETCHED: GitHubJsonResponse = { status: 200, headers: {}, data: null };

/** Fetches Actions artifacts (paged), unfinished or failed runs and release assets of one repository. */
export async function fetchRepoFiles(
  owner: string,
  repo: string,
  getJson: GitHubJsonFetcher,
  authenticated: boolean,
  track: RepoTrack = 'all',
): Promise<{ result: RepoArtifactsResult; rateLimit: RateLimitInfo }> {
  const repoFullName = `${owner}/${repo}`;
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [firstPage, releases, runs] = await Promise.all([
    track === 'releases'
      ? NOT_FETCHED
      : getJson(`${base}/actions/artifacts?per_page=${PAGE_SIZE}&page=1`),
    track === 'actions'
      ? NOT_FETCHED
      : getJson(`${base}/releases?per_page=${RELEASES_PER_REPO}`).catch((err: unknown) => {
          // Next to artifacts releases are an extra: their failure must not hide the rest.
          if (track === 'releases') throw err;
          return null;
        }),
    // Signed out, the limit of 60 requests per hour is too small for this extra.
    track === 'releases' || !authenticated
      ? null
      : getJson(`${base}/actions/runs?per_page=${RECENT_RUNS}`).catch(() => null),
  ]);
  const main = track === 'releases' && releases ? releases : firstPage;
  let rateLimit = parseRateLimit(main.headers);

  if (!isOk(main.status)) {
    return {
      result: {
        repoFullName,
        artifacts: [],
        totalCount: 0,
        error: describeGitHubError(main.status, rateLimit, authenticated),
        statusCode: main.status,
      },
      rateLimit,
    };
  }

  type Page = { total_count?: number; artifacts?: RawArtifact[] };
  const first = (firstPage.data ?? {}) as Page;
  const raw = [...(first.artifacts ?? [])];
  const totalCount = first.total_count ?? raw.length;
  for (let page = 2; page <= MAX_ARTIFACT_PAGES && raw.length < totalCount; page += 1) {
    const next = await getJson(`${base}/actions/artifacts?per_page=${PAGE_SIZE}&page=${page}`);
    if (!isOk(next.status)) break;
    const items = ((next.data ?? {}) as Page).artifacts ?? [];
    if (items.length === 0) break;
    raw.push(...items);
    rateLimit = parseRateLimit(next.headers);
  }

  const releaseList =
    releases && isOk(releases.status) && Array.isArray(releases.data)
      ? (releases.data as RawRelease[])
      : [];
  const releaseItems = releaseList.flatMap((item) => mapReleaseAssets(item, owner, repo));
  const releaseNotes = Object.fromEntries(
    releaseList.flatMap(({ tag_name, body, draft }) => {
      const text = body?.trim();
      if (!text || draft) return [];
      const isLong = text.length > MAX_NOTES_LENGTH;
      return [[tag_name, isLong ? `${text.slice(0, MAX_NOTES_LENGTH)}…` : text]];
    }),
  );
  const unique = new Map(raw.map((item) => [item.id, item]));

  return {
    result: {
      repoFullName,
      artifacts: [
        ...[...unique.values()].map((item) => mapArtifact(item, owner, repo)),
        ...releaseItems,
      ],
      totalCount,
      hiddenCount: Math.max(0, totalCount - unique.size),
      releaseNotes,
      buildRuns: runs && isOk(runs.status) ? mapBuildRuns(runs.data, owner, repo) : [],
    },
    rateLimit,
  };
}

/** Follows pages of a repository list until a short page or the page cap. */
export async function fetchRepoPages(
  path: string,
  getJson: GitHubJsonFetcher,
): Promise<{ repos: GitHubRepoSummary[]; rateLimit: RateLimitInfo; status: number }> {
  const repos: GitHubRepoSummary[] = [];
  let rateLimit: RateLimitInfo = { remaining: null, limit: null, resetAt: null };
  for (let page = 1; page <= MAX_REPO_PAGES; page += 1) {
    const resp = await getJson(`${path}&per_page=${PAGE_SIZE}&page=${page}`);
    rateLimit = parseRateLimit(resp.headers);
    if (!isOk(resp.status) || !Array.isArray(resp.data)) {
      if (page > 1) break;
      return { repos, rateLimit, status: resp.status };
    }
    repos.push(...(resp.data as RawRepo[]).map(mapRepo));
    if (resp.data.length < PAGE_SIZE) break;
  }
  return { repos, rateLimit, status: 200 };
}

export const OWN_REPOS_PATH =
  '/user/repos?sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member';

export function publicUserReposPath(username: string): string {
  return `/users/${encodeURIComponent(username)}/repos?sort=pushed&direction=desc&type=owner`;
}
