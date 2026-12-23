import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  ArtifactContentsResponse,
  ArtifactItem,
  ArtifactPlatform,
  BatchArtifactsResponse,
  GitHubRepoSummary,
  RateLimitInfo,
  RepoArtifactsResult,
} from '../types/github';
import { getDeviceAccessToken } from './githubDeviceAuth';
import {
  buildLocalZipCacheKey,
  extractSingleEntryFromZip,
  getCachedLocalZip,
  inspectLocalZipBytes,
  isValidZipSignature,
  pickAutoUnzipEntry,
  putCachedLocalZip,
} from './localZipService';

const GITHUB_API_BASE = 'https://api.github.com';

interface UnifiedHttpResult {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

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

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | null {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return null;
}

function parseRateLimitFromRecord(headers: Record<string, string>): RateLimitInfo {
  const rem = Number.parseInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-remaining') || '', 10);
  const lim = Number.parseInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-limit') || '', 10);
  const resetEpoch = Number.parseInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-reset') || '', 10);
  return {
    remaining: Number.isFinite(rem) ? rem : null,
    limit: Number.isFinite(lim) ? lim : null,
    resetAt: Number.isFinite(resetEpoch) ? new Date(resetEpoch * 1000).toISOString() : null,
  };
}

function buildDirectHeaders(): Record<string, string> {
  const token = getDeviceAccessToken();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubGetJson(url: string): Promise<UnifiedHttpResult> {
  const headers = buildDirectHeaders();

  if (Capacitor.isNativePlatform()) {
    const resp = await CapacitorHttp.get({
      url,
      headers,
      connectTimeout: 12_000,
      readTimeout: 20_000,
    });
    let parsedData: unknown = resp.data;
    if (typeof resp.data === 'string' && resp.data.trim().startsWith('{') || (typeof resp.data === 'string' && resp.data.trim().startsWith('['))) {
      try {
        parsedData = JSON.parse(resp.data);
      } catch {
        // Keep raw string
      }
    }
    return {
      status: resp.status,
      headers: resp.headers || {},
      data: parsedData,
    };
  }

  const resp = await fetch(url, { headers });
  const headerRecord: Record<string, string> = {};
  resp.headers.forEach((value, key) => {
    headerRecord[key] = value;
  });
  let parsedData: unknown = null;
  try {
    parsedData = await resp.json();
  } catch {
    parsedData = null;
  }
  return {
    status: resp.status,
    headers: headerRecord,
    data: parsedData,
  };
}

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
  const authed = Boolean(getDeviceAccessToken());
  const resp = await githubGetJson(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
  if (resp.status === 404) {
    return {
      ok: false,
      error: authed
        ? 'Nie znaleziono repozytorium lub Twoje konto GitHub nie ma do niego dostępu.'
        : 'Nie znaleziono publicznego repozytorium (zaloguj się kodem GitHub w Ustawieniach, aby dodać prywatne repo).',
    };
  }
  if (resp.status === 401) {
    return {
      ok: false,
      error: 'Sesja GitHub wygasła — zaloguj się ponownie w Ustawieniach.',
    };
  }
  if (resp.status === 403) {
    return {
      ok: false,
      error: authed
        ? 'Brak uprawnień lub przekroczono limit zapytań GitHub API.'
        : 'Wyczerpano publiczny limit zapytań GitHub API (60/h). Zaloguj się kodem GitHub w Ustawieniach (5000/h).',
    };
  }
  if (resp.status < 200 || resp.status >= 300 || !resp.data) {
    return { ok: false, error: `Błąd GitHub API (${resp.status}).` };
  }
  return { ok: true, repo: mapRepo(resp.data as RawGitHubRepo) };
}

export async function fetchMyReposDirect(): Promise<
  { ok: true; repos: GitHubRepoSummary[] } | { ok: false; error: string }
> {
  if (!getDeviceAccessToken()) {
    return {
      ok: false,
      error: 'Zaloguj się kodem GitHub w Ustawieniach, aby wczytać własne repozytoria.',
    };
  }
  const resp = await githubGetJson(
    `${GITHUB_API_BASE}/user/repos?per_page=100&sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member`,
  );
  if (resp.status === 401) {
    return {
      ok: false,
      error: 'Sesja GitHub wygasła — rozłącz i zaloguj się ponownie w Ustawieniach.',
    };
  }
  if (resp.status < 200 || resp.status >= 300 || !Array.isArray(resp.data)) {
    return { ok: false, error: `Nie udało się pobrać repozytoriów (${resp.status}).` };
  }
  return { ok: true, repos: (resp.data as RawGitHubRepo[]).map(mapRepo) };
}

export async function fetchPublicUserReposDirect(
  username: string,
): Promise<{ ok: true; repos: GitHubRepoSummary[] } | { ok: false; error: string }> {
  const authed = Boolean(getDeviceAccessToken());
  const resp = await githubGetJson(
    `${GITHUB_API_BASE}/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&direction=desc`,
  );
  if (resp.status === 404) {
    return { ok: false, error: `Nie znaleziono użytkownika lub organizacji "${username}".` };
  }
  if (resp.status === 403) {
    return {
      ok: false,
      error: authed
        ? 'Przekroczono limit zapytań GitHub API.'
        : 'Przekroczono publiczny limit zapytań GitHub API (60/h). Zaloguj się kodem GitHub w Ustawieniach.',
    };
  }
  if (resp.status < 200 || resp.status >= 300 || !Array.isArray(resp.data)) {
    return { ok: false, error: `Błąd GitHub API (${resp.status}).` };
  }
  return { ok: true, repos: (resp.data as RawGitHubRepo[]).map(mapRepo) };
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
  const authed = Boolean(getDeviceAccessToken());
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
          const resp = await githubGetJson(
            `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts?per_page=30`,
          );
          const rl = parseRateLimitFromRecord(resp.headers);

          if (resp.status < 200 || resp.status >= 300) {
            const errorMsg =
              resp.status === 404
                ? authed
                  ? 'Repozytorium nie istnieje lub brak uprawnień dostępu.'
                  : 'Repozytorium prywatne lub nie istnieje (zaloguj się kodem GitHub w Ustawieniach).'
                : resp.status === 401
                  ? 'Sesja GitHub wygasła — zaloguj się ponownie.'
                  : resp.status === 403 && rl.remaining === 0
                    ? authed
                      ? 'Wyczerpano limit zapytań GitHub API.'
                      : 'Wyczerpano publiczny limit GitHub API (60/h). Zaloguj się kodem GitHub.'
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

          const payload = (resp.data || {}) as {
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
    authenticated: authed,
  };
}

function isAllowedArtifactRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.blob.core.windows.net')
    );
  } catch {
    return false;
  }
}

