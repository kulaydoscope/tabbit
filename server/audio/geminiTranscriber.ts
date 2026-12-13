import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { classifyNoteDivision } from '../../src/lib/rhythmEngine.ts';
import { midiToNoteInfo, noteNameToMidi, optimizeGuitarFingerings } from '../../src/lib/tabGenerator.ts';
import type {
  ChordEvent,
  InstrumentPart,
  SongSection,
  SongTranscription,
  TabNote,
  Technique,
  TimeSignature,
} from '../../src/types/music.ts';

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'AI transcription key is not configured. Add GEMINI_API_KEY in Settings > Secrets or switch to Local DSP Only.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function toFriendlyGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new Error(
      'AI API key is invalid or unauthorized. Please check Settings > Secrets or switch to Local DSP Only.'
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new Error(
      'The AI transcription service reached its rate limit. Please wait a moment or switch to Local DSP Only.'
    );
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return new Error(
      'The AI transcription service is temporarily busy. Please try again in a moment or switch to Local DSP Only.'
    );
  }
  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new Error(
      'AI transcription took too long to respond. Try again or switch to Local DSP Only.'
    );
  }
  return new Error('Something went wrong while analyzing the song audio. Please try again or switch to Local DSP Only.');
}

const VALID_TECHNIQUES = new Set<Technique>([
  'none',
  'hammer-on',
  'pull-off',
  'slide-up',
  'slide-down',
  'bend',
  'vibrato',
  'palm-mute',
  'muted',
  'harmonic',
]);

interface RawAiNote {
  timestamp: number;
  durationBeats: number;
  noteName: string;
  octave: number;
  technique?: string;
  isRest?: boolean;
  isTied?: boolean;
  isTriplet?: boolean;
  confidence: number;
  chordLabel?: string;
}

interface RawAiResponse {
  bpm: number;
  timeSignatureNumerator: number;
  timeSignatureDenominator: number;
  keySignature: string;
  analysisSummary: string;
  tempoChanges?: Array<{ timestamp: number; bpm: number }>;
  sections: Array<{ name: string; startTime: number; endTime: number }>;
  chords: Array<{
    name: string;
    root: string;
    quality: string;
    startTime: number;
    endTime: number;
    durationBeats: number;
    sectionName: string;
    confidence: number;
  }>;
  rhythmNotes: RawAiNote[];
  leadNotes: RawAiNote[];
  soloNotes: RawAiNote[];
  bassNotes: RawAiNote[];
}

function mapAiNotes(
  rawNotes: RawAiNote[] | undefined,
  bpm: number,
  part: InstrumentPart
): TabNote[] {
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) return [];
  const beatSec = 60 / Math.max(30, bpm || 120);

  const mapped: TabNote[] = rawNotes.map((rn, idx) => {
    const durBeats = Math.max(0.125, Math.min(8, rn.durationBeats || 0.5));
    const durSec = durBeats * beatSec;
    const midi = noteNameToMidi(rn.noteName || 'E', rn.octave ?? 3);
    const { noteName, octave } = midiToNoteInfo(midi);
    const { division, isDotted, isTriplet } = classifyNoteDivision(
      durBeats,
      Boolean(rn.isRest),
      Boolean(rn.isTriplet)
    );
    const tech = VALID_TECHNIQUES.has(rn.technique as Technique)
      ? (rn.technique as Technique)
      : 'none';
    const conf = Math.max(0.1, Math.min(1, rn.confidence ?? 0.75));

    return {
      id: `${part}-ai-${idx}`,
      timestamp: Math.max(0, Number((rn.timestamp || 0).toFixed(3))),
      durationSec: Number(durSec.toFixed(3)),
      durationBeats: Number(durBeats.toFixed(2)),
      division,
      midi,
      noteName,
      octave,
      stringIndex: 0,
      fret: 0,
      technique: tech,
      isRest: Boolean(rn.isRest),
      isTied: Boolean(rn.isTied),
      isDotted,
      isTriplet,
      confidence: Number(conf.toFixed(2)),
      confirmed: conf >= 0.7,
      chordLabel: rn.chordLabel,
    };
  });

  const tuningId = part === 'bass' ? 'bass-standard' : 'standard';
  return optimizeGuitarFingerings(mapped, tuningId, 0, part);
}

