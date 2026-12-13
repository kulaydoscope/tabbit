let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) sharedCtx = new Ctx();
  }
  if (sharedCtx && sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/**
 * Plays a quick warm plucked guitar preview tone for a given MIDI note
 * when clicking frets on the visual fretboard or auditioning notes.
 */
export function playPluckedMidiNote(midi: number, durationSec = 0.65): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const freq = 440 * Math.pow(2, (midi - 69) / 12);
  const now = ctx.currentTime;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, now);

  osc2.type = 'sawtooth';
  osc2.frequency.setValueAtTime(freq, now);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(4800, freq * 7), now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.6), now + durationSec);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.18, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + durationSec + 0.02);
  osc2.stop(now + durationSec + 0.02);
}
