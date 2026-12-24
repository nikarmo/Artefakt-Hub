import { describe, expect, it } from 'vitest';
import type { ArtifactItem, RepoArtifactsResult } from '../src/types/github.ts';
import { DEFAULT_FILTERS, filterArtifacts } from '../src/lib/artifactFilters.ts';
import { mergeResults } from '../src/lib/artifactResults.ts';
import {
  addInstallRecord,
  artifactStem,
  collectSeenIds,
  findUpdates,
} from '../src/lib/appUpdates.ts';
import { mapArtifact } from '../src/shared/github.ts';

const build = (id: number, name: string, day: number, branch = 'main'): ArtifactItem =>
  mapArtifact(
    {
      id,
      name,
      size_in_bytes: 1,
      expired: false,
      created_at: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`,
      updated_at: '',
      expires_at: '2999-01-01T00:00:00Z',
      workflow_run: { id: 1, head_branch: branch, head_sha: 'abc' },
    },
    'o',
    'r',
  );
const app = (lastUpdateTime: number) =>
  new Map([['pkg', { packageName: 'pkg', versionName: '1.0', versionCode: 1, lastUpdateTime }]]);

describe('artifactStem', () => {
  it('ignores versions but keeps variants', () => {
    expect(artifactStem('App-android-v1.4.3-b12')).toBe(artifactStem('App-android-v1.5.0-b99'));
    expect(artifactStem('app-3f9c2ab')).toBe('app');
    expect(artifactStem('app-arm64')).not.toBe(artifactStem('app-x86_64'));
    expect(artifactStem('app-x86')).not.toBe(artifactStem('app-x86_64'));
    expect(artifactStem('app-debug')).not.toBe(artifactStem('app-release'));
  });
});

describe('findUpdates', () => {
  const v1 = build(1, 'App-v1-b1', 1);
  const v2 = build(2, 'App-v1-b2', 2);
  const apk = { packageName: 'pkg', versionName: '1.0', versionCode: 1, lastUpdateTime: 0 };
  const afterV1 = addInstallRecord([], v1, apk, 1000);

  it('offers the newer build of the same variant and branch', () => {
    const others = [build(3, 'Other-b3', 3), build(4, 'App-v1-b4', 4, 'feature')];
    expect(findUpdates(afterV1, app(1500), [v1, v2, ...others])[0]?.artifact.id).toBe(2);
  });

  it('keeps offering it when the installer was cancelled', () => {
    const cancelled = addInstallRecord(afterV1, v2, apk, 2000);
    expect(findUpdates(cancelled, app(1500), [v1, v2])).toHaveLength(1);
    expect(findUpdates(cancelled, app(2500), [v1, v2])).toHaveLength(0);
  });

  it('is silent when the app is not installed', () => {
    expect(findUpdates(afterV1, new Map(), [v1, v2])).toHaveLength(0);
  });
});

describe('results', () => {
  const old: RepoArtifactsResult = {
    repoFullName: 'o/r',
    artifacts: [build(5, 'a', 1)],
    totalCount: 1,
  };

  it('keeps the previous list on network errors only', () => {
    const offline = { repoFullName: 'O/R', artifacts: [], totalCount: 0, error: 'offline' };
    expect(mergeResults([old], [offline])[0].artifacts).toHaveLength(1);
    expect(mergeResults([old], [{ ...offline, statusCode: 404 }])[0].artifacts).toHaveLength(0);
  });

  it('skips failed repositories in the notification baseline', () => {
    expect(collectSeenIds([old])).toEqual({ 'o/r': { artifact: 5, release: 0 } });
    expect(collectSeenIds([{ ...old, error: 'x' }])).toEqual({});
  });

  it('shows one newest entry per variant', () => {
    const list = [build(1, 'App-b1', 1), build(2, 'App-b2', 2), build(3, 'Web-b2', 2)];
    const latest = filterArtifacts(list, { ...DEFAULT_FILTERS, statusFilter: 'latest' }, null);
    expect(latest.map((a) => a.id).sort()).toEqual([2, 3]);
  });
});
