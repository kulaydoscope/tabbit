import { Moon, Plus, Sun } from 'lucide-react';
import { APP_CONFIG } from '../config/app';

interface TopBarProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activeScreen: 'home' | 'workspace';
  onNavigateHome: () => void;
  onScrollToSection: (sectionId: string) => void;
}

export function TopBar({
  theme,
  onToggleTheme,
  activeScreen,
  onNavigateHome,
  onScrollToSection,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#111318]/95 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line wordmark */}
        <button
          type="button"
          onClick={onNavigateHome}
          className="flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md px-1"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-amber-600 dark:text-amber-500 shrink-0"
          >
            <path
              d="M12 2.5C7.2 2.5 4 5.9 4 10.2c0 4.8 4.4 9.6 8 11.3 3.6-1.7 8-6.5 8-11.3 0-4.3-3.2-7.7-8-7.7Z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path d="M8.5 9.5h7M8.5 13h7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
          <span>{APP_CONFIG.name}</span>
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <button
            type="button"
            onClick={() => {
              onNavigateHome();
              setTimeout(() => onScrollToSection('transcribe-input'), 50);
            }}
            className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeScreen === 'home' ? 'text-slate-900 dark:text-white' : ''
            }`}
          >
            Transcribe
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigateHome();
              setTimeout(() => onScrollToSection('studio-samples'), 50);
            }}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Studio Samples
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigateHome();
              setTimeout(() => onScrollToSection('recent-songs'), 50);
            }}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Saved Library
          </button>
        </nav>

        {/* Zone 3: Theme toggle + Primary action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Song</span>
          </button>
        </div>
      </div>
    </header>
  );
}
