import { useEffect, useRef, useState } from 'react';
import type { GitHubRepoSummary } from '../types/github';
import { findAndroidCompanionDirect } from '../lib/directGithubClient';

/** Looks for the Android repository of the given project; null turns the search off. */
export function useAndroidCompanion(repoFullName: string | null): GitHubRepoSummary | null {
  const [found, setFound] = useState<{ repo: string; companion: GitHubRepoSummary | null }>();
  const known = useRef(new Map<string, GitHubRepoSummary | null>());

  useEffect(() => {
    if (!repoFullName) return;
    const cached = known.current.get(repoFullName);
    if (cached !== undefined) {
      setFound({ repo: repoFullName, companion: cached });
      return;
    }
    let active = true;
    const [owner = '', name = ''] = repoFullName.split('/');
    findAndroidCompanionDirect(owner, name)
      .then((companion) => {
        known.current.set(repoFullName, companion);
        if (active) setFound({ repo: repoFullName, companion });
      })
      .catch(() => {
        // Only a hint: tried again the next time this repository is opened.
      });
    return () => {
      active = false;
    };
  }, [repoFullName]);

  return found && found.repo === repoFullName ? found.companion : null;
}
