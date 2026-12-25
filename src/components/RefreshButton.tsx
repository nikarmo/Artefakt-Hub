import { Check, RefreshCw } from 'lucide-react';
import type { RefreshPhase } from '../hooks/useRefreshPhase';

interface RefreshButtonProps {
  loading: boolean;
  phase: RefreshPhase;
  disabled: boolean;
  onClick: () => void;
}

export function RefreshButton({ loading, phase, disabled, onClick }: RefreshButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border bg-white px-2.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-slate-50 sm:px-3 dark:bg-zinc-950 dark:hover:bg-zinc-900 ${
        disabled ? 'opacity-50' : ''
      } ${
        phase === 'spinning'
          ? 'border-blue-400 text-blue-600 dark:border-blue-700 dark:text-blue-400'
          : phase === 'done'
            ? 'border-emerald-400 text-emerald-700 dark:border-emerald-700 dark:text-emerald-400'
            : 'border-slate-200 text-slate-700 dark:border-zinc-800 dark:text-zinc-200'
      }`}
      title="Odśwież listę plików z GitHub"
      aria-label="Odśwież listę"
    >
      {phase === 'done' ? (
        <Check className="h-4 w-4" />
      ) : (
        <RefreshCw className={`h-4 w-4 ${phase === 'spinning' ? 'animate-spin' : ''}`} />
      )}
      <span className="hidden sm:inline">{phase === 'done' ? 'Odświeżono' : 'Odśwież'}</span>
    </button>
  );
}