const NOTE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    timestamp: { type: Type.NUMBER, description: 'Onset time in seconds.' },
    durationBeats: { type: Type.NUMBER, description: 'Duration in beats (e.g. 4=whole, 2=half, 1=quarter, 0.5=eighth, 0.25=16th, 0.33=triplet).' },
    noteName: { type: Type.STRING, description: 'Note pitch class e.g. C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B.' },
    octave: { type: Type.INTEGER, description: 'MIDI octave (2-6 for guitar, 1-3 for bass).' },
    technique: { type: Type.STRING, description: 'One of: none, hammer-on, pull-off, slide-up, slide-down, bend, vibrato, palm-mute, muted, harmonic.' },
    isRest: { type: Type.BOOLEAN },
    isTied: { type: Type.BOOLEAN },
    isTriplet: { type: Type.BOOLEAN },
    confidence: { type: Type.NUMBER, description: 'Confidence 0.0 to 1.0.' },
    chordLabel: { type: Type.STRING },
  },
  required: ['timestamp', 'durationBeats', 'noteName', 'octave', 'confidence'],
};

/**
 * Analyzes an audio buffer using Gemini 4 Hydrogen multimodal audio understanding
 * combined with DSP tempo/onset priors, returning structured chords, notes, rhythms, and parts.
 */
