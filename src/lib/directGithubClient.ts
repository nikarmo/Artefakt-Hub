import { findAndroidCompanion } from '../shared/companion';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  BatchArtifactsResponse,
  GitHubRepoSummary,
  RateLimitInfo,
  RepoArtifactsResult,
  RepoTrack,
} from '../types/github';
import {
  GITHUB_API_BASE,
  OWN_REPOS_PATH,
  describeGitHubError,
  fetchRepoFiles,
  fetchRepoPages,
  mapRepo,
  parseRateLimit,
  publicUserReposPath,
  type GitHubJsonFetcher,
} from '../shared/github';
import { ensureFreshSession, getDeviceAccessToken } from './githubDeviceAuth';

const CONCURRENT_REPOS = 4;

/** Calls api.github.com straight from the device, signed in when Device Flow is active. */
const githubGetJson: GitHubJsonFetcher = async (path) => {
  await ensureFreshSession();
  const token = getDeviceAccessToken();
  const url = `${GITHUB_API_BASE}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  if (!Capacitor.isNativePlatform()) {
    const resp = await fetch(url, { headers });
    return {
      status: resp.status,
      headers: Object.fromEntries(resp.headers.entries()),
      data: await resp.json().catch(() => null),
    };
  }

  const resp = await CapacitorHttp.get({
    url,
    headers,
    connectTimeout: 12_000,
    readTimeout: 20_000,
  });
  let data: unknown = resp.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = null;
    }
  }
  return {
    status: resp.status,
    headers: Object.fromEntries(
      Object.entries(resp.headers || {}).map(([key, value]) => [key.toLowerCase(), String(value)]),
    ),
    data,
  };
};

type RepoListResult = { ok: true; repos: GitHubRepoSummary[] } | { ok: false; error: string };

export async function fetchPublicRepoDirect(
  owner: string,
  repo: string,
): Promise<{ ok: true; repo: GitHubRepoSummary } | { ok: false; error: string }> {
  const resp = await githubGetJson(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
  if (resp.status !== 200 || !resp.data) {
    const authed = Boolean(getDeviceAccessToken());
    return {
      ok: false,
      error: describeGitHubError(resp.status, parseRateLimit(resp.headers), authed),
    };
  }
  return { ok: true, repo: mapRepo(resp.data as Parameters<typeof mapRepo>[0]) };
}

export async function fetchMyReposDirect(): Promise<RepoListResult> {
  if (!getDeviceAccessToken()) {
    return {
      ok: false,
      error: 'Zaloguj się kodem GitHub w Ustawieniach, aby wczytać własne repozytoria.',
    };
  }
  const { repos, rateLimit, status } = await fetchRepoPages(OWN_REPOS_PATH, githubGetJson);
  return status === 200
    ? { ok: true, repos }
    : { ok: false, error: describeGitHubError(status, rateLimit, true) };
}

export async function fetchPublicUserReposDirect(username: string): Promise<RepoListResult> {
  const { repos, rateLimit, status } = await fetchRepoPages(
    publicUserReposPath(username),
    githubGetJson,
  );
  if (status === 200) return { ok: true, repos };
  return {
    ok: false,
    error:
      status === 404
        ? `Nie znaleziono użytkownika lub organizacji "${username}".`
        : describeGitHubError(status, rateLimit, Boolean(getDeviceAccessToken())),
  };
}

export async function fetchBatchArtifactsDirect(
  repos: Array<{ fullName: string; track?: RepoTrack }>,
): Promise<BatchArtifactsResponse> {
  const authenticated = Boolean(getDeviceAccessToken());
  const results: RepoArtifactsResult[] = [];
  let rateLimit: RateLimitInfo = { remaining: null, limit: null, resetAt: null };

  for (let i = 0; i < repos.length; i += CONCURRENT_REPOS) {
    const settled = await Promise.all(
      repos.slice(i, i + CONCURRENT_REPOS).map(async ({ fullName, track }) => {
        const [owner = '', repo = ''] = fullName.split('/');
        try {
          return await fetchRepoFiles(owner, repo, githubGetJson, authenticated, track);
        } catch {
          return {
            result: {
              repoFullName: fullName,
              artifacts: [],
              totalCount: 0,
              error: 'Nie udało się połączyć z api.github.com.',
            },
            rateLimit,
          };
        }
      }),
    );
    for (const item of settled) {
      results.push(item.result);
      if (item.rateLimit.remaining !== null) rateLimit = item.rateLimit;
    }
  }

  return { results, rateLimit, authenticated };
}

export function findAndroidCompanionDirect(owner: string, repo: string) {
  return findAndroidCompanion(owner, repo, githubGetJson);
}
