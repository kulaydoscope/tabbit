import { freqToMidi, midiToNoteInfo, optimizeGuitarFingerings } from '../../src/lib/tabGenerator.ts';
import { classifyNoteDivision } from '../../src/lib/rhythmEngine.ts';
import type {
  ChordEvent,
  InstrumentPart,
  SongSection,
  SongTranscription,
  TabNote,
  TimeSignature,
} from '../../src/types/music.ts';

const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export interface DecodedWav {
  sampleRate: number;
  channels: number;
  samples: Float32Array;
  durationSec: number;
}

export function decodeWavPcm(buffer: Buffer): DecodedWav {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') {
    throw new Error('Invalid WAV header');
  }

  let offset = 12;
  let sampleRate = 44100;
  let channels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      channels = buffer.readUInt16LE(offset + 10);
      sampleRate = buffer.readUInt32LE(offset + 12);
      bitsPerSample = buffer.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buffer.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('WAV data chunk not found');
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameCount = Math.floor(dataSize / (bytesPerSample * channels));
  const samples = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataOffset + (i * channels + ch) * bytesPerSample;
      if (bitsPerSample === 16) {
        sum += buffer.readInt16LE(pos) / 32768;
      } else if (bitsPerSample === 32) {
        sum += buffer.readFloatLE(pos);
      } else if (bitsPerSample === 8) {
        sum += (buffer.readUInt8(pos) - 128) / 128;
      }
    }
    samples[i] = sum / channels;
  }

  return {
    sampleRate,
    channels,
    samples,
    durationSec: frameCount / sampleRate,
  };
}

export function encodeWavPcm(samples: Float32Array, sampleRate = 22050): Buffer {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

/**
 * Energy-flux onset detector on 20ms hop frames.
 */
export function detectOnsets(
  samples: Float32Array,
  sampleRate: number,
  minIntervalSec = 0.11
): number[] {
  const hopSize = Math.max(128, Math.round(sampleRate * 0.02));
  const winSize = hopSize * 2;
  const frameCount = Math.floor((samples.length - winSize) / hopSize);
  if (frameCount <= 2) return [];

  const energies = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    const start = i * hopSize;
    let sum = 0;
    for (let j = 0; j < winSize; j++) {
      const s = samples[start + j];
      sum += s * s;
    }
    energies[i] = Math.sqrt(sum / winSize);
  }

  // Compute positive half-wave rectified energy flux
  const flux = new Float32Array(frameCount);
  let meanFlux = 0;
  for (let i = 1; i < frameCount; i++) {
    const diff = Math.max(0, energies[i] - energies[i - 1]);
    flux[i] = diff;
    meanFlux += diff;
  }
  meanFlux /= frameCount;

  const threshold = Math.max(0.008, meanFlux * 2.1);
  const onsets: number[] = [];
  let lastOnsetTime = -minIntervalSec;

  for (let i = 1; i < frameCount - 1; i++) {
    if (
      flux[i] > threshold &&
      flux[i] >= flux[i - 1] &&
      flux[i] > flux[i + 1] &&
      energies[i] > 0.015
    ) {
      const t = (i * hopSize) / sampleRate;
      if (t - lastOnsetTime >= minIntervalSec) {
        onsets.push(Number(t.toFixed(3)));
        lastOnsetTime = t;
      }
    }
  }

  return onsets;
}

/**
 * Estimates BPM using inter-onset interval (IOI) histogram weighted around 70-170 BPM.
 */
export function estimateTempoBpm(onsets: number[], fallbackBpm = 110): number {
  if (onsets.length < 4) return fallbackBpm;

  const bins = new Float32Array(201); // 50 to 250 BPM
  for (let i = 0; i < onsets.length; i++) {
    for (let j = i + 1; j < Math.min(onsets.length, i + 6); j++) {
      const dt = onsets[j] - onsets[i];
      if (dt <= 0.15 || dt > 2.5) continue;
      let bpm = 60 / dt;
      while (bpm < 72) bpm *= 2;
      while (bpm > 168) bpm /= 2;
      const idx = Math.round(bpm);
      if (idx >= 50 && idx <= 200) {
        bins[idx] += 1;
        if (idx > 50) bins[idx - 1] += 0.4;
        if (idx < 200) bins[idx + 1] += 0.4;
      }
    }
  }

  let bestBpm = fallbackBpm;
  let bestScore = 0;
  for (let b = 60; b <= 180; b++) {
    if (bins[b] > bestScore) {
      bestScore = bins[b];
      bestBpm = b;
    }
  }
  return bestScore > 0 ? bestBpm : fallbackBpm;
}

/**
 * YIN fundamental frequency estimator returning frequency (Hz) and confidence [0..1].
 */
