import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapsibleSectionProps {
  title: string;
  hint?: string;
  children: ReactNode;
}

export function CollapsibleSection({ title, hint, children }: CollapsibleSectionProps) {
  return (
    <details className="group rounded-xl border border-slate-200 bg-white dark:border-zinc-800/90 dark:bg-zinc-950">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3 focus-visible:outline-2 focus-visible:outline-blue-600 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {title}
          </span>
          {hint && (
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">{hint}</span>
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180 dark:text-zinc-400" />
      </summary>
      <div className="border-t border-slate-200 px-5 py-5 sm:px-6 dark:border-zinc-800/90">
        {children}
      </div>
    </details>
  );
}
