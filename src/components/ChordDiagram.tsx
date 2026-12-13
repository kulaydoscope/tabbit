import { getChordVoicing } from '../lib/chords';

interface ChordDiagramProps {
  chordName: string;
  compact?: boolean;
}

export function ChordDiagram({ chordName, compact = false }: ChordDiagramProps) {
  const voicing = getChordVoicing(chordName);
  const width = compact ? 96 : 122;
  const height = compact ? 114 : 138;
  const padX = compact ? 16 : 22;
  const padTop = compact ? 24 : 28;
  const fretCount = 4;
  const gridWidth = width - padX * 2;
  const gridHeight = compact ? 66 : 80;
  const stringGap = gridWidth / 5;
  const fretGap = gridHeight / fretCount;

  const isOpenPosition = voicing.baseFret <= 1;

  return (
    <div className="inline-flex flex-col items-center">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${chordName} guitar chord diagram`}
        className="select-none text-slate-800 dark:text-slate-200"
      >
        {/* Base fret indicator */}
        {!isOpenPosition && (
          <text
            x={padX - 6}
            y={padTop + fretGap * 0.65}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px] font-semibold"
          >
            {voicing.baseFret}fr
          </text>
        )}

        {/* Nut or top fret line */}
        <line
          x1={padX}
          y1={padTop}
          x2={padX + gridWidth}
          y2={padTop}
          stroke="currentColor"
          strokeWidth={isOpenPosition ? 3.5 : 1.2}
          className="text-slate-900 dark:text-slate-100"
        />

        {/* Fret horizontal lines */}
        {Array.from({ length: fretCount }).map((_, idx) => {
          const y = padTop + (idx + 1) * fretGap;
          return (
            <line
              key={`f-${idx}`}
              x1={padX}
              y1={y}
              x2={padX + gridWidth}
              y2={y}
              stroke="currentColor"
              strokeWidth={1}
              className="text-slate-300 dark:text-slate-700"
            />
          );
        })}

        {/* 6 String vertical lines */}
        {Array.from({ length: 6 }).map((_, sIdx) => {
          const x = padX + sIdx * stringGap;
          return (
            <line
              key={`s-${sIdx}`}
              x1={x}
              y1={padTop}
              x2={x}
              y2={padTop + gridHeight}
              stroke="currentColor"
              strokeWidth={sIdx < 2 ? 1.5 : 1}
              className="text-slate-400 dark:text-slate-600"
            />
          );
        })}

        {/* Barre indicator */}
        {voicing.barre && (
          (() => {
            const relFret = voicing.barre.fret - voicing.baseFret + 1;
            if (relFret < 1 || relFret > fretCount) return null;
            const y = padTop + (relFret - 0.5) * fretGap;
            const xStart = padX + (6 - voicing.barre.fromString) * stringGap;
            const xEnd = padX + (6 - voicing.barre.toString) * stringGap;
            return (
              <rect
                x={Math.min(xStart, xEnd) - 5}
                y={y - 5}
                width={Math.abs(xEnd - xStart) + 10}
                height={10}
                rx={5}
                className="fill-amber-600 dark:fill-amber-500 opacity-85"
              />
            );
          })()
        )}

        {/* String markers: X, O, or finger dot */}
        {voicing.frets.map((fret, sIdx) => {
          const x = padX + sIdx * stringGap;
          if (fret === -1) {
            return (
              <text
                key={`m-${sIdx}`}
                x={x}
                y={padTop - 8}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px] font-bold"
              >
                ×
              </text>
            );
          }
          if (fret === 0) {
            return (
              <circle
                key={`o-${sIdx}`}
                cx={x}
                cy={padTop - 11}
                r={3.5}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.4}
                className="text-slate-600 dark:text-slate-300"
              />
            );
          }

          const relFret = fret - voicing.baseFret + 1;
          if (relFret < 1 || relFret > fretCount) return null;
          const y = padTop + (relFret - 0.5) * fretGap;
          const finger = voicing.fingers[sIdx];

          return (
            <g key={`d-${sIdx}`}>
              <circle
                cx={x}
                cy={y}
                r={compact ? 5.5 : 6.5}
                className="fill-slate-900 dark:fill-amber-500"
              />
              {finger > 0 && !compact && (
                <text
                  x={x}
                  y={y + 3}
                  textAnchor="middle"
                  className="fill-white dark:fill-slate-950 font-mono text-[8.5px] font-bold"
                >
                  {finger}
                </text>
              )}
            </g>
          );
        })}

        {/* Constituent notes below diagram */}
        {!compact && (
          <text
            x={width / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]"
          >
            {voicing.notes.join(' · ')}
          </text>
        )}
      </svg>
    </div>
  );
}