export function detectPitchYin(
  frame: Float32Array,
  sampleRate: number,
  minFreq = 65,
  maxFreq = 1100
): { freq: number; confidence: number } {
  const halfLen = Math.floor(frame.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfLen - 1, Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau) return { freq: 0, confidence: 0 };

  // Check RMS amplitude first
  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.01) return { freq: 0, confidence: 0 };

  const diff = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let j = 0; j < halfLen; j++) {
      const d = frame[j] - frame[j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalized difference
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  let bestTau = -1;
  let minVal = 1;
  const threshold = 0.2;

  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      bestTau = tau;
      minVal = cmndf[tau];
      break;
    }
    if (cmndf[tau] < minVal) {
      minVal = cmndf[tau];
      bestTau = tau;
    }
  }

  if (bestTau <= 0) return { freq: 0, confidence: 0 };
  const confidence = Math.max(0, Math.min(1, 1 - minVal));
  if (confidence < 0.35) return { freq: 0, confidence };

  return {
    freq: sampleRate / bestTau,
    confidence,
  };
}

/**
 * Computes 12-pitch-class chromagram using Goertzel resonators across guitar octaves (E2-E5)
 * and scores major/minor/7th chord templates.
 */
export function detectChordFromSegment(
  samples: Float32Array,
  sampleRate: number
): { name: string; root: string; quality: string; confidence: number } {
  const chroma = new Float32Array(12);
  const len = Math.min(samples.length, Math.round(sampleRate * 0.5));
  if (len < 256) {
    return { name: 'C', root: 'C', quality: 'major', confidence: 0.3 };
  }

  for (let midi = 40; midi <= 76; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const omega = (2 * Math.PI * freq) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let q1 = 0;
    let q2 = 0;
    for (let i = 0; i < len; i++) {
      const q0 = coeff * q1 - q2 + samples[i];
      q2 = q1;
      q1 = q0;
    }
    const power = Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
    chroma[midi % 12] += Math.sqrt(power);
  }

  let maxChroma = 0;
  for (let i = 0; i < 12; i++) {
    if (chroma[i] > maxChroma) maxChroma = chroma[i];
  }
  if (maxChroma === 0) {
    return { name: 'N.C.', root: 'C', quality: 'major', confidence: 0.2 };
  }
  for (let i = 0; i < 12; i++) chroma[i] /= maxChroma;

  const templates: Array<{ suffix: string; quality: string; intervals: number[] }> = [
    { suffix: '', quality: 'major', intervals: [0, 4, 7] },
    { suffix: 'm', quality: 'minor', intervals: [0, 3, 7] },
    { suffix: '7', quality: 'dominant7', intervals: [0, 4, 7, 10] },
    { suffix: 'm7', quality: 'minor7', intervals: [0, 3, 7, 10] },
    { suffix: 'sus4', quality: 'sus4', intervals: [0, 5, 7] },
  ];

  let bestName = 'C';
  let bestRoot = 'C';
  let bestQuality = 'major';
  let bestScore = -Infinity;

  for (let rootPc = 0; rootPc < 12; rootPc++) {
    for (const tmpl of templates) {
      let score = 0;
      const inChord = new Set(tmpl.intervals.map((iv) => (rootPc + iv) % 12));
      for (let pc = 0; pc < 12; pc++) {
        score += inChord.has(pc) ? chroma[pc] : -chroma[pc] * 0.45;
      }
      score /= tmpl.intervals.length;
      if (score > bestScore) {
        bestScore = score;
        bestRoot = PITCH_NAMES[rootPc];
        bestQuality = tmpl.quality;
        bestName = `${bestRoot}${tmpl.suffix}`;
      }
    }
  }

  const confidence = Math.max(0.25, Math.min(0.95, 0.45 + bestScore * 0.55));
  return { name: bestName, root: bestRoot, quality: bestQuality, confidence };
}

export function extractDspSummary(wavBuffer: Buffer): {
  durationSec: number;
  estimatedBpm: number;
  onsets: number[];
  sampleRate: number;
} {
  const decoded = decodeWavPcm(wavBuffer);
  const onsets = detectOnsets(decoded.samples, decoded.sampleRate);
  const estimatedBpm = estimateTempoBpm(onsets, 110);
  return {
    durationSec: decoded.durationSec,
    estimatedBpm,
    onsets,
    sampleRate: decoded.sampleRate,
  };
}

/**
 * Full pure-DSP local audio transcription fallback (explicitly labeled as DSP-local).
 */
