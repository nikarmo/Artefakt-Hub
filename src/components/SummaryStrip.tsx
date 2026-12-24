import { formatBytes, formatRelativeTime } from '../lib/formatters';

export interface SummaryStats {
  reposCount: number;
  readyCount: number;
  totalBytes: number;
  latestTimestamp: string | null;
}

export function SummaryStrip({ stats }: { stats: SummaryStats }) {
  return (
    <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 landscape-compact:grid-cols-4 landscape-compact:divide-y-0 dark:divide-zinc-800/90 dark:border-zinc-800/90 dark:bg-zinc-950">
      <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
        <div className="text-xs text-slate-500 dark:text-zinc-400">Śledzone aplikacje</div>
        <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
          {stats.reposCount}
        </div>
      </div>
      <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
        <div className="text-xs text-slate-500 dark:text-zinc-400">Gotowe artefakty</div>
        <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
          {stats.readyCount}
        </div>
      </div>
      <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
        <div className="text-xs text-slate-500 dark:text-zinc-400">Łączny rozmiar paczek</div>
        <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-base dark:text-zinc-100">
          {formatBytes(stats.totalBytes)}
        </div>
      </div>
      <div className="px-4 py-3.5 sm:px-5 sm:py-4 landscape-compact:px-3.5 landscape-compact:py-2.5">
        <div className="text-xs text-slate-500 dark:text-zinc-400">Ostatnia kompilacja</div>
        <div className="mt-1 text-base font-semibold text-slate-900 tabular-nums landscape-compact:mt-0.5 landscape-compact:text-sm dark:text-zinc-100">
          {stats.latestTimestamp ? formatRelativeTime(stats.latestTimestamp) : '—'}
        </div>
      </div>
    </div>
  );
}
