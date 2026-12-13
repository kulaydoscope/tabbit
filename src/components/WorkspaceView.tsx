import {
  ArrowLeft,
  ChevronDown,
  Download,
  FileCode2,
  FileText,
  Info,
  Music,
  Share2,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveApiAssetUrl } from '../lib/apiClient';
import {
  encodeSharePayload,
  exportToAsciiTab,
  exportToMidiBytes,
  exportToMusicXml,
  exportToPdf,
} from '../lib/exporters';
import { buildMeasuresFromNotes } from '../lib/rhythmEngine';
import { optimizeGuitarFingerings, TUNINGS } from '../lib/tabGenerator';
import { playPluckedMidiNote } from '../lib/webAudioPreview';
import type {
  GuitarTuningId,
  InstrumentPart,
  SongTranscription,
  SubdivisionView,
  TabNote,
  WorkspaceViewMode,
} from '../types/music';
import { AudioPlayerBar } from './AudioPlayerBar';
import { ChordProgressionView } from './ChordProgressionView';
import { FretboardVisualizer } from './FretboardVisualizer';
import { TabViewer } from './TabViewer';

interface WorkspaceViewProps {
  song: SongTranscription;
  onUpdateSong: (updated: SongTranscription) => void;
  onBackHome: () => void;
}

const PART_OPTIONS: Array<{ id: InstrumentPart; label: string }> = [
  { id: 'full', label: 'Full Arrangement' },
  { id: 'rhythm', label: 'Rhythm Guitar' },
  { id: 'lead', label: 'Lead Guitar' },
  { id: 'solo', label: 'Guitar Solo' },
  { id: 'bass', label: 'Bass Guitar' },
];

const TIME_SIGNATURES = [
  { label: '4/4', numerator: 4, denominator: 4 },
  { label: '3/4', numerator: 3, denominator: 4 },
  { label: '6/8', numerator: 6, denominator: 8 },
  { label: '2/4', numerator: 2, denominator: 4 },
  { label: '5/4', numerator: 5, denominator: 4 },
];

