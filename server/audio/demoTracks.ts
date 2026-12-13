import type { InstrumentPart, SongTranscription, TabNote } from '../../src/types/music.ts';
import { optimizeGuitarFingerings } from '../../src/lib/tabGenerator.ts';
import { encodeWavPcm } from './dsp.ts';

export interface DemoTrackSpec {
  id: string;
  title: string;
  artist: string;
  description: string;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  keySignature: string;
  durationSec: number;
}

export const DEMO_TRACKS: DemoTrackSpec[] = [
  {
    id: 'midnight-fingerstyle',
    title: 'Midnight Fingerpicking Etude',
    artist: 'Tabbit Studio Sessions',
    description: 'Warm acoustic arpeggio in Am – F – C – G (4/4, 96 BPM)',
    bpm: 96,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: 'A Minor',
    durationSec: 20.0,
  },
  {
    id: 'blues-shuffle',
    title: 'Copper Slide Blues Riff',
    artist: 'Tabbit Studio Sessions',
    description: '12-bar blues shuffle with hammer-ons and bends in E (4/4, 112 BPM)',
    bpm: 112,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: 'E Major',
    durationSec: 17.14,
  },
  {
    id: 'waltz-in-d',
    title: 'Luthier Acoustic Waltz',
    artist: 'Tabbit Studio Sessions',
    description: 'Lyrical 3/4 acoustic waltz progression D – Bm – G – A (3/4, 104 BPM)',
    bpm: 104,
    timeSignature: { numerator: 3, denominator: 4 },
    keySignature: 'D Major',
    durationSec: 13.85,
  },
];

/**
 * Generates real plucked-guitar WAV audio using Karplus-Strong physical modeling
 * so demo tracks play genuine guitar sound that perfectly matches the transcription.
 */
