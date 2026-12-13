import { TUNINGS } from '../lib/tabGenerator';
import { playPluckedMidiNote } from '../lib/webAudioPreview';
import type { GuitarTuningId, InstrumentPart, TabNote } from '../types/music';

interface FretboardVisualizerProps {
  tuningId: GuitarTuningId;
  capo: number;
  part: InstrumentPart;
  activeNotes: TabNote[];
}

const FRET_COUNT = 15;
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15]);

export function FretboardVisualizer({
  tuningId,
  capo,
  part,
  activeNotes,
}: FretboardVisualizerProps) {
  const effectiveTuningId: GuitarTuningId =
    part === 'bass' ? 'bass-standard' : tuningId === 'bass-standard' ? 'standard' : tuningId;
  const tuning = TUNINGS[effectiveTuningId];
  const stringCount = tuning.openMidi.length;
  const effectiveCapo = tuning.instrument === 'bass' ? 0 : capo;

  const width = 920;
  const rowGap = 19;
  const padTop = 18;
  const padBottom = 18;
  const padLeft = 42;
  const padRight = 18;
  const height = padTop + (stringCount - 1) * rowGap + padBottom;
  const neckWidth = width - padLeft - padRight;
  const nutX = padLeft + 34;
  const fretSpan = (neckWidth - 34) / FRET_COUNT;

  return (
    <section
      aria-label="Synchronized guitar fretboard"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] px-4 py-3"
    >
      <div className="flex items-center justify-between gap-4 mb-1.5">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-100">Live Fretboard</span>
          <span aria-hidden="true">·</span>
          <span>{tuning.label}</span>
          {effectiveCapo > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                Capo {effectiveCapo}
              </span>
            </>
          )}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
          Click any fret to audition note
        </span>
      </div>

      <div className="overflow-x-auto tab-scrollbar">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[680px] select-none"
          role="img"
          aria-label="Guitar fretboard showing currently active notes"
        >
          {/* Fretboard Wood Surface */}
          <rect
            x={nutX}
            y={padTop - 10}
            width={width - padRight - nutX}
            height={(stringCount - 1) * rowGap + 20}
            rx={4}
            className="fill-slate-100 dark:fill-[#14161D] stroke-slate-200 dark:stroke-slate-800"
            strokeWidth={1}
          />

          {/* Nut */}
          <line
            x1={nutX}
            y1={padTop - 10}
            x2={nutX}
            y2={padTop + (stringCount - 1) * rowGap + 10}
            strokeWidth={4}
            className="stroke-slate-700 dark:stroke-slate-300"
          />

          {/* Frets & Fret Numbers */}
          {Array.from({ length: FRET_COUNT }).map((_, idx) => {
            const fretNum = idx + 1;
            const x = nutX + fretNum * fretSpan;
            const centerX = x - fretSpan / 2;
            const midY = padTop + ((stringCount - 1) * rowGap) / 2;

            return (
              <g key={`fret-${fretNum}`}>
                <line
                  x1={x}
                  y1={padTop - 10}
                  x2={x}
                  y2={padTop + (stringCount - 1) * rowGap + 10}
                  strokeWidth={1.2}
                  className="stroke-slate-300 dark:stroke-slate-700"
                />
                {INLAY_FRETS.has(fretNum) && (
                  fretNum === 12 ? (
                    <>
                      <circle
                        cx={centerX}
                        cy={midY - rowGap * 0.8}
                        r={3.5}
                        className="fill-slate-300 dark:fill-slate-700"
                      />
                      <circle
                        cx={centerX}
                        cy={midY + rowGap * 0.8}
                        r={3.5}
                        className="fill-slate-300 dark:fill-slate-700"
                      />
                    </>
                  ) : (
                    <circle
                      cx={centerX}
                      cy={midY}
                      r={3.5}
                      className="fill-slate-300 dark:fill-slate-700"
                    />
                  )
                )}
                <text
                  x={centerX}
                  y={height - 4}
                  textAnchor="middle"
                  className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                >
                  {fretNum}
                </text>
              </g>
            );
          })}

          {/* Capo Bar if active */}
          {effectiveCapo > 0 && effectiveCapo <= FRET_COUNT && (
            <rect
              x={nutX + (effectiveCapo - 0.5) * fretSpan - 4}
              y={padTop - 14}
              width={8}
              height={(stringCount - 1) * rowGap + 28}
              rx={4}
              className="fill-amber-600/80 dark:fill-amber-500/80"
            />
          )}

          {/* Strings */}
          {tuning.stringLabels.map((label, sIdx) => {
            const y = padTop + sIdx * rowGap;
            const gauge = 1 + (sIdx / Math.max(1, stringCount - 1)) * 1.4;
            return (
              <g key={`str-${sIdx}`}>
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-600 dark:fill-slate-400 font-mono text-xs font-semibold"
                >
                  {label}
                </text>
                <line
                  x1={nutX}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  strokeWidth={gauge}
                  className="stroke-slate-400 dark:stroke-slate-600"
                />
              </g>
            );
          })}

          {/* Interactive Clickable Hit Targets (Frets 0..15) */}
          {tuning.openMidi.map((openMidi, sIdx) => {
            const y = padTop + sIdx * rowGap;
            return Array.from({ length: FRET_COUNT + 1 }).map((_, fret) => {
              const cx = fret === 0 ? nutX - 16 : nutX + (fret - 0.5) * fretSpan;
              const absFret = fret + effectiveCapo;
              const midi = openMidi + absFret;
              const activeNote = activeNotes.find(
                (n) => !n.isRest && n.stringIndex === sIdx && n.fret === fret
              );

              return (
                <g
                  key={`pos-${sIdx}-${fret}`}
                  onClick={() => playPluckedMidiNote(midi)}
                  className="cursor-pointer group"
                >
                  <circle
                    cx={cx}
                    cy={y}
                    r={10}
                    className="fill-transparent hover:fill-amber-500/20 transition-colors"
                  />
                  {activeNote && (
                    <g>
                      <circle
                        cx={cx}
                        cy={y}
                        r={10}
                        className={
                          activeNote.confirmed
                            ? 'fill-amber-600 dark:fill-amber-500'
                            : 'fill-amber-600/80 dark:fill-amber-500/80 stroke-amber-300'
                        }
                      />
                      <text
                        x={cx}
                        y={y + 3.5}
                        textAnchor="middle"
                        className="fill-white dark:fill-slate-950 font-mono text-[10px] font-bold pointer-events-none"
                      >
                        {activeNote.noteName}
                      </text>
                    </g>
                  )}
                </g>
              );
            });
          })}
        </svg>
      </div>
    </section>
  );
}
