import type {
  GuitarTuningId,
  InstrumentPart,
  TabNote,
  TuningDefinition,
} from '../types/music';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const TUNINGS: Record<GuitarTuningId, TuningDefinition> = {
  standard: {
    id: 'standard',
    label: 'Standard (E A D G B E)',
    instrument: 'guitar',
    // High e (E4=64), B3=59, G3=55, D3=50, A2=45, Low E2=40
    openMidi: [64, 59, 55, 50, 45, 40],
    stringLabels: ['e', 'B', 'G', 'D', 'A', 'E'],
  },
  'drop-d': {
    id: 'drop-d',
    label: 'Drop D (D A D G B E)',
    instrument: 'guitar',
    openMidi: [64, 59, 55, 50, 45, 38],
    stringLabels: ['e', 'B', 'G', 'D', 'A', 'D'],
  },
  'half-step-down': {
    id: 'half-step-down',
    label: 'Half-Step Down (Eb Ab Db Gb Bb Eb)',
    instrument: 'guitar',
    openMidi: [63, 58, 54, 49, 44, 39],
    stringLabels: ['eb', 'Bb', 'Gb', 'Db', 'Ab', 'Eb'],
  },
  'open-g': {
    id: 'open-g',
    label: 'Open G (D G D G B D)',
    instrument: 'guitar',
    openMidi: [62, 59, 55, 50, 43, 38],
    stringLabels: ['d', 'B', 'G', 'D', 'G', 'D'],
  },
  dadgad: {
    id: 'dadgad',
    label: 'DADGAD (D A D G A D)',
    instrument: 'guitar',
    openMidi: [62, 57, 55, 50, 45, 38],
    stringLabels: ['d', 'A', 'G', 'D', 'A', 'D'],
  },
  'bass-standard': {
    id: 'bass-standard',
    label: 'Bass Standard (E A D G)',
    instrument: 'bass',
    // G2=43, D2=38, A1=33, E1=28
    openMidi: [43, 38, 33, 28],
    stringLabels: ['G', 'D', 'A', 'E'],
  },
};

export function midiToNoteInfo(midi: number): { noteName: string; octave: number } {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return {
    noteName: NOTE_NAMES[pc],
    octave,
  };
}

export function freqToMidi(freq: number): number {
  if (freq <= 0) return 0;
  return Math.round(69 + 12 * Math.log2(freq / 440));
}

export function noteNameToMidi(name: string, octave: number): number {
  const map: Record<string, number> = {
    C: 0,
    'B#': 0,
    'C#': 1,
    Db: 1,
    D: 2,
    'D#': 3,
    Eb: 3,
    E: 4,
    Fb: 4,
    F: 5,
    'E#': 5,
    'F#': 6,
    Gb: 6,
    G: 7,
    'G#': 8,
    Ab: 8,
    A: 9,
    'A#': 10,
    Bb: 10,
    B: 11,
    Cb: 11,
  };
  const pc = map[name] ?? 0;
  return (octave + 1) * 12 + pc;
}

export interface FretCandidate {
  stringIndex: number;
  fret: number;
  outOfRange?: boolean;
}

export function getCandidatePositions(
  midi: number,
  tuning: TuningDefinition,
  capo = 0,
  maxFret = 22
): FretCandidate[] {
  const candidates: FretCandidate[] = [];
  for (let s = 0; s < tuning.openMidi.length; s++) {
    const effectiveOpen = tuning.openMidi[s] + capo;
    const fret = midi - effectiveOpen;
    if (fret >= 0 && fret <= maxFret) {
      candidates.push({ stringIndex: s, fret });
    }
  }
  return candidates;
}

/**
 * Uses dynamic programming (Viterbi path optimization) to assign practical,
 * ergonomic string & fret positions to a sequence of notes rather than arbitrary
 * mathematical matches.
 */
