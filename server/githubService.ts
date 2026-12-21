import type {
  ArtifactItem,
  ArtifactPlatform,
  GitHubRepoSummary,
  GitHubUser,
  RateLimitInfo,
  RepoArtifactsResult,
} from '../src/types/github.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const VALID_SEGMENT_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const VALID_ARTIFACT_ID_RE = /^\d{1,15}$/;

export function isValidGitHubSegment(value: string): boolean {
  if (!value || value === '.' || value === '..') return false;
  return VALID_SEGMENT_RE.test(value);
}

export function isValidArtifactId(value: string): boolean {
  return VALID_ARTIFACT_ID_RE.test(value);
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
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  const base = cleaned.slice(0, 120) || 'artifact';
  return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
}

export function inferArtifactPlatform(name: string): {
  platform: ArtifactPlatform;
  detectedExtension: string | null;
} {
  const lower = name.toLowerCase();

  if (/\b(apk|aab|android)\b|\.apk$|\.aab$/i.test(lower)) {
    const ext = lower.includes('aab') ? 'AAB' : 'APK';
    return { platform: 'android', detectedExtension: ext };
  }
  if (/\b(ios|ipa|iphone|ipad|xcode|xcarchive)\b|\.ipa$/i.test(lower)) {
    return { platform: 'ios', detectedExtension: 'IPA' };
  }
  if (/\b(win|win32|win64|windows|msvc|mingw|exe|msi|nsis|setup)\b|\.exe$|\.msi$/i.test(lower)) {
    const ext = lower.includes('msi') ? 'MSI' : lower.includes('exe') ? 'EXE' : 'WIN';
    return { platform: 'windows', detectedExtension: ext };
  }
  if (/\b(mac|macos|darwin|osx|apple|dmg|pkg|universal-apple)\b|\.dmg$|\.pkg$/i.test(lower)) {
    const ext = lower.includes('dmg') ? 'DMG' : lower.includes('pkg') ? 'PKG' : 'macOS';
    return { platform: 'macos', detectedExtension: ext };
  }
  if (/\b(linux|ubuntu|debian|appimage|deb|rpm|flatpak|snap|musl|gnu)\b|\.deb$|\.rpm$|\.appimage$/i.test(lower)) {
    const ext = lower.includes('appimage')
      ? 'AppImage'
      : lower.includes('deb')
        ? 'DEB'
        : lower.includes('rpm')
          ? 'RPM'
          : 'Linux';
    return { platform: 'linux', detectedExtension: ext };
  }
  if (/\b(web|dist|build|static|site|bundle|frontend|spa|pwa|storybook|docs|gh-pages)\b/i.test(lower)) {
    return { platform: 'web', detectedExtension: 'WEB' };
  }

  return { platform: 'other', detectedExtension: 'ZIP' };
}

function buildGitHubHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ArtefaktHub-Actions-Collector',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export function extractRateLimit(headers: Headers): RateLimitInfo {
  const remainingRaw = headers.get('x-ratelimit-remaining');
  const limitRaw = headers.get('x-ratelimit-limit');
  const resetRaw = headers.get('x-ratelimit-reset');

  const remaining = remainingRaw !== null ? Number.parseInt(remainingRaw, 10) : null;
  const limit = limitRaw !== null ? Number.parseInt(limitRaw, 10) : null;
  const resetEpoch = resetRaw !== null ? Number.parseInt(resetRaw, 10) : null;

  return {
    remaining: Number.isFinite(remaining) ? remaining : null,
    limit: Number.isFinite(limit) ? limit : null,
    resetAt:
      resetEpoch && Number.isFinite(resetEpoch)
        ? new Date(resetEpoch * 1000).toISOString()
        : null,
  };
}

