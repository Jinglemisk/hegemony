import type { StingerTone } from "./types";

/**
 * Subtle acoustic Ancient Greek ceremony stingers synthesized via Web Audio API
 * (plucked lyre/kithara harmonics + soft skin tympanon resonance — never brass).
 * Played gently over the ducked musical bed when headline moments reveal.
 */
export function playCeremonyStinger(
  ctx: AudioContext,
  destination: AudioNode,
  tone: StingerTone,
  volume: number,
): void {
  if (volume <= 0.001 || ctx.state !== "running") return;
  const now = ctx.currentTime + 0.02;
  const bus = ctx.createGain();
  bus.gain.setValueAtTime(Math.min(0.45, volume * 0.42), now);
  bus.connect(destination);

  if (tone === "gift") {
    // Ascending open Greek lyre harmonic cadence (D4 - A4 - E5)
    pluckTone(ctx, bus, 293.66, now, 1.4, 0.32);
    pluckTone(ctx, bus, 440.0, now + 0.12, 1.5, 0.28);
    pluckTone(ctx, bus, 659.25, now + 0.24, 1.8, 0.24);
  } else if (tone === "wound") {
    // Solemn low tympanon resonance + minor-second Phrygian kithara fifth (E3 - F3 - B2)
    drumThump(ctx, bus, 108, 66, now, 0.55, 0.42);
    pluckTone(ctx, bus, 164.81, now + 0.04, 1.6, 0.3);
    pluckTone(ctx, bus, 174.61, now + 0.2, 1.7, 0.22);
  } else if (tone === "triumph") {
    // A tympanon roll of three under a climbing lyre, home on a strummed D major chord as
    // the camera reaches the winner's city.
    drumThump(ctx, bus, 124, 82, now, 0.4, 0.26);
    drumThump(ctx, bus, 124, 82, now + 0.5, 0.4, 0.26);
    [293.66, 369.99, 440.0, 587.33, 739.99].forEach((freq, i) =>
      pluckTone(ctx, bus, freq, now + 0.03 + i * 0.25, 1.4, 0.24),
    );
    drumThump(ctx, bus, 118, 73, now + 1.5, 0.9, 0.4);
    [146.83, 293.66, 440.0, 587.33, 739.99, 880.0].forEach((freq, i) =>
      pluckTone(ctx, bus, freq, now + 1.5 + i * 0.035, 3.2, 0.2),
    );
  } else if (tone === "defeat") {
    // A slow Phrygian fall on the low kithara (A3 - G3 - F3 - E3), a skin struck once under
    // the first note and once under the last, which is left bare: a fifth, no third.
    drumThump(ctx, bus, 96, 58, now, 0.8, 0.36);
    [220.0, 196.0, 174.61].forEach((freq, i) =>
      pluckTone(ctx, bus, freq, now + 0.04 + i * 0.55, 1.7, 0.28),
    );
    drumThump(ctx, bus, 88, 50, now + 1.75, 1.2, 0.4);
    [82.41, 164.81, 246.94].forEach((freq, i) =>
      pluckTone(ctx, bus, freq, now + 1.78 + i * 0.07, 3.4, 0.27),
    );
  } else {
    // Dignified ceremonial open fifth (A3 - E4 - A4) for Assembly verdicts & Year turns
    drumThump(ctx, bus, 118, 78, now, 0.35, 0.22);
    pluckTone(ctx, bus, 220.0, now + 0.03, 1.6, 0.28);
    pluckTone(ctx, bus, 329.63, now + 0.14, 1.7, 0.25);
    pluckTone(ctx, bus, 440.0, now + 0.26, 1.9, 0.2);
  }
}

function pluckTone(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  start: number,
  dur: number,
  amp: number,
): void {
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc1.type = "triangle";
  osc1.frequency.setValueAtTime(freq, start);
  osc2.type = "sine";
  osc2.frequency.setValueAtTime(freq * 2, start);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(freq * 4.5, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.4), start + dur);

  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(amp, start + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(0.28, start);

  osc1.connect(filter);
  osc2.connect(g2);
  g2.connect(filter);
  filter.connect(env);
  env.connect(dest);

  osc1.start(start);
  osc2.start(start);
  osc1.stop(start + dur + 0.05);
  osc2.stop(start + dur + 0.05);
}

function drumThump(
  ctx: AudioContext,
  dest: AudioNode,
  startFreq: number,
  endFreq: number,
  start: number,
  dur: number,
  amp: number,
): void {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(startFreq, start);
  osc.frequency.exponentialRampToValueAtTime(endFreq, start + 0.08);

  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(amp, start + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

  osc.connect(env);
  env.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}
