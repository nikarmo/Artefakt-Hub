import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { TrackedRepo } from '../types/github';
import { ArtefaktNative, type InstalledApp } from '../lib/nativeBridge';

interface LinkAppModalProps {
  repo: TrackedRepo;
  onClose: () => void;
  /** undefined removes the link. */
  onChoose: (app: TrackedRepo['installedApp']) => void;
}

/** Android only: which installed app does this repository publish? */
export function LinkAppModal({ repo, onClose, onChoose }: LinkAppModalProps) {
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    ArtefaktNative.listApps()
      .then((result) => {
        if (active) setApps(result.apps.sort((a, b) => a.label.localeCompare(b.label, 'pl')));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const needle = query.trim().toLowerCase();
  const visible = (apps ?? []).filter((app) =>
    `${app.label} ${app.packageName}`.toLowerCase().includes(needle),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-app-title"
    >
      <div className="fixed inset-0 bg-black/75" onClick={onClose} />
      <div className="relative flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-xl border border-slate-200 bg-white sm:rounded-xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0">
            <h2 id="link-app-title" className="text-base font-semibold">
              Która to aplikacja na telefonie?
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              ArtefaktHub pokaże aktualizacje z{' '}
              <span className="font-mono break-all">{repo.fullName}</span>. Android zainstaluje je
              tylko wtedy, gdy mają ten sam podpis co obecna aplikacja.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-3">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Szukaj aplikacji..."
            aria-label="Szukaj aplikacji"
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
          />
        </div>
        <div className="min-h-32 flex-1 overflow-y-auto border-t border-slate-200 dark:border-zinc-800/90">
          {failed ? (
            <p className="p-5 text-sm">Nie udało się odczytać listy aplikacji.</p>
          ) : !apps ? (
            <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin" aria-label="Wczytywanie" />
          ) : visible.length === 0 ? (
            <p className="p-5 text-sm text-slate-500 dark:text-zinc-400">Brak takiej aplikacji.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
              {visible.map((app) => (
                <li key={app.packageName}>
                  <button
                    type="button"
                    onClick={() => onChoose({ packageName: app.packageName, label: app.label })}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-2 text-left hover:bg-slate-50 dark:hover:bg-zinc-900"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{app.label}</span>
                      <span className="block truncate font-mono text-xs text-slate-500 dark:text-zinc-400">
                        {app.packageName}
                      </span>
                    </span>
                    <span className="max-w-24 shrink-0 truncate text-xs text-slate-500 tabular-nums dark:text-zinc-400">
                      {app.versionName}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {repo.installedApp && (
          <button
            type="button"
            onClick={() => onChoose(undefined)}
            className="min-h-[48px] border-t border-slate-200 text-sm font-medium text-red-600 dark:border-zinc-800/90 dark:text-red-400"
          >
            Usuń powiązanie z „{repo.installedApp.label}”
          </button>
        )}
      </div>
    </div>
  );
}
