import { useEffect, useState } from 'react';
import { HomeView } from './components/HomeView';
import { TopBar } from './components/TopBar';
import { WorkspaceView } from './components/WorkspaceView';
import { safeFetchJson } from './lib/apiClient';
import { decodeSharePayload } from './lib/exporters';
import {
  deleteSongFromLibrary,
  loadSongLibrary,
  loadThemePreference,
  saveSongToLibrary,
  saveThemePreference,
} from './lib/storage';
import type { SongTranscription } from './types/music';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [recentSongs, setRecentSongs] = useState<SongTranscription[]>(() => loadSongLibrary());
  const [activeSong, setActiveSong] = useState<SongTranscription | null>(null);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Support shareable transcription links (?share=...) and ?autostart=1
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shareParam = params.get('share');
    if (shareParam) {
      const decoded = decodeSharePayload(shareParam);
      if (decoded) {
        setActiveSong(decoded);
        const updated = saveSongToLibrary(decoded);
        setRecentSongs(updated);
      }
      return;
    }

    if (params.get('autostart') === '1') {
      safeFetchJson<{ transcription?: SongTranscription }>('/api/demos/midnight-fingerstyle/transcribe', {
        method: 'POST',
      })
        .then((data) => {
          if (data.transcription) {
            setActiveSong(data.transcription);
            setRecentSongs(saveSongToLibrary(data.transcription));
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleTranscriptionReady = (song: SongTranscription) => {
    setActiveSong(song);
    setRecentSongs(saveSongToLibrary(song));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateSong = (updated: SongTranscription) => {
    setActiveSong(updated);
    setRecentSongs(saveSongToLibrary(updated));
  };

  const handleDeleteSong = (songId: string) => {
    setRecentSongs(deleteSongFromLibrary(songId));
    if (activeSong?.id === songId) {
      setActiveSong(null);
    }
  };

  const handleScrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#111318] dark:text-slate-100 transition-colors">
      <TopBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        activeScreen={activeSong ? 'workspace' : 'home'}
        onNavigateHome={() => setActiveSong(null)}
        onScrollToSection={handleScrollToSection}
      />

      <div className="flex-1">
        {activeSong ? (
          <WorkspaceView
            song={activeSong}
            onUpdateSong={handleUpdateSong}
            onBackHome={() => setActiveSong(null)}
          />
        ) : (
          <HomeView
            recentSongs={recentSongs}
            onOpenSong={(song) => {
              setActiveSong(song);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onDeleteSong={handleDeleteSong}
            onTranscriptionReady={handleTranscriptionReady}
          />
        )}
      </div>
    </div>
  );
}