export async function transcribeAudioWithGemini(params: {
  audioBuffer: Buffer;
  mimeType: string;
  title: string;
  artist: string;
  durationSec: number;
  dspEstimatedBpm: number;
  dspOnsetCount: number;
  sourceType: 'youtube' | 'upload' | 'demo';
  sourceUrl?: string;
  thumbnailUrl?: string;
  audioUrl?: string;
}): Promise<SongTranscription> {
  const ai = createGeminiClient();
  const base64Audio = params.audioBuffer.toString('base64');

  const prompt = `Analyze this guitar/band audio recording ("${params.title}" by "${params.artist}", duration ${params.durationSec.toFixed(1)}s).
DSP pre-analysis detected ${params.dspOnsetCount} note/percussive onsets and an estimated tempo near ${params.dspEstimatedBpm} BPM.

Your task is accurate musical transcription for guitarists:
1. Determine true BPM (and any tempo changes), time signature (e.g. 4/4, 3/4, 6/8, 2/4), and key signature.
2. Identify song sections (Intro, Verse, Chorus, Bridge, Solo, Outro) with exact start/end timestamps.
3. Transcribe all chord changes with exact start/end timestamps, beats, chord quality (major, minor, 7, maj7, m7, dim, aug, sus2, sus4, 5), and confidence.
4. Transcribe separate playable parts (do not lump everything into one muddy track):
   - rhythmNotes: rhythm guitar chord roots/arpeggios/strums
   - leadNotes: lead guitar melodies/riffs
   - soloNotes: solo lines (if present, otherwise key melodic hooks)
   - bassNotes: bass guitar root/groove notes (octave 1-3)
5. Mark uncertain passages with confidence < 0.65 rather than guessing wildly. Cover the audio duration faithfully.`;

  let responseText = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: base64Audio,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are an expert audio transcription engineer and session guitarist. Output strictly valid JSON matching the schema with accurate timestamps, pitches, chords, and rhythmic durations.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              bpm: { type: Type.NUMBER },
              timeSignatureNumerator: { type: Type.INTEGER },
              timeSignatureDenominator: { type: Type.INTEGER },
              keySignature: { type: Type.STRING },
              analysisSummary: { type: Type.STRING },
              tempoChanges: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timestamp: { type: Type.NUMBER },
                    bpm: { type: Type.NUMBER },
                  },
                  required: ['timestamp', 'bpm'],
                },
              },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    startTime: { type: Type.NUMBER },
                    endTime: { type: Type.NUMBER },
                  },
                  required: ['name', 'startTime', 'endTime'],
                },
              },
              chords: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    root: { type: Type.STRING },
                    quality: { type: Type.STRING },
                    startTime: { type: Type.NUMBER },
                    endTime: { type: Type.NUMBER },
                    durationBeats: { type: Type.NUMBER },
                    sectionName: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                  },
                  required: ['name', 'root', 'quality', 'startTime', 'endTime', 'durationBeats', 'sectionName', 'confidence'],
                },
              },
              rhythmNotes: { type: Type.ARRAY, items: NOTE_SCHEMA },
              leadNotes: { type: Type.ARRAY, items: NOTE_SCHEMA },
              soloNotes: { type: Type.ARRAY, items: NOTE_SCHEMA },
              bassNotes: { type: Type.ARRAY, items: NOTE_SCHEMA },
            },
            required: [
              'bpm',
              'timeSignatureNumerator',
              'timeSignatureDenominator',
              'keySignature',
              'sections',
              'chords',
              'rhythmNotes',
              'leadNotes',
              'bassNotes',
            ],
          },
        },
      });
      responseText = (response.text ?? '').trim();
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE');
      if (isTransient && attempt === 0) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      throw toFriendlyGeminiError(err);
    }
  }

  if (!responseText) {
    throw new Error('The AI returned an empty transcription. Please try again or switch to Local DSP Only.');
  }

  let parsed: RawAiResponse;
  try {
    parsed = JSON.parse(responseText) as RawAiResponse;
  } catch {
    throw new Error('The AI returned an incomplete transcription. Please try again or switch to Local DSP Only.');
  }
  const bpm = Math.max(40, Math.min(240, Math.round(parsed.bpm || params.dspEstimatedBpm || 120)));
  const timeSignature: TimeSignature = {
    numerator: parsed.timeSignatureNumerator || 4,
    denominator: parsed.timeSignatureDenominator || 4,
  };
  const beatSec = 60 / bpm;
  const barSec = beatSec * ((timeSignature.numerator * 4) / timeSignature.denominator);

  const sections: SongSection[] = (parsed.sections || []).map((s, idx) => ({
    id: `sec-${idx}`,
    name: s.name || `Section ${idx + 1}`,
    startTime: Math.max(0, Number((s.startTime || 0).toFixed(2))),
    endTime: Math.max(0.5, Number((s.endTime || params.durationSec).toFixed(2))),
    barStart: Math.max(1, Math.floor((s.startTime || 0) / barSec) + 1),
    barEnd: Math.max(1, Math.ceil((s.endTime || params.durationSec) / barSec)),
  }));

  const chords: ChordEvent[] = (parsed.chords || []).map((c, idx) => {
    const conf = Math.max(0.1, Math.min(1, c.confidence ?? 0.8));
    return {
      id: `chord-${idx}`,
      name: c.name || c.root || 'C',
      root: c.root || 'C',
      quality: c.quality || 'major',
      startTime: Math.max(0, Number((c.startTime || 0).toFixed(3))),
      endTime: Math.max(0.2, Number((c.endTime || 2).toFixed(3))),
      durationBeats: Math.max(0.5, Number((c.durationBeats || 4).toFixed(2))),
      sectionName: c.sectionName || sections[0]?.name || 'Main',
      confidence: Number(conf.toFixed(2)),
      confirmed: conf >= 0.7,
    };
  });

  const rhythmNotes = mapAiNotes(parsed.rhythmNotes, bpm, 'rhythm');
  const leadNotes = mapAiNotes(parsed.leadNotes, bpm, 'lead');
  const soloNotes = mapAiNotes(
    parsed.soloNotes && parsed.soloNotes.length > 0 ? parsed.soloNotes : parsed.leadNotes,
    bpm,
    'solo'
  );
  const bassNotes = mapAiNotes(parsed.bassNotes, bpm, 'bass');

  // Full Guitar Arrangement merges rhythm + lead without duplicate timestamps on identical strings
  const combinedRaw = [...rhythmNotes, ...leadNotes].sort((a, b) => a.timestamp - b.timestamp);
  const fullNotes = optimizeGuitarFingerings(combinedRaw, 'standard', 0, 'full');

  return {
    id: `song-${Date.now()}`,
    title: params.title,
    artist: params.artist,
    sourceType: params.sourceType,
    sourceUrl: params.sourceUrl,
    thumbnailUrl: params.thumbnailUrl,
    audioUrl: params.audioUrl,
    durationSec: Number(params.durationSec.toFixed(2)),
    bpm,
    tempoChanges: parsed.tempoChanges ?? [],
    timeSignature,
    keySignature: parsed.keySignature || 'C Major',
    tuningId: 'standard',
    capo: 0,
    analysisSource: 'gemini-ai',
    analysisSummary: parsed.analysisSummary || 'Transcribed with Gemini audio analysis and DSP timing priors.',
    sections:
      sections.length > 0
        ? sections
        : [
            {
              id: 'sec-0',
              name: 'Full Track',
              startTime: 0,
              endTime: params.durationSec,
              barStart: 1,
              barEnd: Math.max(1, Math.ceil(params.durationSec / barSec)),
            },
          ],
    chords,
    parts: {
      full: fullNotes,
      rhythm: rhythmNotes,
      lead: leadNotes,
      solo: soloNotes,
      bass: bassNotes,
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
