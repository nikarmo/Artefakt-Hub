import type {
  ArtifactItem,
  ArtifactPlatform,
  BatchArtifactsResponse,
  GitHubRepoSummary,
  RateLimitInfo,
  RepoArtifactsResult,
} from '../types/github';

const GITHUB_API_BASE = 'https://api.github.com';

function detectPlatform(name: string): {
  platform: ArtifactPlatform;
  detectedExtension: string | null;
} {
  const lower = name.toLowerCase();
  if (/(^|[-_.\s])(apk|aab|android)([-_.\s]|$)|\.apk$|\.aab$/.test(lower)) {
    return {
      platform: 'android',
      detectedExtension: lower.includes('aab') ? '.aab' : '.apk',
    };
  }
  if (/(^|[-_.\s])(ipa|ios|iphone|ipad)([-_.\s]|$)|\.ipa$/.test(lower)) {
    return { platform: 'ios', detectedExtension: '.ipa' };
  }
  if (/(^|[-_.\s])(win|win32|win64|windows|msi|exe|nsis|msvc)([-_.\s]|$)|\.exe$|\.msi$/.test(lower)) {
    return {
      platform: 'windows',
      detectedExtension: lower.includes('msi') ? '.msi' : '.exe',
    };
  }
  if (/(^|[-_.\s])(mac|macos|darwin|osx|dmg|apple)([-_.\s]|$)|\.dmg$|\.pkg$/.test(lower)) {
    return {
      platform: 'macos',
      detectedExtension: lower.includes('pkg') ? '.pkg' : '.dmg',
    };
  }
  if (/(^|[-_.\s])(linux|ubuntu|debian|appimage|deb|rpm|flatpak|snap)([-_.\s]|$)/.test(lower)) {
    return {
      platform: 'linux',
      detectedExtension: lower.includes('appimage')
        ? '.AppImage'
        : lower.includes('deb')
          ? '.deb'
          : lower.includes('rpm')
            ? '.rpm'
            : '.tar.gz',
    };
  }
  if (/(^|[-_.\s])(web|dist|site|bundle|pages|pwa)([-_.\s]|$)/.test(lower)) {
    return { platform: 'web', detectedExtension: '.zip' };
  }
  return { platform: 'other', detectedExtension: '.zip' };
}

function parseRateLimit(headers: Headers): RateLimitInfo {
  const rem = Number.parseInt(headers.get('x-ratelimit-remaining') || '', 10);
  const lim = Number.parseInt(headers.get('x-ratelimit-limit') || '', 10);
  const resetEpoch = Number.parseInt(headers.get('x-ratelimit-reset') || '', 10);
  return {
    remaining: Number.isFinite(rem) ? rem : null,
    limit: Number.isFinite(lim) ? lim : null,
    resetAt: Number.isFinite(resetEpoch) ? new Date(resetEpoch * 1000).toISOString() : null,
  };
}

const DIRECT_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
};

interface RawGitHubRepo {
  full_name: string;
  name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  default_branch?: string;
  pushed_at?: string | null;
  language?: string | null;
  stargazers_count?: number;
  owner?: { login?: string };
}

function mapRepo(raw: RawGitHubRepo): GitHubRepoSummary {
  return {
    full_name: raw.full_name,
    owner: raw.owner?.login || raw.full_name.split('/')[0] || '',
    name: raw.name,
    description: raw.description ?? null,
    private: Boolean(raw.private),
    html_url: raw.html_url,
    default_branch: raw.default_branch || 'main',
    pushed_at: raw.pushed_at ?? null,
    language: raw.language ?? null,
    stargazers_count: raw.stargazers_count ?? 0,
  };
}

export async function fetchPublicRepoDirect(
  owner: string,
  repo: string,
): Promise<{ ok: true; repo: GitHubRepoSummary } | { ok: false; error: string }> {
  const resp = await fetch(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers: DIRECT_HEADERS },
  );
  if (resp.status === 404) {
    return {
      ok: false,
      error:
        'Nie znaleziono publicznego repozytorium (dla prywatnych wymagany jest działający backend z GITHUB_TOKEN).',
    };
  }
  if (resp.status === 403) {
    return {
      ok: false,
      error: 'Wyczerpano publiczny limit zapytań GitHub API (60/h). Opublikuj backend z GITHUB_TOKEN.',
    };
  }
  if (!resp.ok) {
    return { ok: false, error: `Błąd GitHub API (${resp.status}).` };
  }
  const raw = (await resp.json()) as RawGitHubRepo;
  return { ok: true, repo: mapRepo(raw) };
}

