import type { ChordDiagramVoicing } from '../types/music';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const ENHARMONIC_MAP: Record<string, number> = {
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

/**
 * Common open and foundational guitar chord voicings (6th string E -> 1st string e).
 */
const OPEN_VOICING_LIBRARY: Record<string, Omit<ChordDiagramVoicing, 'name' | 'notes'>> = {
  C: { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], baseFret: 1 },
  Cmaj7: { frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0], baseFret: 1 },
  C7: { frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0], baseFret: 1 },
  Cadd9: { frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4], baseFret: 1 },
  D: { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], baseFret: 1 },
  Dm: { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], baseFret: 1 },
  D7: { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], baseFret: 1 },
  Dm7: { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], baseFret: 1, barre: { fret: 1, fromString: 2, toString: 1 } },
  Dmaj7: { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 1, 1], baseFret: 1 },
  Dsus2: { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0], baseFret: 1 },
  Dsus4: { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 3, 4], baseFret: 1 },
  E: { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], baseFret: 1 },
  Em: { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], baseFret: 1 },
  E7: { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], baseFret: 1 },
  Em7: { frets: [0, 2, 2, 0, 3, 0], fingers: [0, 2, 3, 0, 4, 0], baseFret: 1 },
  F: { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], baseFret: 1, barre: { fret: 1, fromString: 6, toString: 1 } },
  Fmaj7: { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], baseFret: 1 },
  Fm: { frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 1, barre: { fret: 1, fromString: 6, toString: 1 } },
  G: { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], baseFret: 1 },
  G7: { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], baseFret: 1 },
  G6: { frets: [3, 2, 0, 0, 0, 0], fingers: [2, 1, 0, 0, 0, 0], baseFret: 1 },
  Gsus4: { frets: [3, 3, 0, 0, 1, 3], fingers: [2, 3, 0, 0, 1, 4], baseFret: 1 },
  A: { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1 },
  Am: { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], baseFret: 1 },
  A7: { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0], baseFret: 1 },
  Am7: { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], baseFret: 1 },
  Amaj7: { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], baseFret: 1 },
  Asus2: { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0], baseFret: 1 },
  Asus4: { frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1 },
  B: { frets: [-1, 2, 4, 4, 4, 2], fingers: [0, 1, 2, 3, 4, 1], baseFret: 2, barre: { fret: 2, fromString: 5, toString: 1 } },
  Bm: { frets: [-1, 2, 4, 4, 3, 2], fingers: [0, 1, 3, 4, 2, 1], baseFret: 2, barre: { fret: 2, fromString: 5, toString: 1 } },
  B7: { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], baseFret: 1 },
  Bm7: { frets: [-1, 2, 4, 2, 3, 2], fingers: [0, 1, 3, 1, 2, 1], baseFret: 2, barre: { fret: 2, fromString: 5, toString: 1 } },
};

const OPEN_STRING_SEMITONES = [4, 9, 2, 7, 11, 4]; // E A D G B E

