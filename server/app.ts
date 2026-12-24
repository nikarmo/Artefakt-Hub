import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  CAPACITOR_ORIGINS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  STATE_COOKIE_NAME,
  createOAuthState,
  getRedirectUri,
  isAllowedRequestOrigin,
  readSessionToken,
  renderOAuthCallbackHtml,
  revokeAccessToken,
  sealSessionToken,
  verifyOAuthState,
} from './oauthHelpers.ts';
import {
  fetchAuthenticatedUserRepos,
  fetchGitHubUser,
  fetchPublicUserRepos,
  fetchRepoArtifacts,
  fetchRepoInfo,
  isPublicRepo,
  isValidArtifactId,
  isValidGitHubSegment,
  resolveArtifactDownload,
  resolveReleaseAssetDownload,
} from './githubService.ts';
import {
  MAX_ZIP_BUFFER_BYTES,
  buildZipCacheKey,
  getCachedZip,
  getContentTypeForFile,
  inspectZipBuffer,
  putCachedZip,
  readResponseToBoundedBuffer,
  streamZipEntryToResponse,
} from './zipService.ts';
import { MAX_REPOS_PER_BATCH, parseRepoTrack, describeGitHubError } from '../src/shared/github.ts';
import { pickAutoUnzipEntry } from '../src/shared/zipRules.ts';
import type {
  ArtifactContentsResponse,
  AuthStatusResponse,
  BatchArtifactsResponse,
  RateLimitInfo,
  RepoArtifactsResult,
  RepoTrack,
} from '../src/types/github.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_OAUTH_SCOPE = 'repo read:user';

export const app = express();
// Required behind AI Studio's Nginx TLS proxy so Secure cookies are emitted cleanly
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

// Allow packaged Capacitor Android/iOS WebView origins
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    CAPACITOR_ORIGINS.has(origin) &&
    (req.method === 'GET' || req.method === 'POST' || req.method === 'OPTIONS')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function getSessionToken(req: express.Request): string | null {
  return readSessionToken(req.cookies?.[SESSION_COOKIE_NAME] as string | undefined);
}

function getServerToken(): string | null {
  return process.env['GITHUB_TOKEN']?.trim() || null;
}

/** The visitor's own token, or the server token when the repository is public. */
async function resolveRepoToken(
  req: express.Request,
  owner: string,
  repo: string,
): Promise<string | null> {
  const sessionToken = getSessionToken(req);
  if (sessionToken) return sessionToken;
  const serverToken = getServerToken();
  return serverToken && (await isPublicRepo(owner, repo, serverToken)) ? serverToken : null;
}

async function sendDownload(
  res: express.Response,
  response: Response,
  filename: string,
  contentType: string,
): Promise<void> {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  const length = response.headers.get('content-length');
  if (length) res.setHeader('Content-Length', length);
  try {
    // pipeline() handles errors on both ends; a bare pipe() would crash the process.
    await pipeline(Readable.fromWeb(response.body as unknown as WebReadableStream), res);
  } catch (err) {
    console.error('Download stream interrupted:', err instanceof Error ? err.message : err);
    res.destroy();
  }
}

// 1. OAuth Authorization URL endpoint
app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
  if (!clientId) {
    res.status(500).json({
      error: 'Zmienna GITHUB_CLIENT_ID nie jest skonfigurowana w Settings > Secrets.',
    });
    return;
  }

  const { state, cookie } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, cookie, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: GITHUB_OAUTH_SCOPE,
    state,
  });
  res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. OAuth Callback handler (both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateCookie = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !verifyOAuthState(state, stateCookie)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Nieprawidłowy stan sesji OAuth'));
    return;
  }

  try {
    const clientId = process.env['GITHUB_CLIENT_ID']?.trim() || '';
    const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim() || '';

    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(
        tokenData.error_description || tokenData.error || 'Wymiana tokenu nie powiodła się',
      );
    }

    res.cookie(SESSION_COOKIE_NAME, sealSessionToken(tokenData.access_token), {
      ...BASE_COOKIE_OPTIONS,
      maxAge: SESSION_TTL_MS,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('OAuth callback error:', err);
    // Avoid 502/503/504 because AI Studio Nginx proxy intercepts those status codes
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Nie udało się ukończyć logowania GitHub'));
  }
});

