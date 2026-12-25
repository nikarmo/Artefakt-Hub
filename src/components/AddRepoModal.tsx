import { useEffect, useState } from 'react';
import { Check, FolderGit2, Loader2, Lock, Plus, Search, User, X } from 'lucide-react';
import type { GitHubRepoSummary, RepoTrack, TrackedRepo } from '../types/github';
import { formatRelativeTime, parseGitHubRepoInput } from '../lib/formatters';
import { combineTracks } from '../lib/releases';
import { SUGGESTED_PUBLIC_REPOS, SUGGESTED_RELEASE_REPOS } from '../lib/storage';
import { apiUrl } from '../lib/apiBase';
import {
  fetchMyReposDirect,
  fetchPublicRepoDirect,
  fetchPublicUserReposDirect,
} from '../lib/directGithubClient';

const TRACK_OPTIONS: Array<{ id: RepoTrack; label: string }> = [
  { id: 'all', label: 'Actions i wydania' },
  { id: 'releases', label: 'Tylko wydania' },
  { id: 'actions', label: 'Tylko Actions' },
];

interface AddRepoModalProps {
  open: boolean;
  /** Choice preselected whenever the window opens. */
  defaultTrack: RepoTrack;
  /** Address received from another app. */
  initialInput: string;
  onClose: () => void;
  trackedRepos: TrackedRepo[];
  onAddRepos: (repos: TrackedRepo[]) => void;
  canLoadOwnRepos: boolean;
  connectedLogin: string | null;
  useDirectMode: boolean;
}

type ModalTab = 'single' | 'import';

