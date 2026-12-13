import { Check, HelpCircle, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDivisionSymbol, formatTechniqueTag } from '../lib/rhythmEngine';
import { midiToNoteInfo, TUNINGS } from '../lib/tabGenerator';
import { playPluckedMidiNote } from '../lib/webAudioPreview';
import type {
  GuitarTuningId,
  InstrumentPart,
  Measure,
  NoteDivision,
  TabNote,
  Technique,
} from '../types/music';

interface TabViewerProps {
  measures: Measure[];
  tuningId: GuitarTuningId;
  capo: number;
  part: InstrumentPart;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (timeSec: number) => void;
  onUpdateNote: (updated: TabNote) => void;
  onAddNote: (newNote: TabNote) => void;
  onDeleteNote: (noteId: string) => void;
}

const DIVISIONS: Array<{ value: NoteDivision; label: string }> = [
  { value: 'whole', label: 'Whole (4 beats)' },
  { value: 'dotted-half', label: 'Dotted Half (3 beats)' },
  { value: 'half', label: 'Half (2 beats)' },
  { value: 'dotted-quarter', label: 'Dotted Quarter (1.5 beats)' },
  { value: 'quarter', label: 'Quarter (1 beat)' },
  { value: 'dotted-eighth', label: 'Dotted Eighth (0.75 beats)' },
  { value: 'eighth', label: 'Eighth (0.5 beats)' },
  { value: 'triplet-eighth', label: 'Triplet Eighth (0.33 beats)' },
  { value: 'sixteenth', label: 'Sixteenth (0.25 beats)' },
  { value: 'thirty-second', label: 'Thirty-Second (0.125 beats)' },
  { value: 'rest', label: 'Rest' },
];

const TECHNIQUES: Array<{ value: Technique; label: string }> = [
  { value: 'none', label: 'Standard Pick' },
  { value: 'hammer-on', label: 'Hammer-on (h)' },
  { value: 'pull-off', label: 'Pull-off (p)' },
  { value: 'slide-up', label: 'Slide Up (/)' },
  { value: 'slide-down', label: 'Slide Down (\\)' },
  { value: 'bend', label: 'Bend (b)' },
  { value: 'vibrato', label: 'Vibrato (~)' },
  { value: 'palm-mute', label: 'Palm Mute (PM)' },
  { value: 'muted', label: 'Dead / Muted (x)' },
  { value: 'harmonic', label: 'Harmonic (<>)' },
];