export function optimizeGuitarFingerings(
  notes: TabNote[],
  tuningId: GuitarTuningId,
  capo = 0,
  part: InstrumentPart = 'full'
): TabNote[] {
  const effectiveTuningId: GuitarTuningId =
    part === 'bass' ? 'bass-standard' : tuningId === 'bass-standard' ? 'standard' : tuningId;
  const tuning = TUNINGS[effectiveTuningId];
  const effectiveCapo = tuning.instrument === 'bass' ? 0 : capo;

  if (notes.length === 0) return [];

  const sorted = [...notes].sort((a, b) => a.timestamp - b.timestamp);

  // Preferred position bias: rhythm/full prefers frets 0-5; solo/lead allows 5-15 cleanly
  const preferredCenterFret = part === 'solo' ? 9 : part === 'lead' ? 7 : 2.5;

  // Build candidates per note
  const allCandidates: FretCandidate[][] = sorted.map((note) => {
    if (note.isRest || note.technique === 'muted' || note.fret === -1) {
      return [{ stringIndex: Math.min(note.stringIndex, tuning.openMidi.length - 1), fret: note.isRest ? 0 : -1 }];
    }

    // Preserve explicit manual edits if still valid
    if (note.editedByUser) {
      const valid =
        note.stringIndex >= 0 &&
        note.stringIndex < tuning.openMidi.length &&
        note.fret >= -1 &&
        note.fret <= 24;
      if (valid) {
        return [{ stringIndex: note.stringIndex, fret: note.fret }];
      }
    }

    let midi = note.midi;
    const minPlayable = tuning.openMidi[tuning.openMidi.length - 1] + effectiveCapo;
    const maxPlayable = tuning.openMidi[0] + effectiveCapo + 22;

    // Octave-wrap only if strictly outside instrument range
    while (midi < minPlayable) midi += 12;
    while (midi > maxPlayable) midi -= 12;

    const cands = getCandidatePositions(midi, tuning, effectiveCapo);
    if (cands.length === 0) {
      return [{ stringIndex: tuning.openMidi.length - 1, fret: 0, outOfRange: true }];
    }
    return cands;
  });

  // Viterbi DP
  const dpCosts: number[][] = [];
  const backPtrs: number[][] = [];

  for (let i = 0; i < sorted.length; i++) {
    const cands = allCandidates[i];
    const costs = new Array<number>(cands.length).fill(Infinity);
    const ptrs = new Array<number>(cands.length).fill(0);

    for (let j = 0; j < cands.length; j++) {
      const c = cands[j];
      const baseUnaryCost =
        c.fret === 0
          ? 0.2 // Open strings are easy and ergonomic
          : Math.abs(c.fret - preferredCenterFret) * 0.45 + (c.fret > 15 ? (c.fret - 15) * 0.8 : 0);

      if (i === 0) {
        costs[j] = baseUnaryCost;
      } else {
        const prevCands = allCandidates[i - 1];
        const dt = Math.max(0.03, sorted[i].timestamp - sorted[i - 1].timestamp);
        const isSimultaneous = dt < 0.04;

        for (let k = 0; k < prevCands.length; k++) {
          const prev = prevCands[k];
          let transCost = 0;

          if (isSimultaneous && prev.stringIndex === c.stringIndex && prev.fret >= 0 && c.fret >= 0) {
            // Two simultaneous notes cannot be played on the same string
            transCost += 500;
          }

          if (c.fret > 0 && prev.fret > 0) {
            const fretDist = Math.abs(c.fret - prev.fret);
            transCost += fretDist * (dt < 0.25 ? 1.8 : 0.9);
            if (fretDist > 4 && dt < 0.35) {
              transCost += 6; // Penalize uncomfortable rapid stretch
            }
          } else if (c.fret !== prev.fret) {
            transCost += 0.3;
          }

          const stringDist = Math.abs(c.stringIndex - prev.stringIndex);
          if (dt < 0.2 && stringDist > 2) {
            transCost += stringDist * 0.6;
          }

          const total = dpCosts[i - 1][k] + transCost + baseUnaryCost;
          if (total < costs[j]) {
            costs[j] = total;
            ptrs[j] = k;
          }
        }
      }
    }
    dpCosts.push(costs);
    backPtrs.push(ptrs);
  }

  // Backtrack best path
  const chosenIndices = new Array<number>(sorted.length).fill(0);
  const lastCosts = dpCosts[sorted.length - 1];
  let bestIdx = 0;
  for (let j = 1; j < lastCosts.length; j++) {
    if (lastCosts[j] < lastCosts[bestIdx]) bestIdx = j;
  }
  chosenIndices[sorted.length - 1] = bestIdx;
  for (let i = sorted.length - 2; i >= 0; i--) {
    chosenIndices[i] = backPtrs[i + 1][chosenIndices[i + 1]];
  }

  return sorted.map((note, idx) => {
    const chosen = allCandidates[idx][chosenIndices[idx]];
    if (note.isRest || note.editedByUser) {
      return note;
    }
    const effectiveMidi =
      chosen.fret >= 0
        ? tuning.openMidi[chosen.stringIndex] + effectiveCapo + chosen.fret
        : note.midi;
    const { noteName, octave } = midiToNoteInfo(effectiveMidi);

    return {
      ...note,
      midi: effectiveMidi,
      noteName,
      octave,
      stringIndex: chosen.stringIndex,
      fret: chosen.fret,
      confidence: chosen.outOfRange ? Math.min(note.confidence, 0.35) : note.confidence,
      confirmed: chosen.outOfRange ? false : note.confirmed,
    };
  });
}
