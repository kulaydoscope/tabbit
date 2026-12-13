import type {
  ChordEvent,
  Measure,
  MeasureSlot,
  NoteDivision,
  SongSection,
  SubdivisionView,
  TabNote,
  TimeSignature,
} from '../types/music';

export function getBeatsPerBar(timeSignature: TimeSignature): number {
  if (timeSignature.denominator === 8 && timeSignature.numerator === 6) {
    return 3; // 6 eighth notes = 3 quarter-note beats (or 6 eighth pulses)
  }
  return (timeSignature.numerator * 4) / timeSignature.denominator;
}

export function getSubdivisionLabels(
  timeSignature: TimeSignature,
  subdivisionView: SubdivisionView
): string[] {
  const { numerator, denominator } = timeSignature;

  // Compound meter 6/8
  if (numerator === 6 && denominator === 8) {
    if (subdivisionView === '16th') {
      return ['1', 'a', '2', 'a', '3', 'a', '4', 'a', '5', 'a', '6', 'a'];
    }
    return ['1', '2', '3', '4', '5', '6'];
  }

  // Simple meters (4/4, 3/4, 2/4, 5/4)
  const labels: string[] = [];
  const beatCount = numerator;
  for (let beat = 1; beat <= beatCount; beat++) {
    if (subdivisionView === '16th') {
      labels.push(String(beat), 'e', '&', 'a');
    } else {
      labels.push(String(beat), '&');
    }
  }
  return labels;
}

export function classifyNoteDivision(
  durationBeats: number,
  isRest = false,
  isTriplet = false
): { division: NoteDivision; isDotted: boolean; isTriplet: boolean } {
  if (isRest) {
    return { division: 'rest', isDotted: false, isTriplet: false };
  }
  if (isTriplet || (durationBeats >= 0.29 && durationBeats <= 0.37)) {
    return { division: 'triplet-eighth', isDotted: false, isTriplet: true };
  }
  if (durationBeats >= 3.5) return { division: 'whole', isDotted: false, isTriplet: false };
  if (durationBeats >= 2.75) return { division: 'dotted-half', isDotted: true, isTriplet: false };
  if (durationBeats >= 1.75) return { division: 'half', isDotted: false, isTriplet: false };
  if (durationBeats >= 1.35) return { division: 'dotted-quarter', isDotted: true, isTriplet: false };
  if (durationBeats >= 0.85) return { division: 'quarter', isDotted: false, isTriplet: false };
  if (durationBeats >= 0.65) return { division: 'dotted-eighth', isDotted: true, isTriplet: false };
  if (durationBeats >= 0.38) return { division: 'eighth', isDotted: false, isTriplet: false };
  if (durationBeats >= 0.18) return { division: 'sixteenth', isDotted: false, isTriplet: false };
  return { division: 'thirty-second', isDotted: false, isTriplet: false };
}

export function formatDivisionSymbol(division: NoteDivision, isTied?: boolean): string {
  const map: Record<NoteDivision, string> = {
    whole: 'W',
    half: 'H',
    quarter: 'Q',
    eighth: '1/8',
    sixteenth: '1/16',
    'thirty-second': '1/32',
    'dotted-half': 'H·',
    'dotted-quarter': 'Q·',
    'dotted-eighth': '1/8·',
    'triplet-eighth': '1/8³',
    rest: '𝄽',
    tied: '⌒',
  };
  return `${map[division] ?? 'Q'}${isTied ? '⌒' : ''}`;
}

export function formatTechniqueTag(technique: TabNote['technique']): string {
  switch (technique) {
    case 'hammer-on':
      return 'h';
    case 'pull-off':
      return 'p';
    case 'slide-up':
      return '/';
    case 'slide-down':
      return '\\';
    case 'bend':
      return 'b';
    case 'vibrato':
      return '~';
    case 'palm-mute':
      return 'PM';
    case 'harmonic':
      return '<>';
    case 'muted':
      return 'x';
    default:
      return '';
  }
}

/**
 * Quantizes notes into rhythmic bars and subdivision slots so guitarists see
 * accurate bar boundaries, beat subdivisions (1 & 2 & / 1 e & a), chords, and rests.
 */
export function buildMeasuresFromNotes(params: {
  notes: TabNote[];
  chords: ChordEvent[];
  sections: SongSection[];
  bpm: number;
  timeSignature: TimeSignature;
  durationSec: number;
  subdivisionView: SubdivisionView;
}): Measure[] {
  const { notes, chords, sections, bpm, timeSignature, durationSec, subdivisionView } = params;
  const safeBpm = Math.max(30, Math.min(300, bpm || 120));
  const beatSec = 60 / safeBpm;
  const beatsPerBar = getBeatsPerBar(timeSignature);
  const barDurationSec = beatsPerBar * beatSec;

  const lastNoteEnd = notes.reduce((max, n) => Math.max(max, n.timestamp + n.durationSec), 0);
  const totalSec = Math.max(durationSec, lastNoteEnd, barDurationSec);
  const totalBars = Math.max(1, Math.ceil((totalSec - 0.02) / barDurationSec));

  const labels = getSubdivisionLabels(timeSignature, subdivisionView);
  const slotsPerBar = labels.length;
  const slotDurationSec = barDurationSec / slotsPerBar;

  const measures: Measure[] = [];

  for (let b = 0; b < totalBars; b++) {
    const barStart = b * barDurationSec;
    const barEnd = (b + 1) * barDurationSec;
    const barNumber = b + 1;

    const slots: MeasureSlot[] = labels.map((beatLabel, idx) => ({
      stepIndex: idx,
      beatLabel,
      timestamp: barStart + idx * slotDurationSec,
      notes: [],
    }));

    const barNotes = notes.filter(
      (n) => n.timestamp >= barStart - slotDurationSec * 0.45 && n.timestamp < barEnd - slotDurationSec * 0.45
    );

    for (const note of barNotes) {
      const relative = Math.max(0, note.timestamp - barStart);
      const slotIdx = Math.min(slotsPerBar - 1, Math.max(0, Math.round(relative / slotDurationSec)));
      slots[slotIdx].notes.push(note);
    }

    const activeChord = chords.find(
      (c) => c.startTime <= barStart + barDurationSec * 0.5 && c.endTime > barStart + 0.05
    );
    const activeSection = sections.find(
      (s) => barNumber >= s.barStart && barNumber <= s.barEnd
    ) ?? sections.find(
      (s) => s.startTime <= barStart + 0.25 && s.endTime > barStart + 0.25
    );

    measures.push({
      barNumber,
      startTime: barStart,
      endTime: barEnd,
      chordName: activeChord?.name,
      sectionName: activeSection?.name,
      slots,
      notes: barNotes,
    });
  }

  return measures;
}