export function TabViewer({
  measures,
  tuningId,
  capo,
  part,
  currentTime,
  isPlaying,
  onSeek,
  onUpdateNote,
  onAddNote,
  onDeleteNote,
}: TabViewerProps) {
  const effectiveTuningId: GuitarTuningId =
    part === 'bass' ? 'bass-standard' : tuningId === 'bass-standard' ? 'standard' : tuningId;
  const tuning = TUNINGS[effectiveTuningId];
  const effectiveCapo = tuning.instrument === 'bass' ? 0 : capo;

  const [editingNote, setEditingNote] = useState<TabNote | null>(null);
  const measureRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastScrolledBarRef = useRef<number>(-1);

  const activeMeasure = measures.find(
    (m) => currentTime >= m.startTime && currentTime < m.endTime
  );

  // Smooth auto-scroll to active measure during synchronized playback
  useEffect(() => {
    if (!isPlaying || !activeMeasure) return;
    if (lastScrolledBarRef.current === activeMeasure.barNumber) return;
    lastScrolledBarRef.current = activeMeasure.barNumber;
    const el = measureRefs.current[activeMeasure.barNumber];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isPlaying, activeMeasure]);

  const handleOpenAddNote = (timestamp: number, stringIndex: number, chordName?: string) => {
    const midi = tuning.openMidi[stringIndex] + effectiveCapo;
    const { noteName, octave } = midiToNoteInfo(midi);
    const created: TabNote = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Number(timestamp.toFixed(3)),
      durationSec: 0.5,
      durationBeats: 0.5,
      division: 'eighth',
      midi,
      noteName,
      octave,
      stringIndex,
      fret: 0,
      technique: 'none',
      confidence: 1,
      confirmed: true,
      editedByUser: true,
      chordLabel: chordName,
    };
    onAddNote(created);
    setEditingNote(created);
    playPluckedMidiNote(midi);
  };

  if (measures.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No notes found for this instrument part. Try switching to Full Arrangement or adding notes manually.
        </p>
      </div>
    );
  }

  return (
    <section aria-label="Interactive guitar tablature" className="space-y-4">
      {/* Legend & Quick Hint */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 px-1">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 h-3.5 rounded bg-slate-900 dark:bg-slate-200" />
            <span>Confirmed note</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 h-3.5 rounded border border-dashed border-amber-500 bg-amber-500/15" />
            <span>Uncertain AI note (click to review)</span>
          </span>
        </div>
        <span>Click beat numbers to jump · Click any fret to edit · Click empty string slot to add</span>
      </div>

      {/* Tab Measures Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="tab-measures-grid">
        {measures.map((measure) => {
          const isBarActive = activeMeasure?.barNumber === measure.barNumber;
          const slotCount = measure.slots.length;

          return (
            <div
              key={measure.barNumber}
              ref={(el) => {
                measureRefs.current[measure.barNumber] = el;
              }}
              data-bar-number={measure.barNumber}
              className={`rounded-xl border transition-colors bg-white dark:bg-[#191C24] p-3.5 ${
                isBarActive
                  ? 'border-amber-500/80 ring-1 ring-amber-500/30'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              {/* Measure Header: Bar Number, Section, Chord */}
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    Bar {measure.barNumber}
                  </span>
                  {measure.sectionName && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        {measure.sectionName}
                      </span>
                    </>
                  )}
                </div>
                {measure.chordName && (
                  <span className="font-display font-bold text-sm text-amber-700 dark:text-amber-400">
                    {measure.chordName}
                  </span>
                )}
              </div>

              {/* Tablature Staff */}
              <div className="overflow-x-auto tab-scrollbar">
                <div className="min-w-[290px]">
                  {/* Beat & Subdivision Ruler */}
                  <div
                    className="grid items-center mb-1.5 pl-7"
                    style={{ gridTemplateColumns: `repeat(${slotCount}, minmax(0, 1fr))` }}
                  >
                    {measure.slots.map((slot, idx) => {
                      const nextTs =
                        idx + 1 < slotCount ? measure.slots[idx + 1].timestamp : measure.endTime;
                      const isSlotActive =
                        currentTime >= slot.timestamp && currentTime < nextTs;
                      const isDownbeat = /^\d+$/.test(slot.beatLabel);

                      return (
                        <button
                          key={`r-${measure.barNumber}-${idx}`}
                          type="button"
                          onClick={() => onSeek(slot.timestamp)}
                          title={`Jump to ${slot.timestamp.toFixed(2)}s`}
                          className={`text-center font-mono text-[11px] py-0.5 rounded transition-colors cursor-pointer ${
                            isSlotActive
                              ? 'bg-amber-600 dark:bg-amber-500 text-white dark:text-slate-950 font-bold'
                              : isDownbeat
                                ? 'text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800'
                                : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {slot.beatLabel}
                        </button>
                      );
                    })}
                  </div>

                  {/* Guitar Strings */}
                  <div className="relative border-x-2 border-slate-400 dark:border-slate-600 py-1">
                    {tuning.stringLabels.map((strLabel, sIdx) => (
                      <div key={`row-${measure.barNumber}-${sIdx}`} className="relative flex items-center h-7">
                        {/* String Name */}
                        <span className="w-7 pr-1.5 text-right font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 select-none">
                          {strLabel}
                        </span>

                        {/* String Horizontal Line */}
                        <div className="relative flex-1 h-full flex items-center">
                          <div
                            aria-hidden="true"
                            className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-slate-300 dark:bg-slate-700"
                            style={{ height: sIdx >= 4 ? '1.5px' : '1px' }}
                          />

                          <div
                            className="relative z-10 w-full grid items-center"
                            style={{ gridTemplateColumns: `repeat(${slotCount}, minmax(0, 1fr))` }}
                          >
                            {measure.slots.map((slot, slotIdx) => {
                              const note = slot.notes.find((n) => n.stringIndex === sIdx);
                              const nextTs =
                                slotIdx + 1 < slotCount
                                  ? measure.slots[slotIdx + 1].timestamp
                                  : measure.endTime;
                              const isSlotActive =
                                currentTime >= slot.timestamp && currentTime < nextTs;

                              if (!note) {
                                return (
                                  <button
                                    key={`empty-${sIdx}-${slotIdx}`}
                                    type="button"
                                    aria-label={`Add note on ${strLabel} string at bar ${measure.barNumber} beat ${slot.beatLabel}`}
                                    onClick={() =>
                                      handleOpenAddNote(slot.timestamp, sIdx, measure.chordName)
                                    }
                                    className={`h-6 flex items-center justify-center opacity-0 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer ${
                                      isSlotActive ? 'bg-amber-500/10 opacity-40' : ''
                                    }`}
                                  >
                                    <Plus className="w-3 h-3 text-slate-400" />
                                  </button>
                                );
                              }

                              const isNoteSounding =
                                currentTime >= note.timestamp &&
                                currentTime < note.timestamp + Math.max(0.18, note.durationSec);
                              const techTag = formatTechniqueTag(note.technique);
                              const fretDisplay = note.isRest
                                ? '𝄽'
                                : note.fret < 0
                                  ? 'x'
                                  : `${note.fret}${techTag}`;

                              return (
                                <button
                                  key={note.id}
                                  type="button"
                                  onClick={() => {
                                    setEditingNote(note);
                                    if (!note.isRest && note.fret >= 0) {
                                      playPluckedMidiNote(note.midi);
                                    }
                                  }}
                                  aria-label={`Edit note ${note.noteName}${note.octave} fret ${fretDisplay} on string ${strLabel}`}
                                  className={`mx-auto min-w-[24px] h-5 px-1 inline-flex items-center justify-center rounded font-mono text-xs font-bold leading-none transition-transform cursor-pointer ${
                                    isNoteSounding
                                      ? 'bg-amber-600 dark:bg-amber-500 text-white dark:text-slate-950 scale-110 shadow-xs'
                                      : !note.confirmed
                                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-dashed border-amber-500'
                                        : 'bg-white dark:bg-[#191C24] text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <span>{fretDisplay}</span>
                                  {!note.confirmed && (
                                    <span className="ml-0.5 text-[9px] text-amber-600 dark:text-amber-400">
                                      ?
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Rhythmic Duration Row */}
                  <div
                    className="grid items-center mt-1 pl-7"
                    style={{ gridTemplateColumns: `repeat(${slotCount}, minmax(0, 1fr))` }}
                  >
                    {measure.slots.map((slot, idx) => {
                      const primary = slot.notes[0];
                      return (
                        <div
                          key={`dur-${measure.barNumber}-${idx}`}
                          className="text-center font-mono text-[10px] text-slate-400 dark:text-slate-500"
                        >
                          {primary ? formatDivisionSymbol(primary.division, primary.isTied) : ''}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline Note Editor Modal */}
      {editingNote && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit guitar tab note"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                  Edit Tab Note
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {editingNote.timestamp.toFixed(2)}s · {editingNote.noteName}
                  {editingNote.octave} · Confidence {Math.round(editingNote.confidence * 100)}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingNote(null)}
                aria-label="Close note editor"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  String
                </span>
                <select
                  value={editingNote.stringIndex}
                  onChange={(e) => {
                    const nextString = Number(e.target.value);
                    const midi =
                      tuning.openMidi[nextString] +
                      effectiveCapo +
                      Math.max(0, editingNote.fret);
                    const { noteName, octave } = midiToNoteInfo(midi);
                    setEditingNote({
                      ...editingNote,
                      stringIndex: nextString,
                      midi,
                      noteName,
                      octave,
                    });
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-sm text-slate-900 dark:text-slate-100"
                >
                  {tuning.stringLabels.map((lbl, idx) => (
                    <option key={idx} value={idx}>
                      {idx + 1} ({lbl})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Fret (-1 = muted)
                </span>
                <input
                  type="number"
                  min={-1}
                  max={24}
                  value={editingNote.fret}
                  onChange={(e) => {
                    const nextFret = Math.max(-1, Math.min(24, Number(e.target.value) || 0));
                    const midi =
                      tuning.openMidi[editingNote.stringIndex] +
                      effectiveCapo +
                      Math.max(0, nextFret);
                    const { noteName, octave } = midiToNoteInfo(midi);
                    setEditingNote({
                      ...editingNote,
                      fret: nextFret,
                      midi,
                      noteName,
                      octave,
                      technique: nextFret === -1 ? 'muted' : editingNote.technique,
                    });
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Technique
                </span>
                <select
                  value={editingNote.technique}
                  onChange={(e) =>
                    setEditingNote({
                      ...editingNote,
                      technique: e.target.value as Technique,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-sm text-slate-900 dark:text-slate-100"
                >
                  {TECHNIQUES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Note Division
                </span>
                <select
                  value={editingNote.division}
                  onChange={(e) =>
                    setEditingNote({
                      ...editingNote,
                      division: e.target.value as NoteDivision,
                      isRest: e.target.value === 'rest',
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111318] text-sm text-slate-900 dark:text-slate-100"
                >
                  {DIVISIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!editingNote.confirmed && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This note was flagged as uncertain by the transcription engine. Adjust the fret or mark it confirmed below.
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onDeleteNote(editingNote.id);
                  setEditingNote(null);
                }}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Note</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingNote(null)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const saved: TabNote = {
                      ...editingNote,
                      confirmed: true,
                      confidence: 1,
                      editedByUser: true,
                    };
                    onUpdateNote(saved);
                    if (!saved.isRest && saved.fret >= 0) {
                      playPluckedMidiNote(saved.midi);
                    }
                    setEditingNote(null);
                  }}
                  className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save & Confirm</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
