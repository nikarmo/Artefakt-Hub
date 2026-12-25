import { describe, expect, it } from 'vitest';
import { apkAbis, installableApks, matchApks } from '../src/lib/apkMatch.ts';
import { findUpdates, type InstallRecord } from '../src/lib/appUpdates.ts';
import { createBackup, parseBackup, restoreRepos } from '../src/lib/backup.ts';
import { decryptBackup, encryptBackup, isEncryptedBackup } from '../src/lib/backupCrypto.ts';
import { parseInline, parseMarkdown } from '../src/lib/markdown.ts';
import { sortPinned } from '../src/lib/releases.ts';
import { findSharedRepo } from '../src/lib/sharedLink.ts';
import { STARTER_REPOS } from '../src/lib/storage.ts';
import { compareVersions } from '../src/lib/versions.ts';
import { fetchRepoFiles, mapReleaseAssets } from '../src/shared/github.ts';
import type { TrackedRepo } from '../src/types/github.ts';

const PHONE = ['arm64-v8a', 'armeabi-v7a', 'armeabi'];
const repo = (fullName: string, extra: Partial<TrackedRepo> = {}): TrackedRepo => ({
  fullName,
  owner: fullName.split('/')[0],
  name: fullName.split('/')[1],
  htmlUrl: `https://github.com/${fullName}`,
  addedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

describe('APK for this phone', () => {
  it.each([
    ['app-arm64-v8a-release.apk', ['arm64-v8a']],
    ['app-armeabi-v7a.apk', ['armeabi-v7a']],
    ['App_1.2_aarch64.apk', ['arm64-v8a']],
    ['app-x86_64.apk', ['x86_64']],
    ['app-x86.apk', ['x86']],
    ['app-arm.apk', ['armeabi-v7a']],
    ['charm-alarm-1.0.apk', []],
    ['app-universal.apk', []],
  ])('%s', (name, expected) => expect(apkAbis(name)).toEqual(expected));

  it('marks the best and the incompatible ones', () => {
    const names = ['a-universal.apk', 'a-arm64-v8a.apk', 'a-armeabi-v7a.apk', 'a-x86_64.apk'];
    expect([...matchApks(names, PHONE)]).toEqual([
      ['a-arm64-v8a.apk', 'best'],
      ['a-x86_64.apk', 'incompatible'],
    ]);
    expect(matchApks(['app.apk', 'notes.txt'], PHONE).size).toBe(0);
    expect(matchApks(names, []).size).toBe(0);
  });

  it('never offers only incompatible files', () => {
    expect(installableApks([{ name: 'a-x86.apk' }], PHONE)).toEqual([]);
    expect(installableApks([{ name: 'a.apk' }, { name: 'b.apk' }], PHONE)).toHaveLength(2);
  });
});

it('compares versions', () => {
  expect(compareVersions('a0.24.3', '0.24.2')).toBeGreaterThan(0);
  expect(compareVersions('v1.10.0', '1.9')).toBeGreaterThan(0);
  expect(compareVersions('v1.2.0', '1.2')).toBe(0);
  expect(compareVersions('nightly', '1.2')).toBeNull();
});

describe('updates of linked apps', () => {
  const file = (tag: string, name: string, day: number, prerelease = false) =>
    mapReleaseAssets(
      {
        tag_name: tag,
        html_url: '',
        prerelease,
        assets: [
          {
            id: day,
            name,
            size: 1,
            created_at: `2026-02-0${day}T00:00:00Z`,
            updated_at: '',
            browser_download_url: '',
          },
        ],
      },
      'red',
      'app',
    )[0];
  const linked = [repo('red/app', { installedApp: { packageName: 'com.red', label: 'Red' } })];
  const phone = (versionName: string, updated = '2026-01-01') =>
    new Map([
      [
        'com.red',
        {
          packageName: 'com.red',
          versionName,
          versionCode: 1,
          lastUpdateTime: Date.parse(updated),
        },
      ],
    ]);
  const files = [
    file('v1.1.0', 'red-arm64-v8a.apk', 3),
    file('v1.1.0', 'red-x86_64.apk', 4),
    file('v1.0.0', 'red-arm64-v8a.apk', 1),
    file('v2.0.0-beta', 'red-arm64-v8a.apk', 5, true),
  ];

  it('offers the newest stable file for this processor', () => {
    const [update] = findUpdates([], phone('1.0.0'), files, linked, PHONE);
    expect(update.artifact.id).toBe(3);
    expect(update.needsChoice).toBe(false);
    expect(findUpdates([], phone('1.1.0'), files, linked, PHONE)).toEqual([]);
    expect(findUpdates([], phone('1.0.0'), files, [repo('red/app')], PHONE)).toEqual([]);
  });

  it('asks when several files fit and uses dates when versions do not help', () => {
    const two = [file('nightly', 'red-foss.apk', 3), file('nightly', 'red-play.apk', 4)];
    expect(findUpdates([], phone('x'), two, linked, PHONE)[0].needsChoice).toBe(true);
    expect(findUpdates([], phone('x', '2026-03-01'), two, linked, PHONE)).toEqual([]);
  });

  it('prefers the link over a file from another repository', () => {
    const record = {
      packageName: 'com.red',
      launchedAt: 1,
      repoFullName: 'other/fork',
      buildCreatedAt: '2025-01-01T00:00:00Z',
    } as InstallRecord;
    expect(findUpdates([record], phone('1.0.0'), files, linked, PHONE)).toHaveLength(1);
  });
});

describe('backup', () => {
  const settings = {
    autoUnzip: false,
    autoInstallApk: true,
    subfolderName: 'X',
    flatInFolder: true,
  };

  it('survives saving and loading', () => {
    const repos = [
      repo('red/app', {
        track: 'releases',
        pinned: true,
        installedApp: { packageName: 'com.red', label: 'Red' },
      }),
    ];
    const loaded = parseBackup(createBackup({ repos, settings, installs: [] }));
    expect(loaded?.repos[0]).toMatchObject(repos[0]);
    expect(loaded?.settings).toEqual(settings);
  });

  it('refuses other files and cleans up suspicious values', () => {
    expect(parseBackup('nie json')).toBeNull();
    expect(parseBackup('{"repos":[]}')).toBeNull();
    const loaded = parseBackup(
      JSON.stringify({
        app: 'ArtefaktHub',
        repos: [
          { fullName: 'a/b', htmlUrl: 'https://evil.example', track: 'x' },
          { fullName: '../..' },
          5,
        ],
        settings: { autoUnzip: 'yes', subfolderName: '../../etc' },
        installs: [{ packageName: 'x' }],
      }),
    );
    expect(loaded?.repos).toHaveLength(1);
    expect(loaded?.repos[0]).toMatchObject({ htmlUrl: 'https://github.com/a/b', track: 'all' });
    expect(loaded?.settings.autoUnzip).toBeUndefined();
    expect(loaded?.settings.subfolderName).not.toContain('/');
    expect(loaded?.installs).toEqual([]);
  });

  it('replaces the sample projects but keeps own repositories', () => {
    const saved = [repo('red/app', { track: 'releases', pinned: true })];
    expect(restoreRepos(STARTER_REPOS, saved).map((r) => r.fullName)).toEqual(['red/app']);
    const merged = restoreRepos([repo('me/own'), repo('red/app', { track: 'releases' })], saved);
    expect(merged.map((r) => r.fullName)).toEqual(['me/own', 'red/app']);
    expect(merged[1]).toMatchObject({ pinned: true, track: 'releases' });
    expect(restoreRepos(STARTER_REPOS, [])).toEqual(STARTER_REPOS);
  });
});

it('reads release notes without letting HTML through', () => {
  const blocks = parseMarkdown(
    '## Nowe\n<!-- ukryte -->\n- **Szybciej** w `x`\n  - pod\n\n<img src=x onerror=alert(1)>Tekst\n```\na\n```',
  );
  expect(blocks.map((b) => b.type)).toEqual(['heading', 'item', 'item', 'paragraph', 'code']);
  expect(JSON.stringify(blocks)).not.toMatch(/onerror|ukryte/);
  expect(parseInline('by @x in https://github.com/a/b/pull/12.')).toEqual([
    { type: 'text', text: 'by @x in ' },
    { type: 'link', text: '#12', url: 'https://github.com/a/b/pull/12' },
    { type: 'text', text: '.' },
  ]);
  expect(parseInline('[x](javascript:alert(1))').every((part) => part.type === 'text')).toBe(true);
});

it('finds a repository in shared text', () => {
  expect(findSharedRepo('Zobacz: https://github.com/red/app/releases/tag/v1 fajne')).toEqual({
    fullName: 'red/app',
    track: 'releases',
  });
  expect(findSharedRepo('https://github.com/red/app?tab=readme')?.track).toBe('all');
  expect(findSharedRepo('https://example.com/red/app')).toBeNull();
});

it('puts pinned repositories first', () => {
  const list = [repo('a/a'), repo('b/b', { pinned: true }), repo('c/c')];
  expect(sortPinned(list).map((r) => r.name)).toEqual(['b', 'a', 'c']);
});

it('keeps checksums and notes from GitHub', async () => {
  const { result } = await fetchRepoFiles(
    'red',
    'app',
    async () => ({
      status: 200,
      headers: {},
      data: [
        {
          tag_name: 'v1',
          html_url: '',
          body: ' Opis ',
          assets: [{ id: 1, name: 'a.apk', size: 1, digest: 'sha256:ab' }],
        },
      ],
    }),
    false,
    'releases',
  );
  expect(result.releaseNotes).toEqual({ v1: 'Opis' });
  expect(result.artifacts[0].digest).toBe('sha256:ab');
});

it('protects the backup with a password', async () => {
  const plain = createBackup({ repos: [repo('me/tajne-ąę')], settings: {}, installs: [] });
  const locked = await encryptBackup(plain, 'zażółć gęślą');
  expect(locked).not.toContain('tajne');
  expect(isEncryptedBackup(locked)).toBe(true);
  expect(isEncryptedBackup(plain)).toBe(false);
  expect(parseBackup(locked)).toBeNull();
  expect(await decryptBackup(locked, 'zażółć gęślą'.normalize('NFD'))).toBe(plain);
  expect(await decryptBackup(locked, 'inne hasło')).toBeNull();
  const file = JSON.parse(locked) as { data: string; iterations: number };
  const damaged = { ...file, data: `AAAA${file.data.slice(4)}` };
  expect(await decryptBackup(JSON.stringify(damaged), 'zażółć gęślą')).toBeNull();
  expect(isEncryptedBackup(JSON.stringify({ ...file, iterations: 1e12 }))).toBe(false);
  expect(await encryptBackup(plain, 'zażółć gęślą')).not.toBe(locked);
});
