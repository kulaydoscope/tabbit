import { Pause, Play, Repeat, RotateCcw, RotateCw } from 'lucide-react';
import type { SongSection } from '../types/music';

interface AudioPlayerBarProps {
  isPlaying: boolean;
  currentTime: number;
  durationSec: number;
  playbackRate: number;
  loopSectionId: string | null;
  sections: SongSection[];
  hasAudio: boolean;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onChangeSpeed: (rate: number) => void;
  onToggleLoopSection: (sectionId: string | null) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25];

export function formatTime(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function AudioPlayerBar({
  isPlaying,
  currentTime,
  durationSec,
  playbackRate,
  loopSectionId,
  sections,
  hasAudio,
  onTogglePlay,
  onSeek,
  onChangeSpeed,
  onToggleLoopSection,
}: AudioPlayerBarProps) {
  const safeDuration = Math.max(1, durationSec);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  const activeSection = sections.find(
    (s) => currentTime >= s.startTime && currentTime < s.endTime
  );
  const loopedSection = loopSectionId
    ? sections.find((s) => s.id === loopSectionId) ?? null
    : null;

  return (
    <section
      aria-label="Audio playback controls"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Transport Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSeek(Math.max(0, currentTime - 5))}
            aria-label="Rewind 5 seconds"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play song and tabs'}
            className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSeek(Math.min(safeDuration, currentTime + 5))}
            aria-label="Forward 5 seconds"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <div className="ml-2 font-mono text-xs sm:text-sm text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
            <span>{formatTime(currentTime)}</span>
            <span className="text-slate-400 dark:text-slate-500 mx-1">/</span>
            <span className="text-slate-500 dark:text-slate-400">{formatTime(safeDuration)}</span>
          </div>
        </div>

        {/* Speed & Section Loop Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Playback speed"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70"
          >
            {SPEEDS.map((rate) => {
              const active = Math.abs(playbackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onChangeSpeed(rate)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {rate}x
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              if (loopSectionId) {
                onToggleLoopSection(null);
              } else if (activeSection) {
                onToggleLoopSection(activeSection.id);
              } else if (sections[0]) {
                onToggleLoopSection(sections[0].id);
              }
            }}
            aria-pressed={Boolean(loopSectionId)}
            className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              loopSectionId
                ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>
              {loopedSection ? `Looping: ${loopedSection.name}` : 'Loop Section'}
            </span>
          </button>
        </div>
      </div>

      {/* Interactive Timeline Scrubber */}
      <div className="space-y-2">
        <div className="relative h-6 flex items-center">
          <div className="relative w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            {/* Loop Region Highlight */}
            {loopedSection && (
              <div
                className="absolute top-0 bottom-0 bg-amber-500/30 dark:bg-amber-400/25"
                style={{
                  left: `${(loopedSection.startTime / safeDuration) * 100}%`,
                  width: `${Math.max(
                    2,
                    ((loopedSection.endTime - loopedSection.startTime) / safeDuration) * 100
                  )}%`,
                }}
              />
            )}
            {/* Playhead Fill */}
            <div
              className="absolute top-0 bottom-0 left-0 bg-amber-600 dark:bg-amber-500 transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.05}
            value={Math.min(safeDuration, currentTime)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Seek audio timeline"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        {/* Clickable Song Sections */}
        {sections.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Sections:</span>
            {sections.map((sec) => {
              const isCurrent = activeSection?.id === sec.id;
              const isLooped = loopSectionId === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => onSeek(sec.startTime)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isCurrent
                      ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                      : isLooped
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                        : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {sec.name}
                  <span className="ml-1.5 font-mono text-[10px] opacity-75">
                    {formatTime(sec.startTime)}
                  </span>
                </button>
              );
            })}
            {!hasAudio && (
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
                Synth preview mode (no audio file attached)
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
