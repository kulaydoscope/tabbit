import test from 'node:test';
import assert from 'node:assert/strict';
import { getChordVoicing } from './chords';
import {
  decodeSharePayload,
  encodeSharePayload,
  exportToAsciiTab,
  exportToMidiBytes,
  exportToMusicXml,
} from './exporters';
import {
  buildMeasuresFromNotes,
  classifyNoteDivision,
  getSubdivisionLabels,
} from './rhythmEngine';
import { midiToNoteInfo, optimizeGuitarFingerings } from './tabGenerator';
import { isValidYouTubeUrl, parseYouTubeUrl } from './youtube';
import {
  decodeWavPcm,
  detectChordFromSegment,
  detectOnsets,
  detectPitchYin,
  encodeWavPcm,
  estimateTempoBpm,
} from '../../server/audio/dsp';
import { buildDemoTrackData } from '../../server/audio/demoTracks';

test('YouTube URL parser validates standard, short, and invalid links', () => {
  const std = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s');
  assert.equal(std.valid, true);
  assert.equal(std.videoId, 'dQw4w9WgXcQ');

  const short = parseYouTubeUrl('youtu.be/abc123XYZ89');
  assert.equal(short.valid, true);
  assert.equal(short.videoId, 'abc123XYZ89');

  assert.equal(isValidYouTubeUrl('https://example.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(isValidYouTubeUrl('not a url'), false);
});

test('Chord voicing generator produces accurate open and movable chord diagrams', () => {
  const am = getChordVoicing('Am');
  assert.deepEqual(am.frets, [-1, 0, 2, 2, 1, 0]);
  assert.ok(am.notes.includes('A') && am.notes.includes('C') && am.notes.includes('E'));

  const fSharpMinor = getChordVoicing('F#m');
  assert.equal(fSharpMinor.frets[0], 2); // 2nd fret E-shape barre
  assert.ok(fSharpMinor.barre !== undefined);

  const d7 = getChordVoicing('D7');
  assert.deepEqual(d7.frets, [-1, -1, 0, 2, 1, 2]);
});

test('Rhythm engine generates accurate beat subdivisions and bar quantization', () => {
  const labels8th = getSubdivisionLabels({ numerator: 4, denominator: 4 }, '8th');
  assert.deepEqual(labels8th, ['1', '&', '2', '&', '3', '&', '4', '&']);

  const labels16th = getSubdivisionLabels({ numerator: 4, denominator: 4 }, '16th');
  assert.equal(labels16th.length, 16);
  assert.deepEqual(labels16th.slice(0, 4), ['1', 'e', '&', 'a']);

  const labels68 = getSubdivisionLabels({ numerator: 6, denominator: 8 }, '8th');
  assert.deepEqual(labels68, ['1', '2', '3', '4', '5', '6']);

  assert.equal(classifyNoteDivision(1.0).division, 'quarter');
  assert.equal(classifyNoteDivision(0.5).division, 'eighth');
  assert.equal(classifyNoteDivision(0.33, false, true).division, 'triplet-eighth');
  assert.equal(classifyNoteDivision(1.0, true).division, 'rest');
});

test('Ergonomic fingering optimizer chooses comfortable positions and respects Capo & Drop D', () => {
  const notes = [40, 45, 50, 55].map((midi, idx) => ({
    id: `n-${idx}`,
    timestamp: idx * 0.5,
    durationSec: 0.5,
    durationBeats: 1,
    division: 'quarter' as const,
    midi,
    ...midiToNoteInfo(midi),
    stringIndex: 0,
    fret: 0,
    technique: 'none' as const,
    confidence: 0.9,
    confirmed: true,
  }));

  const standard = optimizeGuitarFingerings(notes, 'standard', 0, 'full');
  assert.equal(standard[0].stringIndex, 5); // Low E string
  assert.equal(standard[0].fret, 0);

  // Drop D lowers 6th string to MIDI 38 (D2), so MIDI 40 (E2) becomes fret 2 on 6th string
  const dropD = optimizeGuitarFingerings(notes, 'drop-d', 0, 'full');
  assert.equal(dropD[0].stringIndex, 5);
  assert.equal(dropD[0].fret, 2);

  // Capo 2 raises open E (40) to 42 (F#2), so MIDI 45 (A2) on 5th string (open=45+2=47) moves to 6th string fret 3 (42+3=45)
  const capo2 = optimizeGuitarFingerings([notes[1]], 'standard', 2, 'full');
  assert.equal(capo2[0].stringIndex, 5);
  assert.equal(capo2[0].fret, 3);
});

test('DSP WAV encode/decode, YIN pitch detection, onset detection, and chord recognition work accurately', () => {
  const sampleRate = 22050;
  const dur = 1.0;
  const len = sampleRate * dur;
  const a4Wave = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    a4Wave[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
  }

  const wavBuf = encodeWavPcm(a4Wave, sampleRate);
  const decoded = decodeWavPcm(wavBuf);
  assert.equal(decoded.sampleRate, sampleRate);
  assert.ok(Math.abs(decoded.durationSec - 1.0) < 0.01);

  const yin = detectPitchYin(decoded.samples.subarray(0, 2048), sampleRate);
  assert.ok(Math.abs(yin.freq - 440) < 4, `Expected ~440Hz, got ${yin.freq}`);
  assert.ok(yin.confidence > 0.85);

  // Synthesize C major triad (C4=261.63, E4=329.63, G4=392.00)
  const cMaj = new Float32Array(sampleRate * 0.5);
  for (let i = 0; i < cMaj.length; i++) {
    cMaj[i] =
      0.3 * Math.sin((2 * Math.PI * 261.63 * i) / sampleRate) +
      0.3 * Math.sin((2 * Math.PI * 329.63 * i) / sampleRate) +
      0.3 * Math.sin((2 * Math.PI * 392.0 * i) / sampleRate);
  }
  const chord = detectChordFromSegment(cMaj, sampleRate);
  assert.equal(chord.name, 'C');

  // Verify onset & BPM detection on demo track WAV
  const { wavBuffer: demoWav } = buildDemoTrackData('midnight-fingerstyle', '/api/audio/stream/test.wav');
  const demoDecoded = decodeWavPcm(demoWav);
  const onsets = detectOnsets(demoDecoded.samples, demoDecoded.sampleRate);
  assert.ok(onsets.length >= 10, `Expected >=10 onsets, got ${onsets.length}`);
  const estBpm = estimateTempoBpm(onsets, 96);
  assert.ok(estBpm >= 70 && estBpm <= 160);
});

test('Exporters generate valid ASCII tab, MIDI binary, MusicXML, and Share round-trip', () => {
  const { transcription } = buildDemoTrackData('midnight-fingerstyle', '/api/audio/stream/demo.wav');
  const measures = buildMeasuresFromNotes({
    notes: transcription.parts.full,
    chords: transcription.chords,
    sections: transcription.sections,
    bpm: transcription.bpm,
    timeSignature: transcription.timeSignature,
    durationSec: transcription.durationSec,
    subdivisionView: '8th',
  });
  assert.equal(measures.length, 8);

  const ascii = exportToAsciiTab(transcription, 'full', '8th');
  assert.ok(ascii.includes('Midnight Fingerpicking Etude'));
  assert.ok(ascii.includes('Am'));

  const midi = exportToMidiBytes(transcription, 'full');
  assert.equal(String.fromCharCode(midi[0], midi[1], midi[2], midi[3]), 'MThd');

  const xml = exportToMusicXml(transcription, 'full');
  assert.ok(xml.includes('<score-partwise'));
  assert.ok(xml.includes('<fret>'));

  const encoded = encodeSharePayload(transcription);
  const decoded = decodeSharePayload(encoded);
  assert.ok(decoded !== null);
  assert.equal(decoded.title, transcription.title);
});
