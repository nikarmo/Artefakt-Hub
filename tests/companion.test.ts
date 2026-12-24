import { describe, expect, it } from 'vitest';
import { findAndroidCompanion, isAndroidCompanion } from '../src/shared/companion.ts';
import type { GitHubJsonFetcher } from '../src/shared/github.ts';

it.each([
  ['better-xcloud', 'better-xcloud-android', true],
  ['Signal-Desktop', 'Signal-Android', true],
  ['clients', 'android', true],
  ['server', 'MyAndroid', false],
  ['better-xcloud', 'other-android', false],
  ['better-xcloud', 'better-xcloud-ios', false],
  ['app-android', 'app-android', false],
])('%s + %s -> %s', (repo, candidate, expected) => {
  expect(isAndroidCompanion(repo, candidate)).toBe(expected);
});

describe('findAndroidCompanion', () => {
  const github =
    (file: string | null): GitHubJsonFetcher =>
    async (path) => {
      const repo = (full_name: string) => ({ full_name, name: full_name.split('/')[1] ?? '' });
      if (path.startsWith('/search/')) {
        const items = [repo('red/other-android'), repo('red/xcloud-android')];
        return { status: 200, headers: {}, data: { items } };
      }
      expect(path).toContain('/repos/red/xcloud-android/releases');
      const assets = file
        ? [{ id: 1, name: file, size: 1, created_at: '', updated_at: '', browser_download_url: '' }]
        : [];
      return { status: 200, headers: {}, data: [{ tag_name: 'v1', html_url: '', assets }] };
    };

  it('suggests a matching repository only when it has an APK', async () => {
    const found = await findAndroidCompanion('red', 'xcloud', github('x.apk'));
    expect(found?.full_name).toBe('red/xcloud-android');
    expect(await findAndroidCompanion('red', 'xcloud', github('x.js'))).toBeNull();
    expect(await findAndroidCompanion('red', 'xcloud', github(null))).toBeNull();
  });

  it('does not treat a rate limit as "none"', async () => {
    const limited: GitHubJsonFetcher = async () => ({ status: 403, headers: {}, data: {} });
    await expect(findAndroidCompanion('red', 'xcloud', limited)).rejects.toThrow();
  });
});
