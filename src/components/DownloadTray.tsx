import { X } from 'lucide-react';
import type { ActiveDownload } from '../hooks/useDownloads';
import { formatBytes } from '../lib/formatters';

interface DownloadTrayProps {
  downloads: ActiveDownload[];
  onCancel: (key: string) => void;
}

export function DownloadTray({ downloads, onCancel }: DownloadTrayProps) {
  return downloads.map(({ key, name, received, total }) => {
    const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
    return (
      <div
        key={key}
        className="pointer-events-auto w-full max-w-sm rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
              {name}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-zinc-400">
              {percent === null
                ? formatBytes(received)
                : `${percent}% · ${formatBytes(received)} z ${formatBytes(total)}`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onCancel(key)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
            aria-label={`Anuluj pobieranie ${name}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          role="progressbar"
          aria-label={`Pobieranie ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="mt-2 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
        >
          <div
            className={`h-full rounded-full bg-blue-600 ${percent === null ? 'w-1/3 animate-pulse' : ''}`}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      </div>
    );
  });
}
