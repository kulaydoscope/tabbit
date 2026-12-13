import { Clock, HelpCircle } from 'lucide-react';
import type { ChordEvent } from '../types/music';
import { formatTime } from './AudioPlayerBar';
import { ChordDiagram } from './ChordDiagram';

interface ChordProgressionViewProps {
  chords: ChordEvent[];
  currentTime: number;
  onSeek: (timeSec: number) => void;
}

export function ChordProgressionView({
  chords,
  currentTime,
  onSeek,
}: ChordProgressionViewProps) {
  if (chords.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No chord changes were detected for this track yet.
        </p>
      </div>
    );
  }

  // Group chords by song section preserving chronological order
  const sections: Array<{ name: string; items: ChordEvent[] }> = [];
  for (const chord of chords) {
    const secName = chord.sectionName || 'Main';
    const last = sections[sections.length - 1];
    if (last && last.name === secName) {
      last.items.push(chord);
    } else {
      sections.push({ name: secName, items: [chord] });
    }
  }

  // Unique chords summary
  const uniqueChordNames = Array.from(new Set(chords.map((c) => c.name)));

  return (
    <section aria-label="Chord progression" className="space-y-6">
      {/* Chord Dictionary Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Chords Used ({uniqueChordNames.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Finger numbers shown inside dots
          </span>
        </div>
        <div className="flex flex-wrap gap-4">
          {uniqueChordNames.map((name) => (
            <div
              key={name}
              className="flex flex-col items-center px-3 py-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#14171F]"
            >
              <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 mb-1">
                {name}
              </span>
              <ChordDiagram chordName={name} />
            </div>
          ))}
        </div>
      </div>

      {/* Section-by-Section Timeline */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 sm:p-5 space-y-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Chord Progression Timeline
        </h3>

        <div className="space-y-5">
          {sections.map((section, sIdx) => (
            <div key={`${section.name}-${sIdx}`} className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {section.name}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {section.items.map((chord) => {
                  const isActive =
                    currentTime >= chord.startTime && currentTime < chord.endTime;

                  return (
                    <button
                      key={chord.id}
                      type="button"
                      onClick={() => onSeek(chord.startTime)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        isActive
                          ? 'border-amber-500 bg-amber-500/10 dark:bg-amber-500/15'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-[#14171F]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                          {chord.name}
                        </span>
                        {!chord.confirmed && (
                          <span
                            title={`Low confidence (${Math.round(chord.confidence * 100)}%)`}
                            className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400 font-medium"
                          >
                            <HelpCircle className="w-3 h-3" />
                            <span>?</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{formatTime(chord.startTime)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{chord.durationBeats} beats</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