export function parseChordSymbol(chordName: string): {
  root: string;
  rootPc: number;
  quality: string;
} {
  const cleaned = chordName.trim().split('/')[0] ?? 'C';
  const match = /^([A-G])([#b]?)(.*)$/.exec(cleaned);
  if (!match) {
    return { root: 'C', rootPc: 0, quality: 'major' };
  }
  const root = `${match[1]}${match[2]}`;
  const quality = match[3] || 'major';
  const rootPc = ENHARMONIC_MAP[root] ?? 0;
  return { root, rootPc, quality };
}

function fretsToNoteNames(frets: [number, number, number, number, number, number]): string[] {
  const notes: string[] = [];
  for (let i = 0; i < 6; i++) {
    const fret = frets[i];
    if (fret >= 0) {
      const pc = (OPEN_STRING_SEMITONES[i] + fret) % 12;
      const name = NOTE_NAMES[pc];
      if (!notes.includes(name)) {
        notes.push(name);
      }
    }
  }
  return notes;
}

/**
 * Generates an accurate playable guitar chord voicing for any chord name,
 * falling back to movable E-shape or A-shape barre voicings or power chords.
 */
export function getChordVoicing(chordName: string): ChordDiagramVoicing {
  const normalized = chordName.trim().split('/')[0] ?? chordName.trim();
  const exact = OPEN_VOICING_LIBRARY[normalized];
  if (exact) {
    return {
      name: chordName,
      ...exact,
      notes: fretsToNoteNames(exact.frets),
    };
  }

  const { rootPc, quality } = parseChordSymbol(normalized);
  const q = quality.toLowerCase();

  // Compute E-shape offset (6th string root, E = 4) vs A-shape offset (5th string root, A = 9)
  const eOffset = (rootPc - 4 + 12) % 12;
  const aOffset = (rootPc - 9 + 12) % 12;

  const useAShape = aOffset > 0 && aOffset <= 7 && (eOffset === 0 || aOffset < eOffset);
  const shift = useAShape ? aOffset : eOffset;

  let template: [number, number, number, number, number, number];
  let fingers: [number, number, number, number, number, number];
  let barre: ChordDiagramVoicing['barre'] | undefined;

  if (q === '5' || q === 'power') {
    if (useAShape) {
      template = [-1, shift, shift + 2, shift + 2, -1, -1];
      fingers = [0, 1, 3, 4, 0, 0];
    } else {
      template = [shift, shift + 2, shift + 2, -1, -1, -1];
      fingers = [1, 3, 4, 0, 0, 0];
    }
  } else if (q.startsWith('dim')) {
    template = [-1, shift, shift + 1, shift + 2, shift + 1, -1];
    fingers = [0, 1, 2, 4, 3, 0];
  } else if (q.startsWith('aug') || q === '+') {
    template = [-1, shift + 3, shift + 2, shift + 1, shift + 1, -1];
    fingers = [0, 4, 3, 1, 1, 0];
  } else if (q === 'm7' || q === 'min7') {
    if (useAShape) {
      template = [-1, shift, shift + 2, shift, shift + 1, shift];
      fingers = [0, 1, 3, 1, 2, 1];
      barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
    } else {
      template = [shift, shift + 2, shift, shift, shift, shift];
      fingers = [1, 3, 1, 1, 1, 1];
      barre = shift > 0 ? { fret: shift, fromString: 6, toString: 1 } : undefined;
    }
  } else if (q === 'maj7') {
    if (useAShape) {
      template = [-1, shift, shift + 2, shift + 1, shift + 2, shift];
      fingers = [0, 1, 3, 2, 4, 1];
      barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
    } else {
      template = [shift, -1, shift + 1, shift + 1, shift, -1];
      fingers = [1, 0, 3, 4, 2, 0];
    }
  } else if (q === '7' || q === 'dom7') {
    if (useAShape) {
      template = [-1, shift, shift + 2, shift, shift + 2, shift];
      fingers = [0, 1, 3, 1, 4, 1];
      barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
    } else {
      template = [shift, shift + 2, shift, shift + 1, shift, shift];
      fingers = [1, 3, 1, 2, 1, 1];
      barre = shift > 0 ? { fret: shift, fromString: 6, toString: 1 } : undefined;
    }
  } else if (q === 'sus4') {
    template = useAShape
      ? [-1, shift, shift + 2, shift + 2, shift + 3, shift]
      : [shift, shift + 2, shift + 2, shift + 2, shift, shift];
    fingers = useAShape ? [0, 1, 2, 3, 4, 1] : [1, 2, 3, 4, 1, 1];
    barre = shift > 0 ? { fret: shift, fromString: useAShape ? 5 : 6, toString: 1 } : undefined;
  } else if (q === 'sus2') {
    template = [-1, shift, shift + 2, shift + 2, shift, shift];
    fingers = [0, 1, 3, 4, 1, 1];
    barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
  } else if (q === 'm' || q === 'min') {
    if (useAShape) {
      template = [-1, shift, shift + 2, shift + 2, shift + 1, shift];
      fingers = [0, 1, 3, 4, 2, 1];
      barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
    } else {
      template = [shift, shift + 2, shift + 2, shift, shift, shift];
      fingers = [1, 3, 4, 1, 1, 1];
      barre = shift > 0 ? { fret: shift, fromString: 6, toString: 1 } : undefined;
    }
  } else {
    // Major
    if (useAShape) {
      template = [-1, shift, shift + 2, shift + 2, shift + 2, shift];
      fingers = [0, 1, 2, 3, 4, 1];
      barre = shift > 0 ? { fret: shift, fromString: 5, toString: 1 } : undefined;
    } else {
      template = [shift, shift + 2, shift + 2, shift + 1, shift, shift];
      fingers = [1, 3, 4, 2, 1, 1];
      barre = shift > 0 ? { fret: shift, fromString: 6, toString: 1 } : undefined;
    }
  }

  const playedFrets = template.filter((f) => f > 0);
  const minFret = playedFrets.length > 0 ? Math.min(...playedFrets) : 1;
  const maxFret = playedFrets.length > 0 ? Math.max(...playedFrets) : 1;
  const baseFret = maxFret <= 4 ? 1 : minFret;

  return {
    name: chordName,
    frets: template,
    fingers,
    baseFret,
    barre,
    notes: fretsToNoteNames(template),
  };
}
