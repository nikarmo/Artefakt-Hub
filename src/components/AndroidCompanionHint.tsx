import { Smartphone } from 'lucide-react';

interface AndroidCompanionHintProps {
  companionName: string;
  alreadyTracked: boolean;
  onOpen: () => void;
}

export function AndroidCompanionHint({
  companionName,
  alreadyTracked,
  onOpen,
}: AndroidCompanionHintProps) {
  return (
    <section
      aria-label="Wersja na Androida"
      className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-blue-900/60 dark:bg-zinc-950"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Wersja na Androida jest w innym repozytorium</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            Tutaj nie ma APK, ale ten sam autor udostępnia go w{' '}
            <span className="font-mono break-all">{companionName}</span>.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="min-h-[44px] shrink-0 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700"
      >
        {alreadyTracked ? 'Pokaż wydania' : 'Dodaj i pokaż'}
      </button>
    </section>
  );
}
