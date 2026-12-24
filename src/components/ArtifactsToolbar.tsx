import { FolderOpen, Search } from 'lucide-react';
import type { ArtifactFilters, SortMode } from '../lib/artifactFilters';

interface ArtifactsToolbarProps {
  filters: ArtifactFilters;
  onChange: (changes: Partial<ArtifactFilters>) => void;
  canDirectDownload: boolean;
  autoUnzip: boolean;
  folderLabel: string;
  onToggleAutoUnzip: () => void;
  onOpenSetup: () => void;
}

export function ArtifactsToolbar({
  filters,
  onChange,
  canDirectDownload,
  autoUnzip,
  folderLabel,
  onToggleAutoUnzip,
  onOpenSetup,
}: ArtifactsToolbarProps) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
          <input
            type="text"
            value={filters.searchQuery}
            onChange={(e) => onChange({ searchQuery: e.target.value })}
            placeholder="Szukaj artefaktu, apki, gałęzi..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
        </div>

        <div
          className="inline-flex max-w-full items-center overflow-x-auto rounded-lg bg-slate-200/70 p-0.5 dark:border dark:border-zinc-800 dark:bg-zinc-950"
          role="tablist"
          aria-label="Filtr statusu artefaktów"
        >
          {(
            [
              { id: 'ready', label: 'Gotowe' },
              { id: 'latest', label: 'Najnowsze' },
              { id: 'all', label: 'Wszystkie' },
              { id: 'expired', label: 'Wygasłe' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filters.statusFilter === tab.id}
              onClick={() => onChange({ statusFilter: tab.id })}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                filters.statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canDirectDownload && (
          <>
            <button
              type="button"
              role="switch"
              aria-checked={autoUnzip}
              onClick={onToggleAutoUnzip}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                autoUnzip
                  ? 'border-blue-600/40 bg-blue-600/10 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900'
              }`}
              title="Automatycznie rozpakowuj pojedyncze pliki i instalatory (APK, EXE, DMG)"
            >
              <span
                className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                  autoUnzip ? 'bg-blue-600' : 'bg-slate-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-white transition-transform ${
                    autoUnzip ? 'translate-x-3' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>Auto-unzip</span>
            </button>

            <button
              type="button"
              onClick={onOpenSetup}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
              title="Ustaw folder docelowy rozpakowywania (np. QuickShare)"
            >
              <FolderOpen className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
              <span className="max-w-[110px] truncate font-mono">{folderLabel}</span>
            </button>
          </>
        )}

        <select
          value={filters.sourceFilter}
          onChange={(e) =>
            onChange({ sourceFilter: e.target.value as ArtifactFilters['sourceFilter'] })
          }
          aria-label="Filtruj według źródła"
          className="h-9 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          <option value="all">Artefakty i wydania</option>
          <option value="actions">Tylko GitHub Actions</option>
          <option value="release">Tylko wydania (Releases)</option>
        </select>

        <select
          value={filters.platformFilter}
          onChange={(e) =>
            onChange({ platformFilter: e.target.value as ArtifactFilters['platformFilter'] })
          }
          aria-label="Filtruj według platformy"
          className="h-9 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          <option value="all">Wszystkie platformy</option>
          <option value="android">Android (APK / AAB)</option>
          <option value="ios">iOS (IPA)</option>
          <option value="windows">Windows (EXE / MSI)</option>
          <option value="macos">macOS (DMG / PKG)</option>
          <option value="linux">Linux (AppImage / DEB)</option>
          <option value="web">Web / Dist</option>
          <option value="other">Inne archiwa</option>
        </select>

        <select
          value={filters.sortMode}
          onChange={(e) => onChange({ sortMode: e.target.value as SortMode })}
          aria-label="Sortowanie"
          className="h-9 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          <option value="newest">Sortuj: Najnowsze</option>
          <option value="largest">Sortuj: Największe</option>
          <option value="expiring">Sortuj: Wygasające wkrótce</option>
          <option value="name">Sortuj: Nazwa A–Z</option>
        </select>
      </div>
    </div>
  );
}
