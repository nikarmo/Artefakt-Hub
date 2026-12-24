import { FolderGit2, Layers, Plus, Settings2, Tag, type LucideIcon } from 'lucide-react';

export type ActiveSection = 'artifacts' | 'releases' | 'apps' | 'setup';

interface MobileNavigationProps {
  activeSection: ActiveSection;
  onNavigate: (section: ActiveSection) => void;
  onAddRepo: () => void;
}

const ITEMS: Array<{ section: ActiveSection | null; label: string; icon: LucideIcon }> = [
  { section: 'artifacts', label: 'Artefakty', icon: Layers },
  { section: 'releases', label: 'Wydania', icon: Tag },
  { section: 'apps', label: 'Aplikacje', icon: FolderGit2 },
  { section: null, label: 'Dodaj', icon: Plus },
  { section: 'setup', label: 'Ustawienia', icon: Settings2 },
];

/** Left rail for phones in landscape, where vertical space is scarce. */
export function LandscapeRail({ activeSection, onNavigate, onAddRepo }: MobileNavigationProps) {
  return (
    <nav
      aria-label="Nawigacja horyzontalna"
      className="sticky top-0 z-30 hidden h-dvh w-[68px] shrink-0 flex-col items-center justify-center gap-1 border-r border-slate-200 bg-white/95 py-2 pl-[env(safe-area-inset-left)] backdrop-blur-md landscape-compact:flex lg:hidden dark:border-zinc-800/90 dark:bg-zinc-950/95"
    >
      {ITEMS.map(({ section, label, icon: Icon }) => (
        <button
          key={label}
          type="button"
          onClick={() => (section ? onNavigate(section) : onAddRepo())}
          aria-current={activeSection === section ? 'page' : undefined}
          className={`flex min-h-[48px] w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
            activeSection === section
              ? 'bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
              : 'text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
          }`}
        >
          <Icon className="h-5 w-5" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

/** Bottom tab bar for phones in portrait and small tablets. */
export function BottomTabBar({ activeSection, onNavigate, onAddRepo }: MobileNavigationProps) {
  return (
    <nav
      aria-label="Nawigacja mobilna"
      className="fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md landscape-compact:hidden lg:hidden dark:border-zinc-800/90 dark:bg-black/95"
    >
      <div className="grid h-14 grid-cols-5 items-center">
        {ITEMS.map(({ section, label, icon: Icon }) => (
          <button
            key={label}
            type="button"
            onClick={() => (section ? onNavigate(section) : onAddRepo())}
            aria-current={activeSection === section ? 'page' : undefined}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeSection === section
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-zinc-500'
            }`}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
