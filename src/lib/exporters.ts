import { jsPDF } from 'jspdf';
import type {
  InstrumentPart,
  Measure,
  SongTranscription,
  SubdivisionView,
} from '../types/music';
import { buildMeasuresFromNotes, formatTechniqueTag } from './rhythmEngine';
import { TUNINGS } from './tabGenerator';

/**
 * Generates clean, fixed-width plain-text ASCII guitar tablature.
 */
export function exportToAsciiTab(
  song: SongTranscription,
  part: InstrumentPart = 'full',
  subdivisionView: SubdivisionView = '8th'
): string {
  const effectiveTuningId =
    part === 'bass'
      ? 'bass-standard'
      : song.tuningId === 'bass-standard'
        ? 'standard'
        : song.tuningId;
  const tuning = TUNINGS[effectiveTuningId];
  const notes = song.parts[part] ?? song.parts.full ?? [];
  const measures = buildMeasuresFromNotes({
    notes,
    chords: song.chords,
    sections: song.sections,
    bpm: song.bpm,
    timeSignature: song.timeSignature,
    durationSec: song.durationSec,
    subdivisionView,
  });

  const lines: string[] = [
    `${song.title} — ${song.artist}`,
    `Tempo: ${Math.round(song.bpm)} BPM | Time: ${song.timeSignature.numerator}/${song.timeSignature.denominator} | Key: ${song.keySignature} | Tuning: ${tuning.label}${song.capo > 0 ? ` | Capo: ${song.capo}` : ''}`,
    `Part: ${part.toUpperCase()}`,
    '',
  ];

  const barsPerLine = 4;
  for (let i = 0; i < measures.length; i += barsPerLine) {
    const chunk = measures.slice(i, i + barsPerLine);
    const sectionHeader = chunk.find((m) => m.sectionName)?.sectionName;
    if (sectionHeader) {
      lines.push(`[${sectionHeader}]`);
    }

    // Chord line
    let chordRow = '  ';
    let gridRow = '  ';
    const stringRows = tuning.stringLabels.map((lbl) => `${lbl.padEnd(2, ' ')}|`);

    for (const m of chunk) {
      const chordText = m.chordName ? m.chordName : '';
      let barChordSeg = '';
      let barGridSeg = '';
      const barStringSegs = tuning.stringLabels.map(() => '');

      for (const slot of m.slots) {
        const fretTokens = tuning.stringLabels.map((_, sIdx) => {
          const n = slot.notes.find((note) => note.stringIndex === sIdx);
          if (!n || n.isRest) return '--';
          const fretStr = n.fret < 0 ? 'x' : String(n.fret);
          const tech = formatTechniqueTag(n.technique);
          return `${fretStr}${tech}`;
        });

        const colWidth = Math.max(3, ...fretTokens.map((t) => t.length + 1));
        barGridSeg += slot.beatLabel.padEnd(colWidth, ' ');

        for (let sIdx = 0; sIdx < tuning.stringLabels.length; sIdx++) {
          barStringSegs[sIdx] += fretTokens[sIdx].padEnd(colWidth, '-');
        }
      }

      barChordSeg = chordText.padEnd(barGridSeg.length, ' ');
      chordRow += `${barChordSeg} `;
      gridRow += `${barGridSeg}|`;
      for (let sIdx = 0; sIdx < tuning.stringLabels.length; sIdx++) {
        stringRows[sIdx] += `${barStringSegs[sIdx]}|`;
      }
    }

    lines.push(chordRow.trimEnd());
    lines.push(...stringRows);
    lines.push(gridRow.trimEnd());
    lines.push('');
  }

  return lines.join('\n');
}

