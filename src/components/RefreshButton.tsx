import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';

/** GitHub often answers in a blink; a shorter spin would go unnoticed. */
const MIN_SPIN_MS = 800;
const DONE_MS = 1500;

interface RefreshButtonProps {
  loading: boolean;
  /** When GitHub last confirmed any of the visible data. */
  updatedAt: number;
  disabled: boolean;
  onClick: () => void;
}

/** Spins while loading and shows a tick only after fresh data really arrived. */
export function RefreshButton({ loading, updatedAt, disabled, onClick }: RefreshButtonProps) {
  const [phase, setPhase] = useState<'idle' | 'spinning' | 'done'>('idle');
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    if (loading) {
      startedAt.current ??= Date.now();
      setPhase('spinning');
      return;
    }
    if (startedAt.current === null) return;
    const started = startedAt.current;
    const succeeded = updatedAt >= started;
    let timer = window.setTimeout(
      () => {
        startedAt.current = null;
        setPhase(succeeded ? 'done' : 'idle');
        timer = window.setTimeout(() => setPhase('idle'), DONE_MS);
      },
      Math.max(0, MIN_SPIN_MS - (Date.now() - started)),
    );
    return () => window.clearTimeout(timer);
  }, [loading, updatedAt]);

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
