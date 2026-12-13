export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export type NoteDivision =
  | 'whole'
  | 'half'
  | 'quarter'
  | 'eighth'
  | 'sixteenth'
  | 'thirty-second'
  | 'dotted-half'
  | 'dotted-quarter'
  | 'dotted-eighth'
  | 'triplet-eighth'
  | 'rest'
  | 'tied';

export type Technique =
  | 'none'
  | 'hammer-on'
  | 'pull-off'
  | 'slide-up'
  | 'slide-down'
  | 'bend'
  | 'vibrato'
  | 'palm-mute'
  | 'muted'
  | 'harmonic';

export type InstrumentPart = 'full' | 'rhythm' | 'lead' | 'solo' | 'bass';

export type GuitarTuningId =
  | 'standard'
  | 'drop-d'
  | 'half-step-down'
  | 'open-g'
  | 'dadgad'
  | 'bass-standard';

export type SubdivisionView = '8th' | '16th';

export type WorkspaceViewMode = 'tabs' | 'chords' | 'combined';

export interface TuningDefinition {
  id: GuitarTuningId;
  label: string;
  instrument: 'guitar' | 'bass';
  /** High string (index 0) down to low string (index 5 or 3). MIDI note numbers. */
  openMidi: number[];
  /** String names from top (1st string) to bottom (6th string) for tab display. */
  stringLabels: string[];
}

export interface TabNote {
  id: string;
  timestamp: number;
  durationSec: number;
  durationBeats: number;
  division: NoteDivision;
  midi: number;
  noteName: string;
  octave: number;
  /** 0 = highest string (e.g. e / 1st), 5 = lowest string (e.g. E / 6th) */
  stringIndex: number;
  /** -1 indicates muted/dead note ('x'), 0 = open, >=1 = fret number */
  fret: number;
  technique: Technique;
  isRest?: boolean;
  isTied?: boolean;
  isDotted?: boolean;
  isTriplet?: boolean;
  /** 0.0 to 1.0 confidence score */
  confidence: number;
  confirmed: boolean;
  editedByUser?: boolean;
  chordLabel?: string;
}

export interface ChordEvent {
  id: string;
  name: string;
  root: string;
  quality: string;
  startTime: number;
  endTime: number;
  durationBeats: number;
  sectionName: string;
  confidence: number;
  confirmed: boolean;
}

export interface SongSection {
  id: string;
  name: string;
  startTime: number;
  endTime: number;
  barStart: number;
  barEnd: number;
}

export interface TempoChange {
  timestamp: number;
  bpm: number;
}

export interface MeasureSlot {
  stepIndex: number;
  beatLabel: string;
  timestamp: number;
  notes: TabNote[];
}

export interface Measure {
  barNumber: number;
  startTime: number;
  endTime: number;
  chordName?: string;
  sectionName?: string;
  slots: MeasureSlot[];
  notes: TabNote[];
}

export interface SongTranscription {
  id: string;
  title: string;
  artist: string;
  sourceType: 'youtube' | 'upload' | 'demo';
  sourceUrl?: string;
  thumbnailUrl?: string;
  audioUrl?: string;
  durationSec: number;
  bpm: number;
  tempoChanges: TempoChange[];
  timeSignature: TimeSignature;
  keySignature: string;
  tuningId: GuitarTuningId;
  capo: number;
  analysisSource: 'gemini-ai' | 'dsp-local' | 'hybrid';
  analysisSummary?: string;
  sections: SongSection[];
  chords: ChordEvent[];
  parts: Record<InstrumentPart, TabNote[]>;
  createdAt: number;
  updatedAt: number;
}

export interface YouTubeMetadata {
  videoId: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  durationSec?: number;
  audioAvailable: boolean;
  audioUrl?: string;
  unavailableReason?: string;
}

export interface ChordDiagramVoicing {
  name: string;
  /** 6 elements from 6th string (low E) to 1st string (high e): -1 = muted, 0 = open, >=1 = fret */
  frets: [number, number, number, number, number, number];
  /** Suggested finger numbers: 0 = open/muted, 1=index, 2=middle, 3=ring, 4=pinky */
  fingers: [number, number, number, number, number, number];
  baseFret: number;
  barre?: { fret: number; fromString: number; toString: number };
  notes: string[];
}
