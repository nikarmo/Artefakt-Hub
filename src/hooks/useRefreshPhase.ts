import { useEffect, useRef, useState } from 'react';

/** GitHub often answers in a blink; a shorter spin would go unnoticed. */
const MIN_SPIN_MS = 800;
const DONE_MS = 1500;

export type RefreshPhase = 'idle' | 'spinning' | 'done';

/**
 * What to show while refreshing; "done" only after fresh data really arrived.
 * updatedAt is the time when GitHub last confirmed any of the visible data.
 */
export function useRefreshPhase(loading: boolean, updatedAt: number): RefreshPhase {
  const [phase, setPhase] = useState<RefreshPhase>('idle');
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

  return phase;
}