function writeVarLen(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

/**
 * Generates a real binary Standard MIDI File (.mid) Type 0 for the selected part.
 */
export function exportToMidiBytes(
  song: SongTranscription,
  part: InstrumentPart = 'full'
): Uint8Array {
  const ticksPerBeat = 480;
  const bpm = Math.max(30, Math.min(300, song.bpm || 120));
  const microsecondsPerBeat = Math.round(60_000_000 / bpm);
  const notes = (song.parts[part] ?? song.parts.full ?? []).filter((n) => !n.isRest && n.fret >= 0);

  interface MidiEvent {
    tick: number;
    data: number[];
  }

  const events: MidiEvent[] = [];

  // Tempo meta event (FF 51 03 tt tt tt)
  events.push({
    tick: 0,
    data: [
      0xff,
      0x51,
      0x03,
      (microsecondsPerBeat >> 16) & 0xff,
      (microsecondsPerBeat >> 8) & 0xff,
      microsecondsPerBeat & 0xff,
    ],
  });

  // Program change: 25 = Acoustic Guitar (steel) or 33 = Electric Bass (finger)
  const program = part === 'bass' ? 33 : part === 'lead' || part === 'solo' ? 27 : 25;
  events.push({ tick: 0, data: [0xc0, program] });

  const beatsPerSec = bpm / 60;
  for (const note of notes) {
    const startTick = Math.max(0, Math.round(note.timestamp * beatsPerSec * ticksPerBeat));
    const durTicks = Math.max(60, Math.round(note.durationSec * beatsPerSec * ticksPerBeat));
    const pitch = Math.max(24, Math.min(108, Math.round(note.midi)));
    const velocity = Math.round(70 + note.confidence * 45);
    events.push({ tick: startTick, data: [0x90, pitch, velocity] });
    events.push({ tick: startTick + durTicks, data: [0x80, pitch, 0x00] });
  }

  events.sort((a, b) => a.tick - b.tick);

  const trackBytes: number[] = [];
  let prevTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    trackBytes.push(...writeVarLen(delta), ...ev.data);
  }
  // End of track
  trackBytes.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header length
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ticksPerBeat >> 8) & 0xff,
    ticksPerBeat & 0xff,
  ];

  const len = trackBytes.length;
  const trackHeader = [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (len >> 24) & 0xff,
    (len >> 16) & 0xff,
    (len >> 8) & 0xff,
    len & 0xff,
  ];

  return new Uint8Array([...header, ...trackHeader, ...trackBytes]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates MusicXML (.musicxml) with guitar tablature technical tags (string & fret),
 * directly importable into Guitar Pro 7/8, MuseScore, TuxGuitar, and Songsterr.
 */
export function exportToMusicXml(
  song: SongTranscription,
  part: InstrumentPart = 'full'
): string {
  const effectiveTuningId =
    part === 'bass'
      ? 'bass-standard'
      : song.tuningId === 'bass-standard'
        ? 'standard'
        : song.tuningId;
  const tuning = TUNINGS[effectiveTuningId];
  const notes = song.parts[part] ?? song.parts.full ?? [];
  const measures = buildMeasuresFromNotes({
    notes,
    chords: song.chords,
    sections: song.sections,
    bpm: song.bpm,
    timeSignature: song.timeSignature,
    durationSec: song.durationSec,
    subdivisionView: '16th',
  });

  const divisions = 4; // 4 divisions per quarter note = 16th note precision
  const stepNames = ['C', 'C', 'D', 'E', 'E', 'F', 'F', 'G', 'A', 'A', 'B', 'B'];
  const alters = [0, 1, 0, -1, 0, 0, 1, 0, -1, 0, -1, 0];

  const measureXml = measures
    .map((m, idx) => {
      const attrs =
        idx === 0
          ? `<attributes>
        <divisions>${divisions}</divisions>
        <time>
          <beats>${song.timeSignature.numerator}</beats>
          <beat-type>${song.timeSignature.denominator}</beat-type>
        </time>
        <clef>
          <sign>TAB</sign>
          <line>5</line>
        </clef>
        <staff-details>
          <staff-lines>${tuning.openMidi.length}</staff-lines>
        </staff-details>
      </attributes>
      <sound tempo="${Math.round(song.bpm)}"/>`
          : '';

      const noteItems =
        m.notes.length > 0
          ? m.notes
              .map((n) => {
                const dur = Math.max(1, Math.round(n.durationBeats * divisions));
                if (n.isRest) {
                  return `<note><rest/><duration>${dur}</duration><type>quarter</type></note>`;
                }
                const pc = ((Math.round(n.midi) % 12) + 12) % 12;
                const oct = Math.floor(Math.round(n.midi) / 12) - 1;
                return `<note>
        <pitch>
          <step>${stepNames[pc]}</step>
          ${alters[pc] !== 0 ? `<alter>${alters[pc]}</alter>` : ''}
          <octave>${oct}</octave>
        </pitch>
        <duration>${dur}</duration>
        <notations>
          <technical>
            <string>${n.stringIndex + 1}</string>
            <fret>${Math.max(0, n.fret)}</fret>
          </technical>
        </notations>
      </note>`;
              })
              .join('\n')
          : `<note><rest/><duration>${song.timeSignature.numerator * divisions}</duration><type>whole</type></note>`;

      return `<measure number="${m.barNumber}">
      ${attrs}
      ${noteItems}
    </measure>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1">
  <work>
    <work-title>${escapeXml(song.title)}</work-title>
  </work>
  <identification>
    <creator type="composer">${escapeXml(song.artist)}</creator>
  </identification>
  <part-list>
    <score-part id="P1">
      <part-name>${escapeXml(part.toUpperCase())} Guitar</part-name>
    </score-part>
  </part-list>
  <part id="P1">
    ${measureXml}
  </part>
</score-partwise>`;
}

/**
 * Exports a clean multi-page PDF sheet using jsPDF.
 */
export function exportToPdf(
  song: SongTranscription,
  part: InstrumentPart = 'full',
  subdivisionView: SubdivisionView = '8th'
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const ascii = exportToAsciiTab(song, part, subdivisionView);
  const lines = ascii.split('\n');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(song.title, 40, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(90, 95, 110);
  doc.text(
    `${song.artist} · ${Math.round(song.bpm)} BPM · ${song.timeSignature.numerator}/${song.timeSignature.denominator} · Key of ${song.keySignature}`,
    40,
    66
  );

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(20, 24, 35);

  let y = 94;
  for (let i = 3; i < lines.length; i++) {
    if (y > 790) {
      doc.addPage();
      y = 48;
    }
    doc.text(lines[i], 40, y);
    y += 12;
  }

  const safeName = song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  doc.save(`${safeName || 'tabbit'}-${part}.pdf`);
}

export function encodeSharePayload(song: SongTranscription): string {
  // Compact subset for URL hash sharing without huge audio buffers
  const compact = {
    ...song,
    audioUrl: song.sourceType === 'demo' ? song.audioUrl : undefined,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeSharePayload(encoded: string): SongTranscription | null {
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as SongTranscription;
    if (!parsed || !parsed.title || !parsed.parts) return null;
    return parsed;
  } catch {
    return null;
  }
}
