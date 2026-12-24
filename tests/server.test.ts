import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../server/app.ts';
import { clearPublicRepoCache } from '../server/githubService.ts';
import {
  createOAuthState,
  readSessionToken,
  sealSessionToken,
  verifyOAuthState,
} from '../server/oauthHelpers.ts';

const SERVER_TOKEN = 'server-token';
const realFetch = globalThis.fetch;
let server: http.Server;
let base: string;
/** Every GitHub request as "path|token". */
let calls: string[] = [];
let brokenDownload = false;

function fakeGitHub(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
  calls.push(`${url.pathname}|${token}`);
  const json = (data: unknown, status = 200) => Promise.resolve(Response.json(data, { status }));

  if (url.hostname === 'x.blob.core.windows.net') {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        if (brokenDownload) setTimeout(() => controller.error(new Error('reset')), 20);
        else controller.close();
      },
    });
    return Promise.resolve(new Response(body));
  }
  const isPrivate = url.pathname.startsWith('/repos/me/secret');
  if (isPrivate && !token) return json({}, 404);
  if (/^\/repos\/me\/(open|secret)$/.test(url.pathname)) {
    return json({ full_name: url.pathname.slice(7), name: 'x', private: isPrivate });
  }
  if (url.pathname.endsWith('/zip')) {
    return Promise.resolve(
      new Response(null, {
        status: 302,
        headers: { location: 'https://x.blob.core.windows.net/f' },
      }),
    );
  }
  if (url.pathname.endsWith('/actions/artifacts')) return json({ total_count: 0, artifacts: [] });
  if (url.pathname.endsWith('/releases')) return json([]);
  if (url.pathname === '/user/repos') return json([]);
  if (url.pathname === '/user')
    return json({ login: token === SERVER_TOKEN ? 'owner' : 'visitor' });
  return json({ name: 'build' });
}

beforeAll(async () => {
  vi.stubEnv('GITHUB_TOKEN', SERVER_TOKEN);
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'client-secret');
  vi.stubGlobal('fetch', fakeGitHub);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  calls = [];
  brokenDownload = false;
  clearPublicRepoCache();
});

const visitor = { headers: { cookie: `oauth_session=${sealSessionTokenLazy()}` } };
function sealSessionTokenLazy(): string {
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'client-secret');
  return sealSessionToken('visitor-token');
}

describe('server token', () => {
  it('never lists the owner repositories for anonymous visitors', async () => {
    expect((await fetch(`${base}/api/github/my-repos`)).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('does not open private repositories', async () => {
    const path = `${base}/api/github/repos/me/secret`;
    expect((await fetch(path)).status).toBe(404);
    expect((await fetch(`${path}/artifacts/1/download`)).status).toBe(401);
    expect((await fetch(`${path}/artifacts/1/contents`)).status).toBe(401);
    expect((await fetch(`${path}/release-assets/1/download`)).status).toBe(401);
    const batch = await (await fetch(`${base}/api/github/artifacts?repos=me/secret`)).json();
    expect(batch.results[0].statusCode).toBe(404);
    // The visibility check is the only request that carried the token.
    expect(calls.filter((c) => c.endsWith(SERVER_TOKEN))).toEqual([
      `/repos/me/secret|${SERVER_TOKEN}`,
    ]);
  });

  it('still downloads from public repositories without leaking the token to storage', async () => {
    const resp = await fetch(`${base}/api/github/repos/me/open/artifacts/1/download`);
    expect(resp.status).toBe(200);
    expect(new Uint8Array(await resp.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(calls.at(-1)).toBe('/f|');
  });

  it('does not reveal its owner', async () => {
    const status = await (await fetch(`${base}/api/auth/status`)).json();
    expect(status).toMatchObject({ connected: false, serverTokenConfigured: true, user: null });
  });
});

it('asks GitHub only for what a repository is tracked for', async () => {
  const query = 'repos=me/open,me/other&tracks=releases,actions';
  const data = await (await fetch(`${base}/api/github/artifacts?${query}`)).json();
  expect(data.results).toHaveLength(2);
  const paths = calls.map((call) => call.split('|')[0]);
  expect(paths).toContain('/repos/me/open/releases');
  expect(paths).not.toContain('/repos/me/open/actions/artifacts');
  expect(paths).toContain('/repos/me/other/actions/artifacts');
  expect(paths).not.toContain('/repos/me/other/releases');
});

describe('signed-in visitor', () => {
  it('uses their own token, also for private repositories', async () => {
    const status = await (await fetch(`${base}/api/auth/status`, visitor)).json();
    expect(status.user.login).toBe('visitor');
    const resp = await fetch(`${base}/api/github/repos/me/secret/artifacts/1/download`, visitor);
    expect(resp.status).toBe(200);
    expect(calls.some((c) => c.endsWith(SERVER_TOKEN))).toBe(false);
  });
});

it('survives a download that breaks half way', async () => {
  brokenDownload = true;
  const resp = await fetch(`${base}/api/github/repos/me/open/artifacts/1/download`);
  await expect(resp.arrayBuffer()).rejects.toThrow();
  expect((await fetch(`${base}/api/auth/status`)).status).toBe(200);
});

describe('sealed cookies', () => {
  it('round-trips and rejects tampering', () => {
    const sealed = sealSessionToken('abc');
    expect(readSessionToken(sealed)).toBe('abc');
    const flipped = (sealed[20] === 'A' ? 'B' : 'A') + sealed.slice(21);
    expect(readSessionToken(sealed.slice(0, 20) + flipped)).toBeNull();
    expect(readSessionToken('0'.repeat(64))).toBeNull();
    expect(readSessionToken(undefined)).toBeNull();
  });

  it('expires sessions', () => {
    const sealed = sealSessionToken('abc');
    vi.useFakeTimers({ now: Date.now() + 8 * 24 * 60 * 60 * 1000 });
    expect(readSessionToken(sealed)).toBeNull();
    vi.useRealTimers();
  });

  it('binds the OAuth state to the browser and purpose', () => {
    const { state, cookie } = createOAuthState();
    expect(verifyOAuthState(state, cookie)).toBe(true);
    expect(verifyOAuthState(state, undefined)).toBe(false);
    expect(verifyOAuthState(state, createOAuthState().cookie)).toBe(false);
    expect(readSessionToken(cookie)).toBeNull();
  });
});