// 3. Auth status endpoint
app.get('/api/auth/status', async (req, res) => {
  const oauthToken = getSessionToken(req);
  const serverTokenConfigured = Boolean(getServerToken());
  const oauthConfigured = Boolean(
    process.env['GITHUB_CLIENT_ID']?.trim() && process.env['GITHUB_CLIENT_SECRET']?.trim(),
  );
  // Only the visitor's own profile: the server token's owner is nobody else's business.
  const user = oauthToken ? await fetchGitHubUser(oauthToken).catch(() => null) : null;

  const payload: AuthStatusResponse = {
    connected: Boolean(oauthToken),
    oauthConfigured,
    serverTokenConfigured,
    canDirectDownload: Boolean(oauthToken || serverTokenConfigured),
    user,
    callbackUrl: getRedirectUri('/auth/callback'),
  };
  res.json(payload);
});

// 4. Logout endpoint with strict Origin CSRF validation
app.post('/api/auth/logout', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = getSessionToken(req);
  if (token) await revokeAccessToken(token);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. List authenticated user's GitHub repositories
app.get('/api/github/my-repos', async (req, res) => {
  const token = getSessionToken(req);
  if (!token) {
    res.status(401).json({ error: 'Połącz konto GitHub, aby pobrać listę swoich repozytoriów.' });
    return;
  }
  try {
    const { repos, rateLimit, status } = await fetchAuthenticatedUserRepos(token);
    if (status !== 200) {
      res
        .status(status === 401 ? 401 : 500)
        .json({ error: describeGitHubError(status, rateLimit, true), rateLimit });
      return;
    }
    res.json({ repos, rateLimit });
  } catch (err) {
    console.error('Failed to fetch authenticated user repos:', err);
    res.status(500).json({ error: 'Nie udało się pobrać listy repozytoriów z GitHub.' });
  }
});

// 6. List public repositories for any GitHub username or organization
app.get('/api/github/users/:username/repos', async (req, res) => {
  const username = req.params['username']?.trim() || '';
  if (!isValidGitHubSegment(username)) {
    res.status(400).json({ error: 'Nieprawidłowa nazwa użytkownika lub organizacji GitHub.' });
    return;
  }
  const sessionToken = getSessionToken(req);
  try {
    const {
      repos,
      rateLimit,
      status: statusCode,
    } = await fetchPublicUserRepos(username, sessionToken ?? getServerToken());
    if (statusCode === 404) {
      res
        .status(404)
        .json({ error: `Nie znaleziono użytkownika lub organizacji "${username}".`, rateLimit });
      return;
    }
    if (statusCode === 403 && rateLimit.remaining === 0) {
      res.status(429).json({
        error: 'Przekroczono limit zapytań GitHub API. Połącz konto GitHub, aby go zwiększyć.',
        rateLimit,
      });
      return;
    }
    if (statusCode >= 400) {
      res.status(500).json({ error: `Błąd GitHub API (${statusCode}).`, rateLimit });
      return;
    }
    res.json({
      repos: sessionToken ? repos : repos.filter((item) => !item.private),
      rateLimit,
    });
  } catch (err) {
    console.error('Error fetching public user repos:', err);
    res.status(500).json({ error: 'Nie udało się pobrać repozytoriów użytkownika.' });
  }
});

// 7. Validate & inspect a single repository
app.get('/api/github/repos/:owner/:repo', async (req, res) => {
  const owner = req.params['owner']?.trim() || '';
  const repo = req.params['repo']?.trim() || '';
  if (!isValidGitHubSegment(owner) || !isValidGitHubSegment(repo)) {
    res
      .status(400)
      .json({ error: 'Nieprawidłowy format repozytorium (oczekiwano właściciel/nazwa).' });
    return;
  }
  try {
    const token = await resolveRepoToken(req, owner, repo);
    const info = await fetchRepoInfo(owner, repo, token);
    if (!info.repo) {
      if (info.statusCode === 404) {
        res.status(404).json({
          error:
            'Nie znaleziono repozytorium lub jest prywatne (połącz konto GitHub, aby uzyskać dostęp).',
          rateLimit: info.rateLimit,
        });
        return;
      }
      if (info.statusCode === 403 && info.rateLimit.remaining === 0) {
        res.status(429).json({
          error: 'Wyczerpano limit zapytań GitHub API. Połącz konto GitHub, aby zwiększyć limit.',
          rateLimit: info.rateLimit,
        });
        return;
      }
      res
        .status(500)
        .json({ error: `Błąd GitHub API (${info.statusCode}).`, rateLimit: info.rateLimit });
      return;
    }
    res.json({ repo: info.repo, rateLimit: info.rateLimit });
  } catch (err) {
    console.error('Error fetching repo info:', err);
    res.status(500).json({ error: 'Nie udało się zweryfikować repozytorium.' });
  }
});

// 8. Batch fetch GitHub Actions artifacts across tracked repositories
app.get('/api/github/artifacts', async (req, res) => {
  const reposParam = typeof req.query['repos'] === 'string' ? req.query['repos'] : '';
  const rawList = reposParam
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  // "tracks" is parallel to "repos"; without it both artifacts and releases are fetched.
  const tracks = typeof req.query['tracks'] === 'string' ? req.query['tracks'].split(',') : [];
  const trackByRepo = new Map(rawList.map((name, i) => [name, parseRepoTrack(tracks[i])]));

  const uniqueRepos = Array.from(new Set(rawList)).slice(0, MAX_REPOS_PER_BATCH);
  const parsedPairs: Array<{ owner: string; repo: string; track: RepoTrack }> = [];

  for (const fullName of uniqueRepos) {
    const parts = fullName.split('/');
    if (parts.length !== 2) continue;
    const [owner, repo] = parts;
    if (isValidGitHubSegment(owner) && isValidGitHubSegment(repo)) {
      parsedPairs.push({ owner, repo, track: trackByRepo.get(fullName) ?? 'all' });
    }
  }

  const results: RepoArtifactsResult[] = [];
  let latestRateLimit: RateLimitInfo = { remaining: null, limit: null, resetAt: null };

  // Process in small concurrent chunks to be respectful of GitHub rate limits
  const chunkSize = 5;
  for (let i = 0; i < parsedPairs.length; i += chunkSize) {
    const chunk = parsedPairs.slice(i, i + chunkSize);
    const settled = await Promise.all(
      chunk.map(async ({ owner, repo, track }) => {
        try {
          const token = await resolveRepoToken(req, owner, repo);
          return await fetchRepoArtifacts(owner, repo, token, track);
        } catch {
          return {
            result: {
              repoFullName: `${owner}/${repo}`,
              artifacts: [],
              totalCount: 0,
              error: 'Błąd połączenia z GitHub API.',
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

  const response: BatchArtifactsResponse = {
    results,
    rateLimit: latestRateLimit,
    authenticated: Boolean(getSessionToken(req)),
  };
  res.json(response);
});

// 9. Inspect files inside a GitHub Actions artifact ZIP (requires GitHub OAuth or server token)
app.get('/api/github/repos/:owner/:repo/artifacts/:artifactId/contents', async (req, res) => {
  const owner = req.params['owner']?.trim() || '';
  const repo = req.params['repo']?.trim() || '';
  const artifactId = req.params['artifactId']?.trim() || '';

  if (
    !isValidGitHubSegment(owner) ||
    !isValidGitHubSegment(repo) ||
    !isValidArtifactId(artifactId)
  ) {
    res.status(400).json({ error: 'Nieprawidłowe parametry artefaktu.' });
    return;
  }

  const token = await resolveRepoToken(req, owner, repo);
  if (!token) {
    res.status(401).json({
      error:
        'Podgląd i rozpakowywanie plików wewnątrz artefaktu wymaga połączenia z kontem GitHub.',
    });
    return;
  }

  try {
    const cacheKey = buildZipCacheKey(token, owner, repo, artifactId);
    let cached = getCachedZip(cacheKey);

    if (!cached) {
      const download = await resolveArtifactDownload(owner, repo, artifactId, token);
      if (!download.ok) {
        res.status(download.status).json({ error: download.error });
        return;
      }

      const buffered = await readResponseToBoundedBuffer(download.response);
      if (!buffered.ok) {
        res.status(buffered.tooLarge ? 413 : 500).json({ error: buffered.error });
        return;
      }

      putCachedZip(cacheKey, buffered.buffer, download.filename);
      cached = {
        buffer: buffered.buffer,
        zipFilename: download.filename,
        expiresAt: Date.now() + 60_000,
      };
    }

    const { entries, truncated } = await inspectZipBuffer(cached.buffer);
    const autoPick = pickAutoUnzipEntry(entries);

    const payload: ArtifactContentsResponse = {
      artifactId: Number.parseInt(artifactId, 10),
      repoFullName: `${owner}/${repo}`,
      zipFilename: cached.zipFilename,
      totalFiles: entries.length,
      truncated,
      autoPickFile: autoPick?.path ?? null,
      entries,
    };
    res.json(payload);
  } catch (err) {
    console.error('Artifact contents inspection error:', err);
    res.status(500).json({ error: 'Nie udało się odczytać zawartości archiwum ZIP.' });
  }
});

// 10. Direct proxied artifact download with optional automatic unzip (?unzip=1) or single-file extraction (?file=...)
app.get('/api/github/repos/:owner/:repo/artifacts/:artifactId/download', async (req, res) => {
  const owner = req.params['owner']?.trim() || '';
  const repo = req.params['repo']?.trim() || '';
  const artifactId = req.params['artifactId']?.trim() || '';
  const wantAutoUnzip = req.query['unzip'] === '1' || req.query['unzip'] === 'true';
  const requestedFile =
    typeof req.query['file'] === 'string' && req.query['file'].trim().length > 0
      ? req.query['file'].trim()
      : null;

  if (
    !isValidGitHubSegment(owner) ||
    !isValidGitHubSegment(repo) ||
    !isValidArtifactId(artifactId)
  ) {
    res.status(400).json({ error: 'Nieprawidłowe parametry artefaktu.' });
    return;
  }

  const token = await resolveRepoToken(req, owner, repo);
  if (!token) {
    res.status(401).json({
      error: 'Bezpośrednie pobieranie artefaktów wymaga połączenia z kontem GitHub.',
    });
    return;
  }

  try {
    const cacheKey = buildZipCacheKey(token, owner, repo, artifactId);
    const cached = getCachedZip(cacheKey);

    // Extraction mode (?unzip=1 or ?file=...)
    if (wantAutoUnzip || requestedFile) {
      let zipBuffer: Buffer;
      let zipFilename: string;

      if (cached) {
        zipBuffer = cached.buffer;
        zipFilename = cached.zipFilename;
      } else {
        const download = await resolveArtifactDownload(owner, repo, artifactId, token);
        if (!download.ok) {
          res.status(download.status).json({ error: download.error });
          return;
        }

        // If archive exceeds in-memory unzip cap on auto-unzip, gracefully fall back to streaming the raw ZIP
        const declaredLength = Number.parseInt(
          download.response.headers.get('content-length') || '',
          10,
        );
        if (
          !requestedFile &&
          Number.isFinite(declaredLength) &&
          declaredLength > MAX_ZIP_BUFFER_BYTES
        ) {
          await sendDownload(res, download.response, download.filename, 'application/zip');
          return;
        }

        const buffered = await readResponseToBoundedBuffer(download.response);
        if (!buffered.ok) {
          res.status(buffered.tooLarge ? 413 : 500).json({ error: buffered.error });
          return;
        }
        putCachedZip(cacheKey, buffered.buffer, download.filename);
        zipBuffer = buffered.buffer;
        zipFilename = download.filename;
      }

      if (requestedFile) {
        const extracted = await streamZipEntryToResponse(zipBuffer, requestedFile, res);
        if (!extracted.ok && !res.headersSent) {
          res.status(extracted.status).json({ error: extracted.error });
        }
        return;
      }

      // Auto-unzip: extract if 1 file or 1 clear installer binary (.apk, .exe, .dmg, etc.), else return original ZIP
      const { entries } = await inspectZipBuffer(zipBuffer);
      const autoPick = pickAutoUnzipEntry(entries);
      if (autoPick) {
        const extracted = await streamZipEntryToResponse(zipBuffer, autoPick.path, res);
        if (!extracted.ok && !res.headersSent) {
          res.status(extracted.status).json({ error: extracted.error });
        }
        return;
      }

      // Multiple non-installer files: fall back cleanly to the ZIP archive
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
      return;
    }

    // Raw ZIP download mode (serve from cache if warm, else stream directly from GitHub)
    if (cached) {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${cached.zipFilename}"`);
      res.setHeader('Content-Length', String(cached.buffer.length));
      res.send(cached.buffer);
      return;
    }

    const download = await resolveArtifactDownload(owner, repo, artifactId, token);
    if (!download.ok) {
      res.status(download.status).json({ error: download.error });
      return;
    }

    await sendDownload(res, download.response, download.filename, 'application/zip');
  } catch (err) {
    console.error('Artifact download proxy error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Błąd podczas pobierania artefaktu z GitHub.' });
    }
  }
});

// 11. Release asset download (private repositories, folder saving and sharing; public assets
// can also be fetched straight from GitHub)
app.get('/api/github/repos/:owner/:repo/release-assets/:assetId/download', async (req, res) => {
  const { owner, repo, assetId } = req.params;
  if (!isValidGitHubSegment(owner) || !isValidGitHubSegment(repo) || !isValidArtifactId(assetId)) {
    res.status(400).json({ error: 'Nieprawidłowe parametry pliku wydania.' });
    return;
  }
  try {
    const token = await resolveRepoToken(req, owner, repo);
    if (!token) {
      res.status(401).json({ error: 'Pobranie tego pliku wymaga połączenia z kontem GitHub.' });
      return;
    }
    const download = await resolveReleaseAssetDownload(owner, repo, assetId, token);
    if (!download.ok) {
      res.status(download.status).json({ error: download.error });
      return;
    }
    await sendDownload(
      res,
      download.response,
      download.filename,
      getContentTypeForFile(download.filename),
    );
  } catch (err) {
    console.error('Release asset download error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Błąd podczas pobierania pliku z GitHub.' });
    }
  }
});
