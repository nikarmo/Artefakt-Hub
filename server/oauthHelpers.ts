import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  return (process.env['APP_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

/** Origins used by the packaged Capacitor app. */
export const CAPACITOR_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
]);

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  return originHeader === getExpectedOrigin() || CAPACITOR_ORIGINS.has(originHeader);
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

const processSecret = crypto.randomBytes(32).toString('hex');

/**
 * Sessions live in an encrypted cookie, so a server restart does not log anyone out.
 * GITHUB_CLIENT_SECRET is always present when OAuth works, which makes SESSION_SECRET optional.
 */
function getSealKey(): Buffer {
  const secret =
    process.env['SESSION_SECRET']?.trim() ||
    process.env['GITHUB_CLIENT_SECRET']?.trim() ||
    processSecret;
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'artefakthub', 'cookie-seal-v1', 32));
}

type SealPurpose = 'session' | 'state';

function seal(purpose: SealPurpose, value: string, ttlMs: number): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSealKey(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([
    cipher.update(JSON.stringify({ value, exp: Date.now() + ttlMs }), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function unseal(purpose: SealPurpose, sealed: string | undefined): string | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSealKey(), raw.subarray(0, 12), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
      'utf8',
    );
    const parsed = JSON.parse(text) as { value?: unknown; exp?: unknown };
    if (typeof parsed.value !== 'string' || typeof parsed.exp !== 'number') return null;
    return parsed.exp > Date.now() ? parsed.value : null;
  } catch {
    return null;
  }
}

export function createOAuthState(): { state: string; cookie: string } {
  const state = crypto.randomBytes(32).toString('hex');
  return { state, cookie: seal('state', state, STATE_TTL_MS) };
}

/** The callback clears the state cookie, so each login attempt can be completed once. */
export function verifyOAuthState(
  incomingState: string | undefined,
  cookie: string | undefined,
): boolean {
  const expected = unseal('state', cookie);
  if (!incomingState || !expected) return false;
  const a = Buffer.from(incomingState);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function sealSessionToken(accessToken: string): string {
  return seal('session', accessToken, SESSION_TTL_MS);
}

export function readSessionToken(cookie: string | undefined): string | null {
  return unseal('session', cookie);
}

/** Best effort: makes a copied cookie useless after logout. */
export async function revokeAccessToken(accessToken: string): Promise<void> {
  const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
  const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) return;
  try {
    await fetch(`https://api.github.com/applications/${encodeURIComponent(clientId)}/token`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'ArtefaktHub-Actions-Collector',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: JSON.stringify({ access_token: accessToken }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // The cookie is cleared regardless.
  }
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Połączono z GitHub. To okno zamknie się automatycznie.'
    : 'Logowanie nie powiodło się. Możesz zamknąć to okno i spróbować ponownie.';

  return `<!doctype html>
<html lang="pl">
  <head>
    <meta charset="utf-8" />
    <title>Autoryzacja GitHub — ArtefaktHub</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; padding: 24px; text-align: center; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
