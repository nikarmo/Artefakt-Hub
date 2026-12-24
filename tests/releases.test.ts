import { describe, expect, it } from 'vitest';
import type { ArtifactItem, TrackedRepo } from '../src/types/github.ts';
import { DEFAULT_RELEASE_FILTERS } from '../src/lib/artifactFilters.ts';
import { parseGitHubRepoInput } from '../src/lib/formatters.ts';
import { addTrackedRepos, applyTracks, groupReleases } from '../src/lib/releases.ts';
import { fetchRepoFiles, mapReleaseAssets } from '../src/shared/github.ts';

let nextId = 1;
const release = (repo: string, tag: string, day: number, names: string[], prerelease = false) =>
  mapReleaseAssets(
    {
      tag_name: tag,
      html_url: `https://github.com/o/${repo}/releases/tag/${tag}`,
      prerelease,
      assets: names.map((name) => ({
        id: nextId++,
        name,
        size: 1,
        created_at: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`,
        updated_at: '',
        browser_download_url: `https://github.com/o/${repo}/releases/download/${tag}/${name}`,
      })),
    },
    'o',
    repo,
  );
const repo = (fullName: string, track?: TrackedRepo['track']): TrackedRepo => ({
  fullName,
  owner: 'o',
  name: 'r',
  htmlUrl: '',
  addedAt: '',
  track,
});
const tags = (items: ArtifactItem[], filters = {}) =>
  groupReleases(items, { ...DEFAULT_RELEASE_FILTERS, ...filters }, null, true).map((g) => g.tag);

describe('groupReleases', () => {
  const items = [
    ...release('a', 'v1', 1, ['app.apk']),
    ...release('a', 'v2', 2, ['SHA256.txt', 'app.exe', 'app.apk', 'app.apk.sha256']),
    ...release('a', 'v3-beta', 3, ['app.apk'], true),
    ...release('b', 'b1', 4, ['b.dmg']),
  ];

  it('shows the newest release and the newest stable one', () => {
    expect(tags(items)).toEqual(['b1', 'v3-beta', 'v2']);
    expect(tags(items, { statusFilter: 'all' })).toEqual(['b1', 'v3-beta', 'v2', 'v1']);
  });

  it('puts APKs first and checksums last', () => {
    const [group] = groupReleases(
      items,
      { ...DEFAULT_RELEASE_FILTERS, searchQuery: 'v2' },
      'O/A',
      true,
    );
    expect(group?.files.map((f) => f.name)).toEqual([
      'app.apk',
      'app.exe',
      'app.apk.sha256',
      'SHA256.txt',
    ]);
  });

  it('filters files by platform', () => {
    expect(tags(items, { platformFilter: 'macos' })).toEqual(['b1']);
  });
});

describe('tracked sources', () => {
  it('extends a tracked repository instead of adding it twice', () => {
    const start = [repo('o/a', 'actions')];
    expect(addTrackedRepos(start, [repo('O/A', 'releases')])).toEqual([repo('o/a', 'all')]);
    expect(addTrackedRepos(start, [repo('o/a', 'actions')])).toBe(start);
    const old = [repo('o/a')];
    expect(addTrackedRepos(old, [repo('o/a', 'releases')])).toBe(old);
    expect(addTrackedRepos(start, [repo('o/b', 'releases')]).map((r) => r.fullName)).toEqual([
      'o/b',
      'o/a',
    ]);
  });

  it('hides files of untracked sources and repositories', () => {
    const results = ['o/a', 'o/b', 'o/c'].map((name) => ({
      repoFullName: name,
      artifacts: release('a', 'v1', 1, ['app.apk']),
      totalCount: 0,
    }));
    const shown = applyTracks(results, [repo('o/a', 'actions'), repo('o/b', 'releases')]);
    expect(shown.map((r) => r.artifacts.length)).toEqual([0, 1]);
  });

  it('reports a failing releases request when only releases are tracked', async () => {
    const { result } = await fetchRepoFiles(
      'o',
      'a',
      async () => ({ status: 404, headers: {}, data: {} }),
      false,
      'releases',
    );
    expect(result.statusCode).toBe(404);
  });
});

it('accepts release links as repository input', () => {
  const expected = { owner: 'o', repo: 'r' };
  expect(parseGitHubRepoInput('https://github.com/o/r/releases/tag/v1.0')).toEqual(expected);
  expect(parseGitHubRepoInput('https://github.com/o/r?tab=readme#x')).toEqual(expected);
});