function pluckString(
  buffer: Float32Array,
  sampleRate: number,
  startSec: number,
  freq: number,
  durationSec: number,
  amplitude = 0.28,
  brightness = 0.994
) {
  const startIdx = Math.round(startSec * sampleRate);
  const totalSamples = Math.round(durationSec * sampleRate);
  const period = Math.max(2, Math.round(sampleRate / freq));
  const ring = new Float32Array(period);

  // Deterministic pseudo-random excitation for warm string attack
  let seed = Math.round(freq * 100) + startIdx;
  for (let i = 0; i < period; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    ring[i] = ((seed / 0xffffffff) * 2 - 1) * amplitude;
  }

  let ptr = 0;
  for (let i = 0; i < totalSamples; i++) {
    const outIdx = startIdx + i;
    if (outIdx >= buffer.length) break;
    const nextPtr = (ptr + 1) % period;
    const val = brightness * 0.5 * (ring[ptr] + ring[nextPtr]);
    ring[ptr] = val;

    // Gentle release envelope in final 40ms
    const releaseStart = totalSamples - Math.round(sampleRate * 0.04);
    const env = i > releaseStart ? Math.max(0, (totalSamples - i) / (totalSamples - releaseStart)) : 1;
    buffer[outIdx] += val * env;
    ptr = nextPtr;
  }
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function buildDemoTrackData(
  demoId: string,
  audioUrl: string
): { wavBuffer: Buffer; transcription: SongTranscription } {
  const sampleRate = 22050;
  const spec = DEMO_TRACKS.find((d) => d.id === demoId) ?? DEMO_TRACKS[0];
  const totalSamples = Math.ceil(spec.durationSec * sampleRate);
  const audioSamples = new Float32Array(totalSamples);

  const beatSec = 60 / spec.bpm;
  const fullNotes: TabNote[] = [];
  const leadNotes: TabNote[] = [];
  const rhythmNotes: TabNote[] = [];
  const bassNotes: TabNote[] = [];
  const soloNotes: TabNote[] = [];

  if (spec.id === 'midnight-fingerstyle') {
    const prog = [
      { name: 'Am', root: 'A', quality: 'minor', bass: 45, midis: [45, 52, 57, 60, 64, 60, 57, 52] },
      { name: 'F', root: 'F', quality: 'major', bass: 41, midis: [41, 48, 53, 57, 60, 57, 53, 48] },
      { name: 'C', root: 'C', quality: 'major', bass: 48, midis: [48, 52, 55, 60, 64, 60, 55, 52] },
      { name: 'G', root: 'G', quality: 'major', bass: 43, midis: [43, 50, 55, 59, 62, 59, 55, 50] },
    ];

    const chords = [];
    for (let bar = 0; bar < 8; bar++) {
      const c = prog[bar % prog.length];
      const barStart = bar * 4 * beatSec;
      const barEnd = (bar + 1) * 4 * beatSec;
      chords.push({
        id: `c-${bar}`,
        name: c.name,
        root: c.root,
        quality: c.quality,
        startTime: Number(barStart.toFixed(3)),
        endTime: Number(barEnd.toFixed(3)),
        durationBeats: 4,
        sectionName: bar < 4 ? 'Intro' : 'Verse',
        confidence: 0.96,
        confirmed: true,
      });

      // Bass note on beat 1 & 3
      [0, 2].forEach((bOffset, bi) => {
        const t = barStart + bOffset * beatSec;
        pluckString(audioSamples, sampleRate, t, midiToFreq(c.bass - 12), beatSec * 1.8, 0.22, 0.996);
        bassNotes.push({
          id: `b-${bar}-${bi}`,
          timestamp: Number(t.toFixed(3)),
          durationSec: Number((beatSec * 2).toFixed(3)),
          durationBeats: 2,
          division: 'half',
          midi: c.bass - 12,
          noteName: c.root,
          octave: 2,
          stringIndex: 2,
          fret: 0,
          technique: 'none',
          confidence: 0.94,
          confirmed: true,
        });
      });

      // 8th-note arpeggio
      c.midis.forEach((midi, idx) => {
        const t = barStart + idx * (beatSec * 0.5);
        const dur = beatSec * 0.95;
        pluckString(audioSamples, sampleRate, t, midiToFreq(midi), dur, 0.26, 0.994);
        const note: TabNote = {
          id: `n-${bar}-${idx}`,
          timestamp: Number(t.toFixed(3)),
          durationSec: Number((beatSec * 0.5).toFixed(3)),
          durationBeats: 0.5,
          division: 'eighth',
          midi,
          noteName: 'A',
          octave: 3,
          stringIndex: 0,
          fret: 0,
          technique: idx === 4 && bar % 2 === 1 ? 'hammer-on' : 'none',
          confidence: idx === 6 && bar === 5 ? 0.55 : 0.94,
          confirmed: !(idx === 6 && bar === 5),
          chordLabel: idx === 0 ? c.name : undefined,
        };
        fullNotes.push(note);
        rhythmNotes.push(note);
        if (idx >= 3) leadNotes.push({ ...note, id: `l-${bar}-${idx}` });
        if (bar >= 4 && (idx === 4 || idx === 5)) {
          const melodyMidi = midi + 12;
          pluckString(audioSamples, sampleRate, t, midiToFreq(melodyMidi), beatSec * 0.8, 0.17, 0.992);
          soloNotes.push({
            ...note,
            id: `s-${bar}-${idx}`,
            midi: melodyMidi,
            technique: idx === 4 ? 'vibrato' : 'slide-up',
          });
        }
      });
    }

    return buildResult(spec, audioUrl, audioSamples, sampleRate, chords, [
      { id: 'sec-1', name: 'Intro', startTime: 0, endTime: 4 * 4 * beatSec, barStart: 1, barEnd: 4 },
      { id: 'sec-2', name: 'Verse', startTime: 4 * 4 * beatSec, endTime: 8 * 4 * beatSec, barStart: 5, barEnd: 8 },
    ], { full: fullNotes, rhythm: rhythmNotes, lead: leadNotes, solo: soloNotes, bass: bassNotes });
  }

  if (spec.id === 'blues-shuffle') {
    const chordProg = [
      { name: 'E7', root: 'E', quality: 'dominant7', rootMidi: 40 },
      { name: 'E7', root: 'E', quality: 'dominant7', rootMidi: 40 },
      { name: 'A7', root: 'A', quality: 'dominant7', rootMidi: 45 },
      { name: 'A7', root: 'A', quality: 'dominant7', rootMidi: 45 },
      { name: 'E7', root: 'E', quality: 'dominant7', rootMidi: 40 },
      { name: 'B7', root: 'B', quality: 'dominant7', rootMidi: 47 },
      { name: 'A7', root: 'A', quality: 'dominant7', rootMidi: 45 },
      { name: 'E7', root: 'E', quality: 'dominant7', rootMidi: 40 },
    ];
    const chords = [];
    for (let bar = 0; bar < chordProg.length; bar++) {
      const c = chordProg[bar];
      const barStart = bar * 4 * beatSec;
      const barEnd = (bar + 1) * 4 * beatSec;
      chords.push({
        id: `c-${bar}`,
        name: c.name,
        root: c.root,
        quality: c.quality,
        startTime: Number(barStart.toFixed(3)),
        endTime: Number(barEnd.toFixed(3)),
        durationBeats: 4,
        sectionName: bar < 4 ? 'Main Riff' : 'Turnaround',
        confidence: 0.93,
        confirmed: true,
      });

      const pattern = [0, 7, 0, 9, 0, 7, 10, 7];
      pattern.forEach((iv, idx) => {
        const t = barStart + idx * (beatSec * 0.5);
        const midi = c.rootMidi + iv;
        pluckString(audioSamples, sampleRate, t, midiToFreq(midi), beatSec * 0.6, 0.25, 0.992);
        const note: TabNote = {
          id: `n-${bar}-${idx}`,
          timestamp: Number(t.toFixed(3)),
          durationSec: Number((beatSec * 0.5).toFixed(3)),
          durationBeats: 0.5,
          division: 'eighth',
          midi,
          noteName: c.root,
          octave: 2,
          stringIndex: 4,
          fret: 0,
          technique: idx === 6 ? 'hammer-on' : idx === 3 ? 'palm-mute' : 'none',
          confidence: idx === 6 ? 0.61 : 0.92,
          confirmed: idx !== 6,
          chordLabel: idx === 0 ? c.name : undefined,
        };
        fullNotes.push(note);
        rhythmNotes.push(note);
        bassNotes.push({ ...note, id: `b-${bar}-${idx}`, midi: c.rootMidi - 12 });
      });

      // Blues lead licks in bars 3, 5, 7
      if (bar % 2 === 1) {
        const lick = [64, 67, 69, 71];
        lick.forEach((m, li) => {
          const t = barStart + (2 + li * 0.5) * beatSec;
          pluckString(audioSamples, sampleRate, t, midiToFreq(m), beatSec * 0.7, 0.22, 0.993);
          const ln: TabNote = {
            id: `l-${bar}-${li}`,
            timestamp: Number(t.toFixed(3)),
            durationSec: Number((beatSec * 0.5).toFixed(3)),
            durationBeats: 0.5,
            division: 'eighth',
            midi: m,
            noteName: 'E',
            octave: 4,
            stringIndex: 0,
            fret: 0,
            technique: li === 2 ? 'bend' : li === 3 ? 'vibrato' : 'none',
            confidence: 0.89,
            confirmed: true,
          };
          leadNotes.push(ln);
          soloNotes.push({ ...ln, id: `s-${bar}-${li}` });
        });
      }
    }

    return buildResult(spec, audioUrl, audioSamples, sampleRate, chords, [
      { id: 'sec-1', name: 'Main Riff', startTime: 0, endTime: 4 * 4 * beatSec, barStart: 1, barEnd: 4 },
      { id: 'sec-2', name: 'Turnaround', startTime: 4 * 4 * beatSec, endTime: 8 * 4 * beatSec, barStart: 5, barEnd: 8 },
    ], { full: fullNotes, rhythm: rhythmNotes, lead: leadNotes, solo: soloNotes, bass: bassNotes });
  }

  // Waltz in D (3/4)
  const waltzProg = [
    { name: 'D', root: 'D', quality: 'major', bass: 50, notes: [50, 57, 62, 66] },
    { name: 'Bm', root: 'B', quality: 'minor', bass: 47, notes: [47, 54, 59, 62] },
    { name: 'G', root: 'G', quality: 'major', bass: 43, notes: [43, 55, 59, 62] },
    { name: 'A', root: 'A', quality: 'major', bass: 45, notes: [45, 52, 57, 61] },
  ];
  const chords = [];
  for (let bar = 0; bar < 8; bar++) {
    const c = waltzProg[bar % waltzProg.length];
    const barStart = bar * 3 * beatSec;
    const barEnd = (bar + 1) * 3 * beatSec;
    chords.push({
      id: `c-${bar}`,
      name: c.name,
      root: c.root,
      quality: c.quality,
      startTime: Number(barStart.toFixed(3)),
      endTime: Number(barEnd.toFixed(3)),
      durationBeats: 3,
      sectionName: bar < 4 ? 'Theme A' : 'Theme B',
      confidence: 0.95,
      confirmed: true,
    });

    // Beat 1: bass, Beat 2 & 3: upper chord voicings
    pluckString(audioSamples, sampleRate, barStart, midiToFreq(c.bass), beatSec * 2.5, 0.26, 0.995);
    const rootNote: TabNote = {
      id: `n-${bar}-0`,
      timestamp: Number(barStart.toFixed(3)),
      durationSec: Number(beatSec.toFixed(3)),
      durationBeats: 1,
      division: 'quarter',
      midi: c.bass,
      noteName: c.root,
      octave: 3,
      stringIndex: 3,
      fret: 0,
      technique: 'none',
      confidence: 0.95,
      confirmed: true,
      chordLabel: c.name,
    };
    fullNotes.push(rootNote);
    rhythmNotes.push(rootNote);
    bassNotes.push({ ...rootNote, id: `b-${bar}`, midi: c.bass - 12 });

    [1, 2].forEach((bIdx) => {
      const t = barStart + bIdx * beatSec;
      c.notes.slice(1).forEach((m, mi) => {
        pluckString(audioSamples, sampleRate, t, midiToFreq(m), beatSec * 0.9, 0.16, 0.993);
        const n: TabNote = {
          id: `n-${bar}-${bIdx}-${mi}`,
          timestamp: Number(t.toFixed(3)),
          durationSec: Number(beatSec.toFixed(3)),
          durationBeats: 1,
          division: 'quarter',
          midi: m,
          noteName: c.root,
          octave: 4,
          stringIndex: mi,
          fret: 0,
          technique: 'none',
          confidence: 0.91,
          confirmed: true,
        };
        fullNotes.push(n);
        rhythmNotes.push(n);
        if (mi === 2) leadNotes.push({ ...n, id: `l-${bar}-${bIdx}` });
      });
    });
  }

  return buildResult(spec, audioUrl, audioSamples, sampleRate, chords, [
    { id: 'sec-1', name: 'Theme A', startTime: 0, endTime: 4 * 3 * beatSec, barStart: 1, barEnd: 4 },
    { id: 'sec-2', name: 'Theme B', startTime: 4 * 3 * beatSec, endTime: 8 * 3 * beatSec, barStart: 5, barEnd: 8 },
  ], { full: fullNotes, rhythm: rhythmNotes, lead: leadNotes, solo: leadNotes, bass: bassNotes });
}

function buildResult(
  spec: DemoTrackSpec,
  audioUrl: string,
  samples: Float32Array,
  sampleRate: number,
  chords: SongTranscription['chords'],
  sections: SongTranscription['sections'],
  rawParts: Record<InstrumentPart, TabNote[]>
): { wavBuffer: Buffer; transcription: SongTranscription } {
  // Normalize audio samples cleanly
  let maxAmp = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > maxAmp) maxAmp = abs;
  }
  if (maxAmp > 0.85) {
    const scale = 0.85 / maxAmp;
    for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  }

  const wavBuffer = encodeWavPcm(samples, sampleRate);

  const transcription: SongTranscription = {
    id: `demo-${spec.id}`,
    title: spec.title,
    artist: spec.artist,
    sourceType: 'demo',
    audioUrl,
    durationSec: spec.durationSec,
    bpm: spec.bpm,
    tempoChanges: [],
    timeSignature: spec.timeSignature,
    keySignature: spec.keySignature,
    tuningId: 'standard',
    capo: 0,
    analysisSource: 'hybrid',
    analysisSummary: `${spec.description} — Real Karplus-Strong studio audio synchronized to playable guitar fingerings.`,
    sections,
    chords,
    parts: {
      full: optimizeGuitarFingerings(rawParts.full, 'standard', 0, 'full'),
      rhythm: optimizeGuitarFingerings(rawParts.rhythm, 'standard', 0, 'rhythm'),
      lead: optimizeGuitarFingerings(rawParts.lead, 'standard', 0, 'lead'),
      solo: optimizeGuitarFingerings(rawParts.solo, 'standard', 0, 'solo'),
      bass: optimizeGuitarFingerings(rawParts.bass, 'bass-standard', 0, 'bass'),
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  return { wavBuffer, transcription };
}
