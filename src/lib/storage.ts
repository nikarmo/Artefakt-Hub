import type { TrackedRepo } from '../types/github';

const TRACKED_REPOS_KEY = 'artefakthub_tracked_repos_v1';
const INITIALIZED_KEY = 'artefakthub_initialized_v1';
const THEME_KEY = 'artefakthub_theme_v1';
const NOTIFICATIONS_KEY = 'artefakthub_notifications_v1';

export const STARTER_REPOS: TrackedRepo[] = [
  {
    fullName: 'tauri-apps/tauri',
    owner: 'tauri-apps',
    name: 'tauri',
    description: 'Build smaller, faster, and more secure desktop and mobile applications.',
    private: false,
    htmlUrl: 'https://github.com/tauri-apps/tauri',
    addedAt: new Date().toISOString(),
  },
  {
    fullName: 'vitejs/vite',
    owner: 'vitejs',
    name: 'vite',
    description: 'Next generation frontend tooling. It is fast!',
    private: false,
    htmlUrl: 'https://github.com/vitejs/vite',
    addedAt: new Date().toISOString(),
  },
];

export const SUGGESTED_PUBLIC_REPOS: Array<{
  fullName: string;
  label: string;
  hint: string;
}> = [
  { fullName: 'tauri-apps/tauri', label: 'tauri-apps/tauri', hint: 'Desktop / Mobile' },
  { fullName: 'vitejs/vite', label: 'vitejs/vite', hint: 'Web / Tooling' },
  { fullName: 'neovim/neovim', label: 'neovim/neovim', hint: 'Linux / macOS / Windows' },
  { fullName: 'oven-sh/bun', label: 'oven-sh/bun', hint: 'Runtime / Binaries' },
];

/** Projects that attach installers to their releases. */
export const SUGGESTED_RELEASE_REPOS: typeof SUGGESTED_PUBLIC_REPOS = [
  { fullName: 'localsend/localsend', label: 'localsend/localsend', hint: 'Android / Desktop' },
  { fullName: 'termux/termux-app', label: 'termux/termux-app', hint: 'Android' },
  { fullName: 'ImranR98/Obtainium', label: 'ImranR98/Obtainium', hint: 'Android' },
  { fullName: 'neovim/neovim', label: 'neovim/neovim', hint: 'Linux / macOS / Windows' },
];

export function loadTrackedRepos(): TrackedRepo[] {
  try {
    const raw = window.localStorage.getItem(TRACKED_REPOS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is TrackedRepo =>
          Boolean(
            item && typeof item === 'object' && typeof (item as TrackedRepo).fullName === 'string',
          ),
        );
      }
    }
    const alreadyInit = window.localStorage.getItem(INITIALIZED_KEY);
    if (!alreadyInit) {
      window.localStorage.setItem(INITIALIZED_KEY, '1');
      window.localStorage.setItem(TRACKED_REPOS_KEY, JSON.stringify(STARTER_REPOS));
      return STARTER_REPOS;
    }
    return [];
  } catch {
    return STARTER_REPOS;
  }
}

export function saveTrackedRepos(repos: TrackedRepo[]): void {
  try {
    window.localStorage.setItem(INITIALIZED_KEY, '1');
    window.localStorage.setItem(TRACKED_REPOS_KEY, JSON.stringify(repos));
  } catch {
    // Ignore storage quota issues in private browsing
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    return 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function loadNotificationsEnabled(): boolean {
  try {
    return window.localStorage.getItem(NOTIFICATIONS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveNotificationsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(NOTIFICATIONS_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}
