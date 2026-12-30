import { describe, expect, it } from 'vitest';
import {
  fetchRepoFiles,
  inferArtifactPlatform,
  mapBuildRuns,
  type GitHubJsonFetcher,
} from '../src/shared/github.ts';
import { isSafeZipEntryPath, pickAutoUnzipEntry } from '../src/shared/zipRules.ts';

const entry = (path: string, isInstaller = false) => ({
  path,
  fileName: path,
  uncompressedSize: 1,
  compressedSize: 1,
  isInstaller,
});

const artifact = (id: number) => ({
  id,
  name: `app-${id}`,
  size_in_bytes: 1,
  expired: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  expires_at: '2026-04-01T00:00:00Z',
});

describe('inferArtifactPlatform', () => {
  it.each([
    ['app_android', 'android'],
    ['ArtefaktHub-android-v1.5.0-b12', 'android'],
    ['release_windows', 'windows'],
    ['Setup.exe', 'windows'],
    ['tool-x86_64-apple-darwin', 'macos'],
    ['app_1.0_amd64.deb', 'linux'],
    ['web-dist', 'web'],
    ['darwin-tools', 'macos'],
    ['coverage', 'other'],
  ])('%s -> %s', (name, platform) => {
    expect(inferArtifactPlatform(name).platform).toBe(platform);
  });
});

describe('zip rules', () => {
  it('rejects paths that leave the target folder', () => {
    expect(isSafeZipEntryPath('out/app.apk')).toBe(true);
    expect(isSafeZipEntryPath('../app.apk')).toBe(false);
    expect(isSafeZipEntryPath('a\\..\\b')).toBe(false);
    expect(isSafeZipEntryPath('/etc/passwd')).toBe(false);
  });

  it('extracts automatically only when the choice is clear', () => {
    expect(pickAutoUnzipEntry([])).toBeNull();
    expect(pickAutoUnzipEntry([entry('a.txt')])?.path).toBe('a.txt');
    expect(pickAutoUnzipEntry([entry('a.txt'), entry('b.apk', true)])?.path).toBe('b.apk');
    expect(pickAutoUnzipEntry([entry('arm.apk', true), entry('x86.apk', true)])).toBeNull();
    expect(pickAutoUnzipEntry([entry('arm.apk', true), entry('universal.apk', true)])?.path).toBe(
      'universal.apk',
    );
  });
});

describe('fetchRepoFiles', () => {
  const total = 450;
  const fetcher: GitHubJsonFetcher = async (path) => {
    const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 1);
    if (path.includes('/releases')) {
      return {
        status: 200,
        headers: {},
        data: [
          {
            tag_name: 'v1',
            html_url: 'https://github.com/o/r/releases/v1',
            assets: [
              {
                id: 7,
                name: 'app.apk',
                size: 5,
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                browser_download_url: 'https://github.com/o/r/releases/download/v1/app.apk',
              },
            ],
          },
          { tag_name: 'v2', html_url: '', draft: true, assets: [] },
        ],
      };
    }
    return {
      status: 200,
      headers: {},
      data: {
        total_count: total,
        artifacts: Array.from({ length: 100 }, (_, i) => artifact((page - 1) * 100 + i + 1)),
      },
    };
  };

  it('pages artifacts, adds releases and reports what was left out', async () => {
    const { result } = await fetchRepoFiles('o', 'r', fetcher, false);
    expect(result.artifacts.filter((a) => a.source === 'actions')).toHaveLength(300);
    expect(result.artifacts.filter((a) => a.source === 'release')).toHaveLength(1);
    expect(result.hiddenCount).toBe(150);
  });

  it('keeps artifacts when releases fail', async () => {
    const { result } = await fetchRepoFiles(
      'o',
      'r',
      async (path) => {
        if (path.includes('/releases')) throw new Error('offline');
        return { status: 200, headers: {}, data: { total_count: 1, artifacts: [artifact(1)] } };
      },
      false,
    );
    expect(result.error).toBeUndefined();
    expect(result.artifacts).toHaveLength(1);
  });

  it('lists unfinished runs, but only with an account', async () => {
    const run = (id: number, status: string) => ({
      id,
      name: 'Build',
      display_title: `Commit ${id}`,
      head_branch: 'main',
      status,
      created_at: '2026-01-01T00:00:00Z',
    });
    const paths: string[] = [];
    const withRuns: GitHubJsonFetcher = async (path) => {
      paths.push(path);
      if (!path.includes('/actions/runs')) return fetcher(path);
      const workflow_runs = [run(3, 'queued'), run(2, 'in_progress'), run(1, 'completed')];
      return { status: 200, headers: {}, data: { workflow_runs } };
    };
    const signedOut = await fetchRepoFiles('o', 'r', withRuns, false);
    expect(signedOut.result.buildRuns).toEqual([]);
    expect(paths.some((path) => path.includes('/actions/runs'))).toBe(false);

    const { result } = await fetchRepoFiles('o', 'r', withRuns, true);
    expect(result.buildRuns?.map((item) => [item.id, item.state])).toEqual([
      [3, 'queued'],
      [2, 'running'],
    ]);
    expect(result.buildRuns?.[1].url).toBe('https://github.com/o/r/actions/runs/2');
  });
});

describe('mapBuildRuns', () => {
  const now = Date.parse('2026-01-02T00:00:00Z');
  const run = (id: number, conclusion: string | null, branch: string, hoursAgo = 1) => ({
    id,
    workflow_id: 1,
    name: 'Build',
    head_branch: branch,
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    created_at: '2025-12-01T00:00:00Z',
    updated_at: new Date(now - hoursAgo * 3_600_000).toISOString(),
  });
  const shown = (runs: unknown[]) =>
    mapBuildRuns({ workflow_runs: runs }, 'o', 'r', now).map((item) => [item.id, item.state]);

  it('shows a failure until the same workflow runs again on that branch', () => {
    expect(shown([run(1, 'failure', 'main')])).toEqual([[1, 'failed']]);
    expect(shown([run(2, 'success', 'main'), run(1, 'failure', 'main')])).toEqual([]);
    expect(shown([run(2, null, 'main'), run(1, 'failure', 'main')])).toEqual([[2, 'running']]);
    expect(shown([run(2, 'success', 'other'), run(1, 'failure', 'main')])).toEqual([[1, 'failed']]);
  });

  it('leaves out cancelled runs and old failures', () => {
    expect(shown([run(2, 'cancelled', 'a'), run(1, 'failure', 'b', 25)])).toEqual([]);
  });
});