function base64ToUint8Array(base64Input: string): Uint8Array {
  const cleaned = base64Input.includes(',') ? base64Input.split(',')[1] || '' : base64Input;
  const binary = atob(cleaned.replace(/\s+/g, ''));
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sanitizeZipFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!cleaned) return 'artifact.zip';
  return cleaned.toLowerCase().endsWith('.zip') ? cleaned : `${cleaned}.zip`;
}

export async function downloadArtifactZipBytesDirect(
  owner: string,
  repo: string,
  artifactId: number,
  artifactName: string,
): Promise<
  | { ok: true; bytes: Uint8Array; zipFilename: string }
  | { ok: false; error: string }
> {
  const cacheKey = buildLocalZipCacheKey(owner, repo, artifactId);
  const cached = getCachedLocalZip(cacheKey);
  if (cached) {
    return { ok: true, bytes: cached.bytes, zipFilename: cached.zipFilename };
  }

  const token = getDeviceAccessToken();
  if (!token) {
    return {
      ok: false,
      error: 'Zaloguj się kodem GitHub w Ustawieniach, aby pobierać i rozpakowywać artefakty bez backendu.',
    };
  }

  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      error: 'Bezpośrednie pobieranie bez backendu działa w aplikacji Android APK.',
    };
  }

  const zipFilename = sanitizeZipFilename(artifactName);
  const endpoint = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts/${encodeURIComponent(String(artifactId))}/zip`;

  try {
    // Step 1: Request GitHub signed redirect URL without following redirects
    // (forwarding Authorization header to Azure Blob Storage causes HTTP 400).
    const firstResp = await CapacitorHttp.get({
      url: endpoint,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      disableRedirects: true,
      connectTimeout: 15_000,
      readTimeout: 30_000,
    });

    if (firstResp.status === 401) {
      return {
        ok: false,
        error: 'Sesja GitHub wygasła — zaloguj się ponownie kodem GitHub w Ustawieniach.',
      };
    }
    if (firstResp.status === 403) {
      return {
        ok: false,
        error: 'Brak uprawnień do pobrania tego artefaktu (wymagany dostęp repo / actions).',
      };
    }
    if (firstResp.status === 404 || firstResp.status === 410) {
      return {
        ok: false,
        error: 'Artefakt wygasł lub został usunięty z GitHub Actions.',
      };
    }

    let binaryBase64: string | null = null;

    if (
      firstResp.status === 301 ||
      firstResp.status === 302 ||
      firstResp.status === 303 ||
      firstResp.status === 307 ||
      firstResp.status === 308
    ) {
      const location = getHeaderCaseInsensitive(firstResp.headers || {}, 'location');
      if (!location || !isAllowedArtifactRedirectUrl(location)) {
        return {
          ok: false,
          error: 'GitHub zwrócił nieprawidłowy adres przekierowania pobierania.',
        };
      }

      // Step 2: Fetch signed blob directly WITHOUT Authorization header and WITHOUT re-encoding SAS params.
      const blobResp = await CapacitorHttp.get({
        url: location,
        responseType: 'blob',
        shouldEncodeUrlParams: false,
        connectTimeout: 20_000,
        readTimeout: 120_000,
      });

      if (blobResp.status < 200 || blobResp.status >= 300) {
        return {
          ok: false,
          error: `Błąd pobierania pliku z serwerów GitHub (HTTP ${blobResp.status}).`,
        };
      }

      if (typeof blobResp.data === 'string' && blobResp.data.length > 0) {
        binaryBase64 = blobResp.data;
      }
    } else if (firstResp.status >= 200 && firstResp.status < 300) {
      if (typeof firstResp.data === 'string' && firstResp.data.length > 0) {
        binaryBase64 = firstResp.data;
      }
    } else {
      return {
        ok: false,
        error: `GitHub zwrócił nieoczekiwany kod HTTP ${firstResp.status}.`,
      };
    }

    if (!binaryBase64) {
      return {
        ok: false,
        error: 'Otrzymano pustą odpowiedź podczas pobierania archiwum z GitHub.',
      };
    }

    const bytes = base64ToUint8Array(binaryBase64);
    if (!isValidZipSignature(bytes)) {
      return {
        ok: false,
        error: 'Pobrane dane nie są poprawnym archiwum ZIP (możliwe wygaśnięcie artefaktu).',
      };
    }

    putCachedLocalZip(cacheKey, bytes, zipFilename);
    return { ok: true, bytes, zipFilename };
  } catch {
    return {
      ok: false,
      error: 'Błąd sieci podczas pobierania archiwum ZIP bezpośrednio z GitHub.',
    };
  }
}

export async function inspectArtifactContentsDirect(
  artifact: ArtifactItem,
): Promise<{ ok: true; data: ArtifactContentsResponse } | { ok: false; error: string }> {
  const downloaded = await downloadArtifactZipBytesDirect(
    artifact.owner,
    artifact.repo,
    artifact.id,
    artifact.name,
  );
  if (!downloaded.ok) {
    return downloaded;
  }

  try {
    const contents = inspectLocalZipBytes(downloaded.bytes, {
      artifactId: artifact.id,
      repoFullName: artifact.repoFullName,
      zipFilename: downloaded.zipFilename,
    });
    return { ok: true, data: contents };
  } catch {
    return {
      ok: false,
      error: 'Nie udało się odczytać zawartości archiwum ZIP na urządzeniu.',
    };
  }
}

export async function extractArtifactFileDirect(
  artifact: ArtifactItem,
  options: { autoUnzip: boolean; entryPath?: string },
): Promise<
  | {
      ok: true;
      bytes: Uint8Array;
      filename: string;
      contentType: string;
      extractedFromZip: boolean;
    }
  | { ok: false; error: string }
> {
  const downloaded = await downloadArtifactZipBytesDirect(
    artifact.owner,
    artifact.repo,
    artifact.id,
    artifact.name,
  );
  if (!downloaded.ok) {
    return downloaded;
  }

  // Raw ZIP explicitly requested
  if (!options.entryPath && !options.autoUnzip) {
    return {
      ok: true,
      bytes: downloaded.bytes,
      filename: downloaded.zipFilename,
      contentType: 'application/zip',
      extractedFromZip: false,
    };
  }

  let targetPath = options.entryPath ?? null;

  if (!targetPath && options.autoUnzip) {
    try {
      const inspection = inspectLocalZipBytes(downloaded.bytes, {
        artifactId: artifact.id,
        repoFullName: artifact.repoFullName,
        zipFilename: downloaded.zipFilename,
      });
      const autoPick = pickAutoUnzipEntry(inspection.entries);
      if (autoPick) {
        targetPath = autoPick.path;
      }
    } catch {
      // Fall back to returning raw ZIP if inspection fails
    }
  }

  if (!targetPath) {
    return {
      ok: true,
      bytes: downloaded.bytes,
      filename: downloaded.zipFilename,
      contentType: 'application/zip',
      extractedFromZip: false,
    };
  }

  const extracted = await extractSingleEntryFromZip(downloaded.bytes, targetPath);
  if (!extracted.ok) {
    return extracted;
  }

  return {
    ok: true,
    bytes: extracted.bytes,
    filename: extracted.filename,
    contentType: extracted.contentType,
    extractedFromZip: true,
  };
}