export async function fetchPublicUserReposDirect(
  username: string,
): Promise<{ ok: true; repos: GitHubRepoSummary[] } | { ok: false; error: string }> {
  const resp = await fetch(
    `${GITHUB_API_BASE}/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&direction=desc`,
    { headers: DIRECT_HEADERS },
  );
  if (resp.status === 404) {
    return { ok: false, error: `Nie znaleziono użytkownika lub organizacji "${username}".` };
  }
  if (resp.status === 403) {
    return {
      ok: false,
      error: 'Przekroczono publiczny limit zapytań GitHub API (60/h). Opublikuj backend z GITHUB_TOKEN.',
    };
  }
  if (!resp.ok) {
    return { ok: false, error: `Błąd GitHub API (${resp.status}).` };
  }
  const list = (await resp.json()) as RawGitHubRepo[];
  return { ok: true, repos: list.map(mapRepo) };
}

interface RawArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  created_at: string;
  updated_at: string;
  expires_at: string;
  workflow_run?: {
    id?: number;
    head_branch?: string;
    head_sha?: string;
  };
}

export async function fetchBatchArtifactsDirect(
  repoFullNames: string[],
): Promise<BatchArtifactsResponse> {
  const results: RepoArtifactsResult[] = [];
  let latestRateLimit: RateLimitInfo = { remaining: null, limit: null, resetAt: null };

  const chunkSize = 4;
  for (let i = 0; i < repoFullNames.length; i += chunkSize) {
    const chunk = repoFullNames.slice(i, i + chunkSize);
    const settled = await Promise.all(
      chunk.map(async (fullName): Promise<{ result: RepoArtifactsResult; rateLimit: RateLimitInfo }> => {
        const [owner, repo] = fullName.split('/');
        if (!owner || !repo) {
          return {
            result: {
              repoFullName: fullName,
              artifacts: [],
              totalCount: 0,
              error: 'Nieprawidłowa nazwa repozytorium.',
            },
            rateLimit: latestRateLimit,
          };
        }

        try {
          const resp = await fetch(
            `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts?per_page=30`,
            { headers: DIRECT_HEADERS },
          );
          const rl = parseRateLimit(resp.headers);

          if (!resp.ok) {
            const errorMsg =
              resp.status === 404
                ? 'Repozytorium prywatne lub nie istnieje (wymaga backendu z GITHUB_TOKEN).'
                : resp.status === 403 && rl.remaining === 0
                  ? 'Wyczerpano publiczny limit GitHub API (60/h).'
                  : `Błąd GitHub API (${resp.status}).`;
            return {
              result: {
                repoFullName: fullName,
                artifacts: [],
                totalCount: 0,
                error: errorMsg,
                statusCode: resp.status,
              },
              rateLimit: rl,
            };
          }

          const payload = (await resp.json()) as {
            total_count?: number;
            artifacts?: RawArtifact[];
          };

          const artifacts: ArtifactItem[] = (payload.artifacts || []).map((art) => {
            const { platform, detectedExtension } = detectPlatform(art.name);
            const runId = art.workflow_run?.id ?? null;
            return {
              id: art.id,
              name: art.name,
              repoFullName: fullName,
              owner,
              repo,
              sizeInBytes: art.size_in_bytes,
              expired: Boolean(art.expired),
              createdAt: art.created_at,
              updatedAt: art.updated_at,
              expiresAt: art.expires_at,
              workflowRunId: runId,
              headBranch: art.workflow_run?.head_branch ?? null,
              headSha: art.workflow_run?.head_sha ?? null,
              githubRunUrl: runId
                ? `https://github.com/${owner}/${repo}/actions/runs/${runId}`
                : `https://github.com/${owner}/${repo}/actions`,
              directDownloadPath: `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/artifacts/${art.id}/download`,
              platform,
              detectedExtension,
            };
          });

          return {
            result: {
              repoFullName: fullName,
              artifacts,
              totalCount: payload.total_count ?? artifacts.length,
            },
            rateLimit: rl,
          };
        } catch {
          return {
            result: {
              repoFullName: fullName,
              artifacts: [],
              totalCount: 0,
              error: 'Nie udało się połączyć z api.github.com.',
            },
            rateLimit: latestRateLimit,
          };
        }
      }),
    );

    for (const item of settled) {
      results.push(item.result);
      if (item.rateLimit.remaining !== null) {
        latestRateLimit = item.rateLimit;
      }
    }
  }

  return {
    results,
    rateLimit: latestRateLimit,
    authenticated: false,
  };
}
