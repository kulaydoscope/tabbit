import { APP_CONFIG } from '../config/app';
import type { SongTranscription } from '../types/music';

export function loadSongLibrary(): SongTranscription[] {
  try {
    const raw = localStorage.getItem(APP_CONFIG.storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SongTranscription[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSongToLibrary(song: SongTranscription): SongTranscription[] {
  const existing = loadSongLibrary();
  const filtered = existing.filter((s) => s.id !== song.id);
  const updated = [{ ...song, updatedAt: Date.now() }, ...filtered].slice(
    0,
    APP_CONFIG.maxRecentSongs
  );
  try {
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors cleanly
  }
  return updated;
}

export function deleteSongFromLibrary(songId: string): SongTranscription[] {
  const existing = loadSongLibrary();
  const updated = existing.filter((s) => s.id !== songId);
  try {
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(APP_CONFIG.themeStorageKey);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(APP_CONFIG.themeStorageKey, theme);
  } catch {
    // Ignore
  }
}
