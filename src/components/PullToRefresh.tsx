import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';

/** Finger movement that decides between pulling, scrolling and swiping sideways. */
const SLOP = 10;
const RESISTANCE = 0.5;
const TRIGGER = 64;
const MAX_PULL = 96;

interface PullToRefreshProps {
  enabled: boolean;
  loading: boolean;
  onRefresh: () => void;
}

/** Pulling the page down from its very top refreshes the list; the top bar shows the progress. */
export function PullToRefresh({ enabled, loading, onRefresh }: PullToRefreshProps) {
  const [distance, setDistance] = useState(0);
  const refreshRef = useRef(onRefresh);
  const busy = useRef(false);
  useEffect(() => {
    refreshRef.current = onRefresh;
    busy.current = loading;
  });

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let pulled = 0;

    const reset = () => {
      start = null;
      pulling = false;
      pulled = 0;
      setDistance(0);
    };
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      if (window.scrollY > 0 || busy.current) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        if (dy <= Math.abs(dx) || window.scrollY > 0) {
          start = null;
          return;
        }
        pulling = true;
      }
      // The page must not scroll or stretch together with the indicator.
      if (event.cancelable) event.preventDefault();
      pulled = Math.min(MAX_PULL, Math.max(0, (dy - SLOP) * RESISTANCE));
      setDistance(pulled);
    };
    const onEnd = () => {
      if (pulling && pulled >= TRIGGER) refreshRef.current();
      reset();
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', reset);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', reset);
      setDistance(0);
    };
  }, [enabled]);

  const ready = distance >= TRIGGER;

  return (
    <div
      aria-hidden="true"
      data-testid="pull-indicator"
      className="pointer-events-none sticky top-12 z-20 h-0 lg:top-14"
    >
      <div
        className={`mx-auto flex h-10 w-10 items-center justify-center rounded-full border bg-white shadow-md dark:bg-zinc-900 ${
          distance > 0 ? '' : 'transition-all duration-200'
        } ${
          ready
            ? 'border-blue-400 text-blue-600 dark:border-blue-700 dark:text-blue-400'
            : 'border-slate-200 text-slate-500 dark:border-zinc-700 dark:text-zinc-400'
        }`}
        style={{
          transform: `translateY(${distance - 44}px)`,
          opacity: Math.min(1, distance / 40),
        }}
      >
        <ArrowDown
          className={`h-5 w-5 transition-transform duration-200 ${ready ? 'rotate-180' : ''}`}
        />
      </div>
    </div>
  );
}