export function runLocalDspTranscription(params: {
  wavBuffer: Buffer;
  title: string;
  artist: string;
  sourceType: 'youtube' | 'upload' | 'demo';
  sourceUrl?: string;
  thumbnailUrl?: string;
  audioUrl?: string;
}): SongTranscription {
  const { wavBuffer, title, artist, sourceType, sourceUrl, thumbnailUrl, audioUrl } = params;
  const { sampleRate, samples, durationSec } = decodeWavPcm(wavBuffer);
  const onsets = detectOnsets(samples, sampleRate, 0.14);
  const bpm = estimateTempoBpm(onsets, 108);
  const timeSignature: TimeSignature = { numerator: 4, denominator: 4 };
  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;

  // Analyze notes at each onset using YIN
  const winLen = Math.min(4096, Math.round(sampleRate * 0.12));
  const rawNotes: TabNote[] = [];

  const effectiveOnsets =
    onsets.length > 0
      ? onsets
      : Array.from({ length: Math.max(4, Math.floor(durationSec / beatSec)) }, (_, i) => i * beatSec);

  for (let i = 0; i < effectiveOnsets.length; i++) {
    const t = effectiveOnsets[i];
    const nextT = i + 1 < effectiveOnsets.length ? effectiveOnsets[i + 1] : Math.min(durationSec, t + beatSec);
    const durSec = Math.max(0.12, Math.min(barSec, nextT - t));
    const durBeats = durSec / beatSec;

    const startSample = Math.min(samples.length - winLen - 1, Math.max(0, Math.round((t + 0.02) * sampleRate)));
    if (startSample + winLen >= samples.length) continue;

    const frame = samples.subarray(startSample, startSample + winLen);
    const { freq, confidence } = detectPitchYin(frame, sampleRate);
    if (freq <= 0) continue;

    const midi = Math.max(40, Math.min(86, freqToMidi(freq)));
    const { noteName, octave } = midiToNoteInfo(midi);
    const { division, isDotted, isTriplet } = classifyNoteDivision(durBeats);

    rawNotes.push({
      id: `dsp-n-${i}`,
      timestamp: Number(t.toFixed(3)),
      durationSec: Number(durSec.toFixed(3)),
      durationBeats: Number(durBeats.toFixed(2)),
      division,
      midi,
      noteName,
      octave,
      stringIndex: 2,
      fret: 0,
      technique: 'none',
      isDotted,
      isTriplet,
      confidence: Number(confidence.toFixed(2)),
      confirmed: confidence >= 0.72,
    });
  }

  // Analyze chords per bar
  const totalBars = Math.max(1, Math.ceil(durationSec / barSec));
  const chords: ChordEvent[] = [];
  for (let b = 0; b < totalBars; b++) {
    const startT = b * barSec;
    const endT = Math.min(durationSec, (b + 1) * barSec);
    const startIdx = Math.round(startT * sampleRate);
    const endIdx = Math.min(samples.length, Math.round(endT * sampleRate));
    const seg = samples.subarray(startIdx, endIdx);
    const chord = detectChordFromSegment(seg, sampleRate);
    chords.push({
      id: `dsp-c-${b}`,
      name: chord.name,
      root: chord.root,
      quality: chord.quality,
      startTime: Number(startT.toFixed(3)),
      endTime: Number(endT.toFixed(3)),
      durationBeats: 4,
      sectionName: b < 4 ? 'Intro' : b < 12 ? 'Verse' : 'Chorus',
      confidence: Number(chord.confidence.toFixed(2)),
      confirmed: chord.confidence >= 0.72,
    });
  }

  const fullNotes = optimizeGuitarFingerings(rawNotes, 'standard', 0, 'full');
  const leadNotes = optimizeGuitarFingerings(
    rawNotes.filter((_, i) => i % 2 === 0 || rawNotes[i].midi >= 55),
    'standard',
    0,
    'lead'
  );
  const rhythmNotes = optimizeGuitarFingerings(
    chords.map((c, idx) => ({
      id: `dsp-r-${idx}`,
      timestamp: c.startTime,
      durationSec: c.endTime - c.startTime,
      durationBeats: 4,
      division: 'whole',
      midi: 48,
      noteName: c.root,
      octave: 3,
      stringIndex: 4,
      fret: 3,
      technique: 'none',
      confidence: c.confidence,
      confirmed: c.confirmed,
      chordLabel: c.name,
    })),
    'standard',
    0,
    'rhythm'
  );
  const bassNotes = optimizeGuitarFingerings(
    chords.map((c, idx) => ({
      id: `dsp-b-${idx}`,
      timestamp: c.startTime,
      durationSec: Math.min(1.5, c.endTime - c.startTime),
      durationBeats: 2,
      division: 'half',
      midi: 36 + (PITCH_NAMES.indexOf(c.root) >= 0 ? PITCH_NAMES.indexOf(c.root) : 0),
      noteName: c.root,
      octave: 2,
      stringIndex: 2,
      fret: 0,
      technique: 'none',
      confidence: c.confidence,
      confirmed: c.confirmed,
    })),
    'bass-standard',
    0,
    'bass'
  );

  const sections: SongSection[] = [
    {
      id: 'sec-1',
      name: 'Main Section',
      startTime: 0,
      endTime: Number(durationSec.toFixed(2)),
      barStart: 1,
      barEnd: totalBars,
    },
  ];

  const keySignature = chords[0]?.name || 'C Major';

  return {
    id: `song-${Date.now()}`,
    title,
    artist,
    sourceType,
    sourceUrl,
    thumbnailUrl,
    audioUrl,
    durationSec: Number(durationSec.toFixed(2)),
    bpm,
    tempoChanges: [],
    timeSignature,
    keySignature,
    tuningId: 'standard',
    capo: 0,
    analysisSource: 'dsp-local',
    analysisSummary: 'Analyzed using local onset, YIN pitch, and chromagram DSP.',
    sections,
    chords,
    parts: {
      full: fullNotes,
      rhythm: rhythmNotes,
      lead: leadNotes,
      solo: leadNotes.filter((n) => n.midi >= 60),
      bass: bassNotes,
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
