import { CircleX, ExternalLink, LoaderCircle } from 'lucide-react';
import type { BuildRun } from '../types/github';
import { formatRelativeTime } from '../lib/formatters';

export interface RepoBuild extends BuildRun {
  repoFullName: string;
}

const STATE_LABELS: Record<BuildRun['state'], string> = {
  queued: 'W kolejce, dodany',
  running: 'W trakcie, start',
  failed: 'Nieudany',
};

/** Workflow runs whose files are still to come, or will not come because the run failed. */
export function BuildsPanel({ builds }: { builds: RepoBuild[] }) {
  if (builds.length === 0) return null;
  const failedCount = builds.filter((build) => build.state === 'failed').length;
  const heading =
    failedCount === 0
      ? 'Trwające buildy'
      : failedCount === builds.length
        ? 'Nieudane buildy'
        : 'Trwające i nieudane buildy';
  return (
    <section
      aria-label="Buildy"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950"
    >
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold sm:px-5 dark:border-zinc-800/90">
        {heading}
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
              {build.state === 'failed' ? (
                <CircleX
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                />
              ) : (
                <LoaderCircle
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 ${
                    build.state === 'running'
                      ? 'animate-spin text-blue-600 dark:text-blue-400'
                      : 'text-slate-400 dark:text-zinc-500'
                  }`}
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{build.title}</span>
                <span className="mt-0.5 block text-xs break-words text-slate-500 dark:text-zinc-400">
                  {[build.repoFullName, build.workflow, build.branch].filter(Boolean).join(' · ')}
                </span>
                <span
                  className={`mt-0.5 block text-xs ${
                    build.state === 'failed'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {STATE_LABELS[build.state]}: {formatRelativeTime(build.since)}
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
