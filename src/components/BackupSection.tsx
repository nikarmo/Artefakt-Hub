import { useRef } from 'react';
import { Download, Share2, Upload } from 'lucide-react';

interface BackupSectionProps {
  canShare: boolean;
  onSave: () => Promise<void>;
  onShare: () => Promise<void>;
  onRestore: (file: File) => Promise<void>;
}

const buttonClass =
  'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900';

export function BackupSection({ canShare, onSave, onShare, onRestore }: BackupSectionProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
      <h2 className="text-base font-semibold">Kopia zapasowa</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
        Plik zawiera listę repozytoriów (także nazwy prywatnych), powiązane aplikacje i ustawienia
        pobierania. Nie ma w nim logowania do GitHub.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={buttonClass} onClick={() => void onSave()}>
          <Download className="h-4 w-4" />
          Zapisz kopię
        </button>
        {canShare && (
          <button type="button" className={buttonClass} onClick={() => void onShare()}>
            <Share2 className="h-4 w-4" />
            Udostępnij
          </button>
        )}
        <button type="button" className={buttonClass} onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" />
          Wczytaj kopię
        </button>
      </div>
      {/* No "accept": Android greys out JSON files whose type it does not know. */}
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="Plik kopii zapasowej"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void onRestore(file);
        }}
      />
    </section>
  );
}
