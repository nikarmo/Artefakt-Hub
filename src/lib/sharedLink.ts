import type { RepoTrack } from '../types/github';
import { parseGitHubRepoInput } from './formatters';

export interface SharedRepo {
  fullName: string;
  track: RepoTrack;
}

/** Finds a repository address in text shared from another app. */
export function findSharedRepo(text: string): SharedRepo | null {
  const url = text.match(/https?:\/\/(?:www\.)?github\.com\/[^\s"'<>]+/i)?.[0];
  const parsed = parseGitHubRepoInput(url ?? text);
  if (!parsed) return null;
  return {
    fullName: `${parsed.owner}/${parsed.repo}`,
    track: url && /\/releases(\/|$|[?#])/.test(url) ? 'releases' : 'all',
  };
}

/** The installed web app receives shared text in the address (share_target in the manifest). */
export function takeSharedTextFromAddress(): string | null {
  const params = new URLSearchParams(window.location.search);
  const parts = ['share_url', 'share_text', 'share_title'].flatMap((key) => params.get(key) ?? []);
  if (parts.length === 0) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return parts.join(' ');
}
