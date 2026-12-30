import { ExternalLink, LoaderCircle } from 'lucide-react';
import type { ActiveRun } from '../types/github';
import { formatRelativeTime } from '../lib/formatters';

export interface ActiveBuild extends ActiveRun {
  repoFullName: string;
}

/** Workflow runs that have not finished yet, so their files are still to come. */
export function ActiveBuildsPanel({ builds }: { builds: ActiveBuild[] }) {
  if (builds.length === 0) return null;
  return (
    <section
      aria-label="Trwające buildy"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950"
    >
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold sm:px-5 dark:border-zinc-800/90">
        Trwające buildy
      </h2>
      <ul className="divide-y divide-slate-200 dark:divide-zinc-800/90">
        {builds.map((build) => (
          <li key={build.id}>
            <a
              href={build.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:px-5 dark:hover:bg-zinc-900"
            >
              <LoaderCircle
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 ${
                  build.running
                    ? 'animate-spin text-blue-600 dark:text-blue-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{build.title}</span>
                <span className="mt-0.5 block text-xs break-words text-slate-500 dark:text-zinc-400">
                  {[build.repoFullName, build.workflow, build.branch].filter(Boolean).join(' · ')}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">
                  {build.running ? 'W trakcie, start' : 'W kolejce, dodany'}:{' '}
                  {formatRelativeTime(build.startedAt)}
                </span>
              </span>
              <ExternalLink
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500"
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
