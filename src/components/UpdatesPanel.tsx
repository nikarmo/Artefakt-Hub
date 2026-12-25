import { Download, List } from 'lucide-react';
import type { ArtifactItem } from '../types/github';
import { versionLabel, type AppUpdate } from '../lib/appUpdates';
import { formatRelativeTime } from '../lib/formatters';

interface UpdatesPanelProps {
  updates: AppUpdate[];
  onShowFiles: (artifact: ArtifactItem) => void;
  onInstall: (artifact: ArtifactItem) => Promise<void>;
}

export function UpdatesPanel({ updates, onInstall, onShowFiles }: UpdatesPanelProps) {
  if (updates.length === 0) return null;
  return (
    <section
      aria-label="Dostępne aktualizacje"
      className="overflow-hidden rounded-xl border border-blue-200 bg-white dark:border-blue-900/60 dark:bg-zinc-950"
    >
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold sm:px-5 dark:border-zinc-800/90">
        Dostępne aktualizacje
      </h2>
      <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
        {updates.map(({ packageName, installedVersion, artifact, needsChoice }) => (
          <li
            key={packageName}
            className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{artifact.repo}</div>
              <div className="mt-0.5 text-sm break-words tabular-nums">
                {installedVersion || 'starszy build'} →{' '}
                <span className="font-semibold">{versionLabel(artifact)}</span>
              </div>
              <div className="mt-0.5 text-xs break-words text-slate-500 dark:text-zinc-400">
                {artifact.headBranch ? `Gałąź ${artifact.headBranch} · ` : ''}
                {formatRelativeTime(artifact.createdAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (needsChoice ? onShowFiles(artifact) : void onInstall(artifact))}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
            >
              {needsChoice ? <List className="h-4 w-4" /> : <Download className="h-4 w-4" />}
              <span>{needsChoice ? 'Wybierz plik' : 'Aktualizuj'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