export function AddRepoModal({
  open,
  defaultTrack,
  initialInput,
  onClose,
  trackedRepos,
  onAddRepos,
  canLoadOwnRepos,
  connectedLogin,
  useDirectMode,
}: AddRepoModalProps) {
  const [tab, setTab] = useState<ModalTab>('single');
  const [singleInput, setSingleInput] = useState('');
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);

  const [usernameInput, setUsernameInput] = useState('');
  const [importRepos, setImportRepos] = useState<GitHubRepoSummary[]>([]);
  const [importFilter, setImportFilter] = useState('');
  const [selectedFullNames, setSelectedFullNames] = useState<Set<string>>(new Set());
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [track, setTrack] = useState<RepoTrack>(defaultTrack);
  useEffect(() => {
    if (open) setTrack(defaultTrack);
  }, [open, defaultTrack]);
  useEffect(() => {
    if (!open || !initialInput) return;
    setTab('single');
    setSingleInput(initialInput);
    setSingleError(null);
  }, [open, initialInput]);

  // Adding again with another choice extends what is tracked, so only full overlap is blocked.
  const trackedSet = new Set(
    trackedRepos
      .filter((r) => combineTracks(r.track, track) === (r.track ?? 'all'))
      .map((r) => r.fullName.toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && tab === 'import' && canLoadOwnRepos && importRepos.length === 0 && !usernameInput) {
      void handleLoadOwnRepos();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, canLoadOwnRepos]);

  if (!open) return null;

  const handleAddSingle = async (rawValue?: string) => {
    const value = rawValue ?? singleInput;
    const parsed = parseGitHubRepoInput(value);
    if (!parsed) {
      setSingleError('Podaj poprawny format: właściciel/repozytorium lub pełny link GitHub.');
      return;
    }

    const normalized = `${parsed.owner}/${parsed.repo}`.toLowerCase();
    if (trackedSet.has(normalized)) {
      setSingleError(`Repozytorium ${parsed.owner}/${parsed.repo} jest już na liście.`);
      return;
    }

    setSingleLoading(true);
    setSingleError(null);
    try {
      let verifiedRepo: GitHubRepoSummary | null = null;
      let backendError: string | null = null;
      let shouldFallbackDirect = useDirectMode;

      if (!useDirectMode) {
        try {
          const resp = await fetch(
            apiUrl(
              `/api/github/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
            ),
            { credentials: 'include' },
          );
          const contentType = resp.headers.get('content-type') || '';
          if (!contentType.toLowerCase().includes('application/json')) {
            shouldFallbackDirect = true;
          } else {
            const data = (await resp.json()) as { repo?: GitHubRepoSummary; error?: string };
            if (resp.ok && data.repo) {
              verifiedRepo = data.repo;
            } else {
              backendError = data.error || 'Nie udało się zweryfikować repozytorium.';
            }
          }
        } catch {
          shouldFallbackDirect = true;
        }
      }

      if (shouldFallbackDirect) {
        const direct = await fetchPublicRepoDirect(parsed.owner, parsed.repo);
        if (direct.ok) {
          verifiedRepo = direct.repo;
        } else {
          backendError = direct.error;
        }
      }

      if (!verifiedRepo) {
        setSingleError(backendError || 'Nie udało się zweryfikować repozytorium.');
        return;
      }

      onAddRepos([
        {
          fullName: verifiedRepo.full_name,
          owner: verifiedRepo.owner,
          name: verifiedRepo.name,
          description: verifiedRepo.description,
          private: verifiedRepo.private,
          htmlUrl: verifiedRepo.html_url,
          addedAt: new Date().toISOString(),
          track,
        },
      ]);
      setSingleInput('');
      onClose();
    } catch {
      setSingleError('Błąd połączenia z GitHub API. Spróbuj ponownie.');
    } finally {
      setSingleLoading(false);
    }
  };

  const handleLoadOwnRepos = async () => {
    setImportLoading(true);
    setImportError(null);
    setSelectedFullNames(new Set());
    try {
      if (useDirectMode) {
        const direct = await fetchMyReposDirect();
        if (!direct.ok) {
          setImportError(direct.error);
          return;
        }
        setImportRepos(direct.repos);
        return;
      }

      const resp = await fetch(apiUrl('/api/github/my-repos'), { credentials: 'include' });
      const data = (await resp.json()) as { repos?: GitHubRepoSummary[]; error?: string };
      if (!resp.ok || !data.repos) {
        setImportError(data.error || 'Nie udało się pobrać repozytoriów z konta GitHub.');
        return;
      }
      setImportRepos(data.repos);
    } catch {
      const direct = await fetchMyReposDirect();
      if (direct.ok) {
        setImportRepos(direct.repos);
      } else {
        setImportError(direct.error);
      }
    } finally {
      setImportLoading(false);
    }
  };

  const handleSearchUserRepos = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = usernameInput.trim().replace(/^@/, '');
    if (!cleaned) return;

    setImportLoading(true);
    setImportError(null);
    setSelectedFullNames(new Set());
    try {
      let reposFound: GitHubRepoSummary[] | null = null;
      let errMsg: string | null = null;
      let shouldFallbackDirect = useDirectMode;

      if (!useDirectMode) {
        try {
          const resp = await fetch(
            apiUrl(`/api/github/users/${encodeURIComponent(cleaned)}/repos`),
            {
              credentials: 'include',
            },
          );
          const contentType = resp.headers.get('content-type') || '';
          if (!contentType.toLowerCase().includes('application/json')) {
            shouldFallbackDirect = true;
          } else {
            const data = (await resp.json()) as { repos?: GitHubRepoSummary[]; error?: string };
            if (resp.ok && data.repos) {
              reposFound = data.repos;
            } else {
              errMsg = data.error || 'Nie znaleziono repozytoriów dla tej nazwy.';
            }
          }
        } catch {
          shouldFallbackDirect = true;
        }
      }

      if (shouldFallbackDirect) {
        const direct = await fetchPublicUserReposDirect(cleaned);
        if (direct.ok) {
          reposFound = direct.repos;
        } else {
          errMsg = direct.error;
        }
      }

      if (!reposFound) {
        setImportError(errMsg || 'Nie znaleziono repozytoriów dla tej nazwy.');
        setImportRepos([]);
        return;
      }
      setImportRepos(reposFound);
    } catch {
      setImportError('Błąd połączenia z GitHub API.');
    } finally {
      setImportLoading(false);
    }
  };

  const toggleSelection = (fullName: string) => {
    setSelectedFullNames((prev) => {
      const next = new Set(prev);
      if (next.has(fullName)) {
        next.delete(fullName);
      } else {
        next.add(fullName);
      }
      return next;
    });
  };

  const handleConfirmImport = () => {
    const toAdd: TrackedRepo[] = importRepos
      .filter(
        (r) => selectedFullNames.has(r.full_name) && !trackedSet.has(r.full_name.toLowerCase()),
      )
      .map((r) => ({
        fullName: r.full_name,
        owner: r.owner,
        name: r.name,
        description: r.description,
        private: r.private,
        htmlUrl: r.html_url,
        addedAt: new Date().toISOString(),
        track,
      }));

    if (toAdd.length > 0) {
      onAddRepos(toAdd);
    }
    onClose();
  };

  const filteredImportRepos = importRepos.filter((repo) => {
    if (!importFilter.trim()) return true;
    const q = importFilter.toLowerCase();
    return (
      repo.full_name.toLowerCase().includes(q) ||
      (repo.description && repo.description.toLowerCase().includes(q)) ||
      (repo.language && repo.language.toLowerCase().includes(q))
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4 landscape-compact:items-center landscape-compact:p-2"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-repo-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:max-w-2xl sm:rounded-xl sm:pb-0 landscape-compact:max-h-[94dvh] landscape-compact:rounded-xl landscape-compact:pb-0 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden landscape-compact:hidden dark:bg-zinc-700" />
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4 landscape-compact:px-4 landscape-compact:py-2.5 dark:border-zinc-800/90">
          <h2
            id="add-repo-modal-title"
            className="text-base font-semibold text-slate-900 landscape-compact:text-sm dark:text-zinc-100"
          >
            Dodaj repozytorium z GitHub
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 landscape-compact:h-8 landscape-compact:w-8 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            aria-label="Zamknij okno"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="shrink-0 border-b border-slate-200 px-6 py-3 landscape-compact:px-4 landscape-compact:py-2 dark:border-zinc-800/90">
          <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-slate-100 p-1 dark:border dark:border-zinc-800 dark:bg-black">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'single'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Pojedyncze repozytorium
            </button>
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'import'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Importuj z konta / organizacji
            </button>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
              Co śledzić
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {TRACK_OPTIONS.map((option) => (
                <label
                  key={option.id}
                  className="flex min-h-[32px] cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-zinc-300"
                >
                  <input
                    type="radio"
                    name="repo-track"
                    checked={track === option.id}
                    onChange={() => setTrack(option.id)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-6 landscape-compact:p-4">
          {tab === 'single' ? (
            <div className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAddSingle();
                }}
                className="space-y-3"
              >
                <label
                  htmlFor="repo-input"
                  className="block text-sm font-medium text-slate-700 dark:text-zinc-300"
                >
                  Nazwa lub adres URL repozytorium GitHub
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <FolderGit2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                    <input
                      id="repo-input"
                      type="text"
                      value={singleInput}
                      onChange={(e) => {
                        setSingleInput(e.target.value);
                        if (singleError) setSingleError(null);
                      }}
                      placeholder="np. właściciel/moja-apka lub https://github.com/..."
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-zinc-800 dark:bg-black dark:text-zinc-100 dark:placeholder:text-zinc-600"
                      autoFocus
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={singleLoading || !singleInput.trim()}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {singleLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>Dodaj repozytorium</span>
                  </button>
                </div>
                {singleError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {singleError}
                  </p>
                )}
              </form>

              {/* Quick public suggestions */}
              <div className="border-t border-slate-200 pt-4 dark:border-zinc-800/90">
                <p className="mb-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {track === 'releases'
                    ? 'Przykłady publicznych repozytoriów z wydaniami'
                    : 'Przykłady publicznych repozytoriów z artefaktami'}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(track === 'releases' ? SUGGESTED_RELEASE_REPOS : SUGGESTED_PUBLIC_REPOS).map(
                    (item) => {
                      const alreadyAdded = trackedSet.has(item.fullName.toLowerCase());
                      return (
                        <button
                          key={item.fullName}
                          type="button"
                          disabled={alreadyAdded || singleLoading}
                          onClick={() => void handleAddSingle(item.fullName)}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-default disabled:opacity-60 dark:border-zinc-800 dark:bg-black dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="truncate font-mono text-xs font-medium text-slate-900 dark:text-zinc-100">
                              {item.label}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400">
                              {item.hint}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs font-medium text-blue-600 dark:text-blue-400">
                            {alreadyAdded ? 'Dodano' : 'Dodaj'}
                          </span>
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <form onSubmit={handleSearchUserRepos} className="flex flex-1 gap-2">
                  <div className="relative flex-1">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                    <input
                      type="text"
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      placeholder="Nazwa użytkownika lub organizacji GitHub..."
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-zinc-800 dark:bg-black dark:text-zinc-100"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={importLoading || !usernameInput.trim()}
                    className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-100 dark:hover:bg-zinc-900"
                  >
                    Pobierz listę
                  </button>
                </form>

                {canLoadOwnRepos && (
                  <button
                    type="button"
                    onClick={() => void handleLoadOwnRepos()}
                    disabled={importLoading}
                    className="h-10 shrink-0 rounded-lg bg-slate-900 px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-black dark:hover:bg-white"
                  >
                    {connectedLogin ? `Moje (${connectedLogin})` : 'Moje repozytoria'}
                  </button>
                )}
              </div>

              {importError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {importError}
                </p>
              )}

              {importRepos.length > 0 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                  <input
                    type="text"
                    value={importFilter}
                    onChange={(e) => setImportFilter(e.target.value)}
                    placeholder="Filtruj pobrane repozytoria..."
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-black dark:text-zinc-100"
                  />
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 landscape-compact:max-h-[38dvh] dark:border-zinc-800/90">
                {importLoading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Pobieranie listy repozytoriów z GitHub...</span>
                  </div>
                ) : filteredImportRepos.length === 0 ? (
                  <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                    {importRepos.length === 0
                      ? 'Wpisz nazwę użytkownika lub organizacji GitHub, aby wczytać repozytoria do wyboru.'
                      : 'Brak repozytoriów pasujących do filtra.'}
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
                    {filteredImportRepos.map((repo) => {
                      const alreadyTracked = trackedSet.has(repo.full_name.toLowerCase());
                      const isSelected = selectedFullNames.has(repo.full_name);
                      return (
                        <li key={repo.full_name}>
                          <button
                            type="button"
                            disabled={alreadyTracked}
                            onClick={() => toggleSelection(repo.full_name)}
                            className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 disabled:cursor-default disabled:opacity-55 dark:hover:bg-zinc-900/70"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                alreadyTracked || isSelected
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white dark:border-zinc-700 dark:bg-black'
                              }`}
                            >
                              {(alreadyTracked || isSelected) && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-mono text-xs font-medium text-slate-900 dark:text-zinc-100">
                                  {repo.full_name}
                                </span>
                                {repo.private && (
                                  <Lock
                                    className="h-3 w-3 shrink-0 text-slate-400 dark:text-zinc-500"
                                    aria-label="Prywatne"
                                  />
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                                {repo.language && <span>{repo.language}</span>}
                                {repo.language && repo.pushed_at && (
                                  <span aria-hidden="true">·</span>
                                )}
                                {repo.pushed_at && (
                                  <span>Aktualizacja {formatRelativeTime(repo.pushed_at)}</span>
                                )}
                                {alreadyTracked && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Już śledzone</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-500 tabular-nums dark:text-zinc-400">
                  Zaznaczono: {selectedFullNames.size}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    disabled={selectedFullNames.size === 0}
                    onClick={handleConfirmImport}
                    className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Dodaj zaznaczone ({selectedFullNames.size})
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
