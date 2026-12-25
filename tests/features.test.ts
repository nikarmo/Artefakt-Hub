import { describe, expect, it } from 'vitest';
import { apkAbis, installableApks, matchApks } from '../src/lib/apkMatch.ts';
import { findUpdates, versionLabel, type InstallRecord } from '../src/lib/appUpdates.ts';
import { backupMessage, createBackup, parseBackup, restoreRepos } from '../src/lib/backup.ts';
import {
  decryptBackup,
  encryptBackup,
  encryptBackupAsText,
  isCutBackup,
  isEncryptedBackup,
} from '../src/lib/backupCrypto.ts';
import { parseInline, parseMarkdown } from '../src/lib/markdown.ts';
import { sortPinned } from '../src/lib/releases.ts';
import { findSharedRepo } from '../src/lib/sharedLink.ts';
import { STARTER_REPOS } from '../src/lib/storage.ts';
import { compareVersions } from '../src/lib/versions.ts';
import { fetchRepoFiles, mapArtifact, mapReleaseAssets } from '../src/shared/github.ts';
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

describe('frequent builds of one app', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 0, minute)).toISOString();
  const build = (name: string, branch: string, minute: number) =>
    mapArtifact(
      {
        id: minute,
        name: `Hub-android-${name}`,
        size_in_bytes: 1,
        expired: false,
        created_at: at(minute),
        updated_at: at(minute),
        expires_at: '2999-01-01T00:00:00Z',
        workflow_run: { id: minute, head_branch: branch },
      },
      'me',
      'hub',
    );
  const b22 = build('v1.7.0-b22', 'main', 1);
  const b24 = build('v1.8.0-b24', 'main', 25);
  const b25 = build('v1.8.1-b25', 'feature', 50);
  const b26 = build('v1.8.1-b26', 'main', 52);
  const record = (item: typeof b22, versionName: string) =>
    ({
      packageName: 'me.hub',
      versionName,
      launchedAt: Date.parse(item.createdAt) + 1000,
      buildCreatedAt: item.createdAt,
      repoFullName: 'me/hub',
      source: 'actions',
      stem: 'hub-android',
      branch: item.headBranch,
      prerelease: false,
    }) as InstallRecord;
  const offer = (item: InstallRecord, versionName: string, minute: number, files: (typeof b22)[]) =>
    findUpdates(
      [item],
      new Map([
        [
          'me.hub',
          {
            packageName: 'me.hub',
            versionName,
            versionCode: 1,
            lastUpdateTime: Date.parse(at(minute)),
          },
        ],
      ]),
      files,
    )[0]?.artifact.name;

  it('skips versions in between and test builds of other branches', () => {
    const main = record(b22, '1.7.0+b22');
    expect(offer(main, '1.7.0+b22', 2, [b25, b24, b22])).toBe(b24.name);
    expect(offer(main, '1.7.0+b22', 2, [b26, b25, b24, b22])).toBe(b26.name);
  });

  it('moves from a test build to the merged version', () => {
    const test = record(b25, '1.8.1+b25');
    expect(offer(test, '1.8.1+b25', 51, [b25, b24, b22])).toBeUndefined();
    expect(offer(test, '1.8.1+b25', 51, [b26, b25, b24, b22])).toBe(b26.name);
  });

  it('recognises an installed version that was not recorded', () => {
    const old = record(b22, '1.7.0+b22');
    expect(offer(old, '1.8.0+b24', 60, [b24, b22])).toBeUndefined();
    expect(offer(old, '1.8.0+b24', 60, [b26, b24, b22])).toBe(b26.name);
    expect(offer(old, '9.9', 60, [b26, b24, b22])).toBeUndefined();
  });

  it('labels files with the version only', () => {
    expect(versionLabel(b24)).toBe('v1.8.0-b24');
    expect(versionLabel(build('nightly', 'main', 1))).toBe('Hub-android-nightly');
  });
});

it('sends the backup as text that survives e-mails and notes', async () => {
  const repos = Array.from({ length: 20 }, (_, i) => repo(`owner${i}/tajne-ąę-${i}`));
  const plain = createBackup({ repos, settings: {}, installs: [] });
  const message = backupMessage(await encryptBackupAsText(plain, 'dobre hasło'));
  expect(message).not.toContain('owner1');
  expect(message.length).toBeLessThan(plain.length);
  const variants = [
    message,
    `Cześć!\r\n${message.replace(/\n/g, '\r\n> ')}\r\n-- \r\nWysłane z Gmaila`,
    message.replace(/\n/g, ' ').toLowerCase(),
    message.replace(/(.{20})/g, '$1\u200B').replace(/\[Artefakt.*?:1:/, '[ArtefaktHub:1:'),
  ];
  for (const text of variants) {
    expect(isEncryptedBackup(text)).toBe(true);
    expect(await decryptBackup(text, 'dobre hasło')).toBe(plain);
  }
  expect(await decryptBackup(message, 'złe hasło!')).toBeNull();
  const cut = message.slice(0, -40);
  expect(isEncryptedBackup(cut)).toBe(false);
  expect(isCutBackup(cut)).toBe(true);
  expect(isCutBackup(message)).toBe(false);
  expect(isCutBackup('https://github.com/a/b')).toBe(false);
});

it('adds the sign-in to a backup only when asked', () => {
  const data = { repos: [repo('a/b')], settings: {}, installs: [] };
  expect(createBackup(data)).not.toContain('session');
  expect(parseBackup(createBackup(data))?.session).toBeNull();
  expect(parseBackup(createBackup(data, '{"accessToken":"x"}'))?.session).toContain('accessToken');
});