export function WorkspaceView({ song, onUpdateSong, onBackHome }: WorkspaceViewProps) {
  const [activePart, setActivePart] = useState<InstrumentPart>('full');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('combined');
  const [subdivisionView, setSubdivisionView] = useState<SubdivisionView>('8th');
  const [showSettings, setShowSettings] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showTheoryInfo, setShowTheoryInfo] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loopSectionId, setLoopSectionId] = useState<string | null>(null);

  const lastPlayedSynthNoteIdsRef = useRef<Set<string>>(new Set());

  const activeNotesList = useMemo(
    () => song.parts[activePart] ?? song.parts.full ?? [],
    [song.parts, activePart]
  );

  const measures = useMemo(
    () =>
      buildMeasuresFromNotes({
        notes: activeNotesList,
        chords: song.chords,
        sections: song.sections,
        bpm: song.bpm,
        timeSignature: song.timeSignature,
        durationSec: song.durationSec,
        subdivisionView,
      }),
    [
      activeNotesList,
      song.chords,
      song.sections,
      song.bpm,
      song.timeSignature,
      song.durationSec,
      subdivisionView,
    ]
  );

  const currentlySoundingNotes = useMemo(
    () =>
      activeNotesList.filter(
        (n) =>
          !n.isRest &&
          n.fret >= 0 &&
          currentTime >= n.timestamp - 0.03 &&
          currentTime < n.timestamp + Math.max(0.22, n.durationSec)
      ),
    [activeNotesList, currentTime]
  );

  const uncertainCount = useMemo(
    () => activeNotesList.filter((n) => !n.confirmed).length,
    [activeNotesList]
  );

  const avgConfidence = useMemo(() => {
    if (activeNotesList.length === 0) return 100;
    const sum = activeNotesList.reduce((acc, n) => acc + n.confidence, 0);
    return Math.round((sum / activeNotesList.length) * 100);
  }, [activeNotesList]);

  // Synchronized playback loop (uses <audio> when present, or timer+WebAudio synth fallback)
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = playbackRate;
      if ('preservesPitch' in audio) {
        (audio as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
      }
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!isPlaying) {
      lastPlayedSynthNoteIdsRef.current.clear();
      return;
    }

    let rafId = 0;
    let lastPerf = performance.now();
    const loopedSection = loopSectionId
      ? song.sections.find((s) => s.id === loopSectionId) ?? null
      : null;

    const tick = (now: number) => {
      const dt = ((now - lastPerf) / 1000) * playbackRate;
      lastPerf = now;

      const audio = audioRef.current;
      let nextTime = currentTime;

      if (audio && song.audioUrl) {
        nextTime = audio.currentTime;
        if (loopedSection && nextTime >= loopedSection.endTime) {
          audio.currentTime = loopedSection.startTime;
          nextTime = loopedSection.startTime;
        } else if (audio.ended || nextTime >= song.durationSec) {
          setIsPlaying(false);
          setCurrentTime(0);
          audio.currentTime = 0;
          return;
        }
        setCurrentTime(nextTime);
      } else {
        // Synth fallback timer for shared links without an audio buffer
        setCurrentTime((prev) => {
          let t = prev + dt;
          if (loopedSection && t >= loopedSection.endTime) {
            t = loopedSection.startTime;
            lastPlayedSynthNoteIdsRef.current.clear();
          } else if (t >= song.durationSec) {
            setIsPlaying(false);
            return 0;
          }
          // Trigger synth tones for newly entered notes
          for (const n of activeNotesList) {
            if (
              !n.isRest &&
              n.fret >= 0 &&
              t >= n.timestamp &&
              t - dt <= n.timestamp + 0.04 &&
              !lastPlayedSynthNoteIdsRef.current.has(n.id)
            ) {
              lastPlayedSynthNoteIdsRef.current.add(n.id);
              playPluckedMidiNote(n.midi, Math.max(0.25, n.durationSec / playbackRate));
            }
          }
          return t;
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackRate, loopSectionId, song.sections, song.durationSec, song.audioUrl, activeNotesList]);

  // Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (audio && song.audioUrl) {
      if (isPlaying) {
        audio.pause();
        setIsPlaying(false);
      } else {
        audio.playbackRate = playbackRate;
        audio.play().catch(() => {});
        setIsPlaying(true);
      }
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const handleSeek = (timeSec: number) => {
    const clamped = Math.max(0, Math.min(song.durationSec, timeSec));
    setCurrentTime(clamped);
    lastPlayedSynthNoteIdsRef.current.clear();
    if (audioRef.current && song.audioUrl) {
      audioRef.current.currentTime = clamped;
    }
  };

  const handleChangeTuningOrCapo = (nextTuningId: GuitarTuningId, nextCapo: number) => {
    const updatedParts = { ...song.parts };
    (['full', 'rhythm', 'lead', 'solo'] as InstrumentPart[]).forEach((p) => {
      updatedParts[p] = optimizeGuitarFingerings(song.parts[p] || [], nextTuningId, nextCapo, p);
    });
    onUpdateSong({
      ...song,
      tuningId: nextTuningId,
      capo: nextCapo,
      parts: updatedParts,
    });
  };

  const handleUpdateNote = (updatedNote: TabNote) => {
    const nextList = activeNotesList.map((n) => (n.id === updatedNote.id ? updatedNote : n));
    onUpdateSong({
      ...song,
      parts: {
        ...song.parts,
        [activePart]: nextList,
      },
    });
  };

  const handleAddNote = (newNote: TabNote) => {
    const nextList = [...activeNotesList, newNote].sort((a, b) => a.timestamp - b.timestamp);
    onUpdateSong({
      ...song,
      parts: {
        ...song.parts,
        [activePart]: nextList,
      },
    });
  };

  const handleDeleteNote = (noteId: string) => {
    const nextList = activeNotesList.filter((n) => n.id !== noteId);
    onUpdateSong({
      ...song,
      parts: {
        ...song.parts,
        [activePart]: nextList,
      },
    });
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const safeFileSlug =
    song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tabbit';

  const handleCopyShareLink = async () => {
    const payload = encodeSharePayload(song);
    const shareUrl = `${window.location.origin}/?share=${encodeURIComponent(payload)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      // Fallback
      window.history.replaceState(null, '', `?share=${encodeURIComponent(payload)}`);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    }
  };

  const activeTuning =
    activePart === 'bass'
      ? TUNINGS['bass-standard']
      : TUNINGS[song.tuningId === 'bass-standard' ? 'standard' : song.tuningId];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-4 space-y-4">
      {song.audioUrl && (
        <audio
          ref={audioRef}
          src={resolveApiAssetUrl(song.audioUrl)}
          preload="auto"
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Workspace Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (audioRef.current) audioRef.current.pause();
              setIsPlaying(false);
              onBackHome();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Songs</span>
          </button>

          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-50 truncate">
            {song.title}
          </h1>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">{song.artist}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{Math.round(song.bpm)} BPM</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {song.timeSignature.numerator}/{song.timeSignature.denominator}
            </span>
            <span aria-hidden="true">·</span>
            <span>Key of {song.keySignature}</span>
            <span aria-hidden="true">·</span>
            <span>{activeTuning.label}</span>
            {song.capo > 0 && activePart !== 'bass' && (
              <>
                <span aria-hidden="true">·</span>
                <span>Capo {song.capo}</span>
              </>
            )}
          </div>
        </div>

        {/* Workspace Secondary Controls: Settings + Export */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            aria-expanded={showSettings}
            className={`h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSettings
                ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#191C24] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Tuning &amp; Grid</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((e) => !e)}
              aria-expanded={showExportMenu}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {showExportMenu && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#191C24] shadow-lg py-1.5 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    exportToPdf(song, activePart, subdivisionView);
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Export PDF Tab Sheet</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const txt = exportToAsciiTab(song, activePart, subdivisionView);
                    triggerDownload(
                      new Blob([txt], { type: 'text/plain;charset=utf-8' }),
                      `${safeFileSlug}-${activePart}.txt`
                    );
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Export Plain-Text Tab (.txt)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const bytes = exportToMidiBytes(song, activePart);
                    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
                    triggerDownload(
                      new Blob([buffer], { type: 'audio/midi' }),
                      `${safeFileSlug}-${activePart}.mid`
                    );
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <Music className="w-3.5 h-3.5 text-slate-400" />
                  <span>Export MIDI (.mid)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const xml = exportToMusicXml(song, activePart);
                    triggerDownload(
                      new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }),
                      `${safeFileSlug}-${activePart}.musicxml`
                    );
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>Guitar Pro / MusicXML</span>
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleCopyShareLink();
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>{shareCopied ? 'Link Copied!' : 'Copy Shareable Link'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Settings Drawer (Progressive Disclosure) */}
      {showSettings && (
        <section
          aria-label="Tuning, capo, and rhythmic settings"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Guitar Tuning
            </span>
            <select
              value={song.tuningId === 'bass-standard' ? 'standard' : song.tuningId}
              disabled={activePart === 'bass'}
              onChange={(e) =>
                handleChangeTuningOrCapo(e.target.value as GuitarTuningId, song.capo)
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {Object.values(TUNINGS)
                .filter((t) => t.instrument === 'guitar')
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Capo Position
            </span>
            <select
              value={song.capo}
              disabled={activePart === 'bass'}
              onChange={(e) => handleChangeTuningOrCapo(song.tuningId, Number(e.target.value))}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {Array.from({ length: 10 }).map((_, i) => (
                <option key={i} value={i}>
                  {i === 0 ? 'No Capo (Open)' : `Capo Fret ${i}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Subdivision Display
            </span>
            <select
              value={subdivisionView}
              onChange={(e) => setSubdivisionView(e.target.value as SubdivisionView)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              <option value="8th">Eighth Notes (1 &amp; 2 &amp; 3 &amp; 4 &amp;)</option>
              <option value="16th">Sixteenth Notes (1 e &amp; a 2 e &amp; a)</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Tempo (BPM)
              </span>
              <input
                type="number"
                min={40}
                max={240}
                value={Math.round(song.bpm)}
                onChange={(e) => {
                  const nextBpm = Math.max(40, Math.min(240, Number(e.target.value) || 120));
                  onUpdateSong({ ...song, bpm: nextBpm });
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Time Sig
              </span>
              <select
                value={`${song.timeSignature.numerator}/${song.timeSignature.denominator}`}
                onChange={(e) => {
                  const found = TIME_SIGNATURES.find((t) => t.label === e.target.value);
                  if (found) {
                    onUpdateSong({
                      ...song,
                      timeSignature: {
                        numerator: found.numerator,
                        denominator: found.denominator,
                      },
                    });
                  }
                }}
                className="w-full h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-xs font-mono text-slate-900 dark:text-slate-100"
              >
                {TIME_SIGNATURES.map((ts) => (
                  <option key={ts.label} value={ts.label}>
                    {ts.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      )}

      {/* Synchronized Audio Player */}
      <AudioPlayerBar
        isPlaying={isPlaying}
        currentTime={currentTime}
        durationSec={song.durationSec}
        playbackRate={playbackRate}
        loopSectionId={loopSectionId}
        sections={song.sections}
        hasAudio={Boolean(song.audioUrl)}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onChangeSpeed={setPlaybackRate}
        onToggleLoopSection={setLoopSectionId}
      />

      {/* Instrument Part & View Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Instrument Part Selector */}
        <div
          role="tablist"
          aria-label="Instrument part"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
        >
          {PART_OPTIONS.map((opt) => {
            const active = activePart === opt.id;
            const count = (song.parts[opt.id] ?? []).length;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActivePart(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#191C24] text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
                <span className="ml-1.5 font-mono text-[10px] opacity-65 tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* View Mode Switcher */}
        <div
          role="tablist"
          aria-label="Workspace view mode"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
        >
          {(
            [
              { id: 'tabs', label: 'Guitar Tabs' },
              { id: 'chords', label: 'Chords' },
              { id: 'combined', label: 'Combined' },
            ] as Array<{ id: WorkspaceViewMode; label: string }>
          ).map((vm) => {
            const active = viewMode === vm.id;
            return (
              <button
                key={vm.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(vm.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#191C24] text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {vm.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Synchronized Fretboard (in Tabs & Combined views) */}
      {viewMode !== 'chords' && (
        <FretboardVisualizer
          tuningId={song.tuningId}
          capo={song.capo}
          part={activePart}
          activeNotes={currentlySoundingNotes}
        />
      )}

      {/* Primary Content Area */}
      {viewMode === 'tabs' && (
        <TabViewer
          measures={measures}
          tuningId={song.tuningId}
          capo={song.capo}
          part={activePart}
          currentTime={currentTime}
          isPlaying={isPlaying}
          onSeek={handleSeek}
          onUpdateNote={handleUpdateNote}
          onAddNote={handleAddNote}
          onDeleteNote={handleDeleteNote}
        />
      )}

      {viewMode === 'chords' && (
        <ChordProgressionView
          chords={song.chords}
          currentTime={currentTime}
          onSeek={handleSeek}
        />
      )}

      {viewMode === 'combined' && (
        <div className="space-y-6">
          <TabViewer
            measures={measures}
            tuningId={song.tuningId}
            capo={song.capo}
            part={activePart}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onSeek={handleSeek}
            onUpdateNote={handleUpdateNote}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
          />
          <ChordProgressionView
            chords={song.chords}
            currentTime={currentTime}
            onSeek={handleSeek}
          />
        </div>
      )}

      {/* Optional Advanced Music Theory & Confidence Disclosure */}
      <div className="pt-2">
        <button
          type="button"
          onClick={() => setShowTheoryInfo((v) => !v)}
          aria-expanded={showTheoryInfo}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
        >
          <Info className="w-3.5 h-3.5" />
          <span>{showTheoryInfo ? 'Hide transcription notes & confidence details' : 'Show transcription notes & confidence details'}</span>
        </button>

        {showTheoryInfo && (
          <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Analysis Engine</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {song.analysisSource === 'gemini-ai'
                  ? 'Gemini AI + DSP Rhythm Alignment'
                  : song.analysisSource === 'dsp-local'
                    ? 'Local DSP (Onset + YIN + Chromagram)'
                    : 'Studio Karplus-Strong Reference'}
              </p>
              {song.analysisSummary && (
                <p className="text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {song.analysisSummary}
                </p>
              )}
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Confidence &amp; Review</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {avgConfidence}% average confidence · {uncertainCount} uncertain notes
              </p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                Notes below 70% confidence are marked with dashed amber outlines for manual review.
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Tempo Changes</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {song.tempoChanges.length > 0
                  ? song.tempoChanges.map((tc) => `${tc.bpm} BPM @ ${tc.timestamp}s`).join(', ')
                  : `Steady ${Math.round(song.bpm)} BPM`}
              </p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