export async function fetchGitHubUser(token: string): Promise<GitHubUser | null> {
  const resp = await fetch(`${GITHUB_API_BASE}/user`, {
    headers: buildGitHubHeaders(token),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as Partial<GitHubUser>;
  if (!data.login) return null;
  return {
    login: data.login,
    name: data.name ?? null,
    avatar_url: data.avatar_url ?? '',
    html_url: data.html_url ?? `https://github.com/${encodeURIComponent(data.login)}`,
  };
}

interface RawGitHubRepo {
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

function mapRepo(raw: RawGitHubRepo): GitHubRepoSummary {
  const owner = raw.owner?.login || raw.full_name.split('/')[0] || '';
  return {
    full_name: raw.full_name,
    owner,
    name: raw.name,
    description: raw.description ?? null,
    private: Boolean(raw.private),
    html_url:
      raw.html_url ||
      `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(raw.name)}`,
    default_branch: raw.default_branch || 'main',
    pushed_at: raw.pushed_at ?? null,
    language: raw.language ?? null,
    stargazers_count: typeof raw.stargazers_count === 'number' ? raw.stargazers_count : 0,
  };
}

export async function fetchAuthenticatedUserRepos(token: string): Promise<{
  repos: GitHubRepoSummary[];
  rateLimit: RateLimitInfo;
}> {
  const url = `${GITHUB_API_BASE}/user/repos?sort=pushed&direction=desc&per_page=100&affiliation=owner,collaborator,organization_member`;
  const resp = await fetch(url, { headers: buildGitHubHeaders(token) });
  const rateLimit = extractRateLimit(resp.headers);
  if (!resp.ok) {
    throw new Error(`GitHub API error (${resp.status})`);
  }
  const rawRepos = (await resp.json()) as RawGitHubRepo[];
  return {
    repos: rawRepos.map(mapRepo),
    rateLimit,
  };
}

export async function fetchPublicUserRepos(
  username: string,
  token: string | null,
): Promise<{
  repos: GitHubRepoSummary[];
  rateLimit: RateLimitInfo;
  statusCode: number;
}> {
  const safeUser = encodeURIComponent(username);
  const url = `${GITHUB_API_BASE}/users/${safeUser}/repos?sort=pushed&direction=desc&per_page=50&type=owner`;
  const resp = await fetch(url, { headers: buildGitHubHeaders(token) });
  const rateLimit = extractRateLimit(resp.headers);
  if (!resp.ok) {
    return { repos: [], rateLimit, statusCode: resp.status };
  }
  const rawRepos = (await resp.json()) as RawGitHubRepo[];
  return {
    repos: rawRepos.map(mapRepo),
    rateLimit,
    statusCode: resp.status,
  };
}

export async function fetchRepoInfo(
  owner: string,
  repo: string,
  token: string | null,
): Promise<{
  repo: GitHubRepoSummary | null;
  rateLimit: RateLimitInfo;
  statusCode: number;
}> {
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const resp = await fetch(url, { headers: buildGitHubHeaders(token) });
  const rateLimit = extractRateLimit(resp.headers);
  if (!resp.ok) {
    return { repo: null, rateLimit, statusCode: resp.status };
  }
  const raw = (await resp.json()) as RawGitHubRepo;
  return { repo: mapRepo(raw), rateLimit, statusCode: resp.status };
}

interface RawGitHubArtifact {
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

interface RawArtifactsListResponse {
  total_count?: number;
  artifacts?: RawGitHubArtifact[];
}

export async function fetchRepoArtifacts(
  owner: string,
  repo: string,
  token: string | null,
): Promise<{
  result: RepoArtifactsResult;
  rateLimit: RateLimitInfo;
}> {
  const fullName = `${owner}/${repo}`;
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts?per_page=50`;
  const resp = await fetch(url, { headers: buildGitHubHeaders(token) });
  const rateLimit = extractRateLimit(resp.headers);

  if (!resp.ok) {
    let errorMsg = `Błąd GitHub API (${resp.status})`;
    if (resp.status === 404) {
      errorMsg = 'Nie znaleziono repozytorium lub brak dostępu (repozytorium prywatne wymaga połączenia z GitHub).';
    } else if (resp.status === 403 && rateLimit.remaining === 0) {
      errorMsg = 'Przekroczono limit zapytań GitHub API. Połącz konto GitHub, aby zwiększyć limit do 5000/h.';
    } else if (resp.status === 401) {
      errorMsg = 'Sesja GitHub wygasła. Połącz konto ponownie.';
    }
    return {
      result: {
        repoFullName: fullName,
        artifacts: [],
        totalCount: 0,
        error: errorMsg,
        statusCode: resp.status,
      },
      rateLimit,
    };
  }

  const data = (await resp.json()) as RawArtifactsListResponse;
  const rawItems = Array.isArray(data.artifacts) ? data.artifacts : [];

  const artifacts: ArtifactItem[] = rawItems.map((item) => {
    const runId = typeof item.workflow_run?.id === 'number' ? item.workflow_run.id : null;
    const { platform, detectedExtension } = inferArtifactPlatform(item.name);
    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(repo);

    const githubRunUrl = runId
      ? `https://github.com/${encodedOwner}/${encodedRepo}/actions/runs/${runId}#artifacts`
      : `https://github.com/${encodedOwner}/${encodedRepo}/actions`;

    return {
      id: item.id,
      name: item.name,
      repoFullName: fullName,
      owner,
      repo,
      sizeInBytes: item.size_in_bytes,
      expired: Boolean(item.expired),
      createdAt: item.created_at,
      updatedAt: item.updated_at,
      expiresAt: item.expires_at,
      workflowRunId: runId,
      headBranch: item.workflow_run?.head_branch ?? null,
      headSha: item.workflow_run?.head_sha ?? null,
      githubRunUrl,
      directDownloadPath: `/api/github/repos/${encodedOwner}/${encodedRepo}/artifacts/${item.id}/download`,
      platform,
      detectedExtension,
    };
  });

  return {
    result: {
      repoFullName: fullName,
      artifacts,
      totalCount: typeof data.total_count === 'number' ? data.total_count : artifacts.length,
    },
    rateLimit,
  };
}

export async function resolveArtifactDownload(
  owner: string,
  repo: string,
  artifactId: string,
  token: string,
): Promise<
  | { ok: true; response: Response; filename: string }
  | { ok: false; status: number; error: string }
> {
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);

  // First fetch artifact metadata so we can give the downloaded zip its real name
  const metaResp = await fetch(
    `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/actions/artifacts/${encodeURIComponent(artifactId)}`,
    { headers: buildGitHubHeaders(token) },
  );

  let filename = `artifact-${artifactId}.zip`;
  if (metaResp.ok) {
    const meta = (await metaResp.json()) as { name?: string; expired?: boolean };
    if (meta.expired) {
      return { ok: false, status: 410, error: 'Ten artefakt wygasł i nie można go już pobrać.' };
    }
    if (meta.name) {
      filename = sanitizeFilename(meta.name);
    }
  }

  // Request the zip endpoint with manual redirect so we do NOT leak GitHub Authorization header to Azure Blob
  const zipResp = await fetch(
    `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/actions/artifacts/${encodeURIComponent(artifactId)}/zip`,
    {
      headers: buildGitHubHeaders(token),
      redirect: 'manual',
    },
  );

  if (zipResp.status === 302 || zipResp.status === 301 || zipResp.status === 307) {
    const location = zipResp.headers.get('location');
    if (!location || !isAllowedArtifactDownloadUrl(location)) {
      return { ok: false, status: 500, error: 'Nieprawidłowy adres przekierowania z GitHub.' };
    }
    const blobResp = await fetch(location, { redirect: 'follow' });
    if (!blobResp.ok || !blobResp.body) {
      return { ok: false, status: blobResp.status === 404 ? 404 : 500, error: 'Nie udało się pobrać pliku artefaktu.' };
    }
    return { ok: true, response: blobResp, filename };
  }

  if (zipResp.ok && zipResp.body) {
    return { ok: true, response: zipResp, filename };
  }

  if (zipResp.status === 410) {
    return { ok: false, status: 410, error: 'Ten artefakt wygasł i został usunięty z GitHub.' };
  }
  if (zipResp.status === 401 || zipResp.status === 403) {
    return {
      ok: false,
      status: zipResp.status,
      error: 'Brak uprawnień do pobrania artefaktu. Połącz konto GitHub z dostępem do repozytoriów.',
    };
  }
  return {
    ok: false,
    status: zipResp.status === 404 ? 404 : 500,
    error: `Nie udało się pobrać artefaktu (kod ${zipResp.status}).`,
  };
}
