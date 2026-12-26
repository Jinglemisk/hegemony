/**
 * generate-score.mjs — Synthesizes Hegemony's original Ancient Greek acoustic score.
 *
 * Physical-modeling DSP in pure Node.js (Float32Array @ 44.1 kHz stereo), encoded to
 * 128 kbps MP3 via ffmpeg into `assets/music/<mood>/`.
 *
 * Instrumentation (zero medieval-fantasy brass):
 *   - Kithara (7-string concert lyre): Karplus-Strong gut strings + cedar box resonance
 *   - Lyre / Barbitos: lighter tortoiseshell upper-register plucked harmonics
 *   - Aulos: breathy double-reed woodwind with modal vibrato and warm formant body
 *   - Tympanon: handheld frame drum (dum/tek/brush skin resonance)
 *   - Low gut drone: warm bowed-string modal pedal (tonic + fifth)
 *
 * Run: node scripts/generate-score.mjs
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const SR = 44100;
const OUT_ROOT = path.resolve(process.cwd(), "assets/music");

/* ── Deterministic PRNG (Mulberry32) so generated audio is 100% reproducible ── */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── Pitch helpers (A4 = 440 Hz) ────────────────────────────────────────────── */
const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function note(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Invalid note: ${name}`);
  const semi = NOTE_INDEX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  const oct = Number(m[3]);
  return (oct + 1) * 12 + semi;
}

/* ── Stereo buffer helpers ──────────────────────────────────────────────────── */
function createTrack(seconds) {
  const len = Math.ceil(seconds * SR);
  return { L: new Float32Array(len), R: new Float32Array(len), len };
}

function mixMono(buf, samples, startSec, gain, pan = 0) {
  const start = Math.max(0, Math.floor(startSec * SR));
  const angle = ((pan + 1) * Math.PI) / 4;
  const gL = gain * Math.cos(angle);
  const gR = gain * Math.sin(angle);
  const end = Math.min(buf.len, start + samples.length);
  for (let i = start, j = 0; i < end; i++, j++) {
    const v = samples[j];
    buf.L[i] += v * gL;
    buf.R[i] += v * gR;
  }
}

/* ── Biquad filter (peaking / lowpass / bandpass) ───────────────────────────── */
function biquadCoeffs(type, freq, q, gainDb = 0) {
  const w0 = (2 * Math.PI * freq) / SR;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === "lowpass") {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = (1 - cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === "bandpass") {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else {
    // peaking
    const A = Math.pow(10, gainDb / 40);
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function runBiquad(samples, coeffs) {
  const [b0, b1, b2, a1, a2] = coeffs;
  const out = new Float32Array(samples.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/* ── Instrument 1 & 2: Kithara & Lyre (Karplus-Strong + wooden body) ────────── */
const BODY_RES_LOW = biquadCoeffs("peaking", 220, 2.0, 4.5);
const BODY_RES_MID = biquadCoeffs("peaking", 490, 2.4, 3.0);
const KITHARA_LP = biquadCoeffs("lowpass", 3200, 0.7);
const LYRE_LP = biquadCoeffs("lowpass", 4400, 0.7);

function synthPluck(midi, durSec, { brightness = 0.55, decay = 0.9965, lyre = false, rng }) {
  const freq = midiToFreq(midi);
  const len = Math.floor(durSec * SR);
  const period = Math.max(8, Math.round(SR / freq));
  const ring = new Float32Array(period);

  // Warm gut-string pluck excitation: filtered noise + gentle plucked fundamental
  let lp = 0;
  const pickPos = Math.max(2, Math.floor(period * (lyre ? 0.24 : 0.17)));
  const raw = new Float32Array(period);
  for (let i = 0; i < period; i++) {
    const n = rng() * 2 - 1;
    lp = lp * (1 - brightness) + n * brightness;
    const body = Math.sin((2 * Math.PI * i) / period) * 0.42;
    raw[i] = lp * 0.65 + body;
  }
  // Pick-position comb removes harshness and gives authentic hollow harp/kithara colour
  for (let i = 0; i < period; i++) {
    ring[i] = raw[i] - 0.55 * raw[(i + period - pickPos) % period];
  }
  // Remove DC from excitation
  let mean = 0;
  for (let i = 0; i < period; i++) mean += ring[i];
  mean /= period;
  for (let i = 0; i < period; i++) ring[i] -= mean;

  const out = new Float32Array(len);
  const pitchDecay = Math.min(0.9985, decay - Math.max(0, (midi - 52) * 0.00018));
  const damp = lyre ? 0.42 : 0.52;
  let ptr = 0;
  let prev = ring[period - 1];
  const attackSamp = Math.floor(0.004 * SR);
  const releaseStart = Math.max(0, len - Math.floor(0.18 * SR));

  for (let i = 0; i < len; i++) {
    const cur = ring[ptr];
    const next = pitchDecay * (cur * (1 - damp) + prev * damp);
    prev = cur;
    ring[ptr] = next;
    ptr = (ptr + 1) % period;

    let env = 1;
    if (i < attackSamp) env = i / attackSamp;
    else if (i > releaseStart) env = 1 - (i - releaseStart) / (len - releaseStart);
    out[i] = cur * env;
  }

  let shaped = runBiquad(out, lyre ? LYRE_LP : KITHARA_LP);
  if (!lyre) {
    shaped = runBiquad(shaped, BODY_RES_LOW);
    shaped = runBiquad(shaped, BODY_RES_MID);
  }
  return shaped;
}

function addKithara(buf, midi, startSec, durSec, vel = 0.7, pan = -0.22, rng) {
  const samples = synthPluck(midi, durSec, {
    brightness: 0.42 + vel * 0.18,
    decay: 0.9968,
    lyre: false,
    rng,
  });
  mixMono(buf, samples, startSec, vel * 0.34, pan);
}

function addLyre(buf, midi, startSec, durSec, vel = 0.6, pan = 0.28, rng) {
  const samples = synthPluck(midi, durSec, {
    brightness: 0.56 + vel * 0.16,
    decay: 0.9952,
    lyre: true,
    rng,
  });
  mixMono(buf, samples, startSec, vel * 0.25, pan);
}

/* ── Instrument 3: Aulos (warm breathy double-reed woodwind) ────────────────── */
const AULOS_LP = biquadCoeffs("lowpass", 1550, 0.8);
const AULOS_FORMANT = biquadCoeffs("peaking", 840, 2.2, 5.0);

function addAulos(buf, midi, startSec, durSec, vel = 0.55, pan = 0.1, rng, prevMidi = null) {
  const len = Math.floor((durSec + 0.25) * SR);
  const out = new Float32Array(len);
  const targetFreq = midiToFreq(midi);
  const startFreq = prevMidi !== null ? midiToFreq(prevMidi) : targetFreq * 0.985;
  const glideSamp = Math.floor(Math.min(0.085, durSec * 0.18) * SR);
  const attSamp = Math.floor(Math.min(0.11, durSec * 0.24) * SR);
  const relSamp = Math.floor(Math.min(0.24, durSec * 0.35) * SR);
  const holdEnd = Math.max(attSamp, Math.floor(durSec * SR));

  let phase = 0;
  let breathLp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    // Expressive pitch glide into note + warm acoustic vibrato blooming after 0.22s
    const g = i < glideSamp ? i / glideSamp : 1;
    const smoothG = g * g * (3 - 2 * g);
    const vibDepth = Math.min(1, Math.max(0, (t - 0.18) / 0.35)) * 0.0085;
    const vib = Math.sin(2 * Math.PI * 4.7 * t) * vibDepth;
    const freq = (startFreq + (targetFreq - startFreq) * smoothG) * (1 + vib);
    phase += (2 * Math.PI * freq) / SR;

    // Warm hollow-reed harmonic blend
    const reed =
      Math.sin(phase) * 0.62 +
      Math.sin(phase * 2) * 0.24 +
      Math.sin(phase * 3) * 0.19 +
      Math.sin(phase * 4) * 0.06 +
      Math.sin(phase * 5) * 0.05;

    // Gentle breath air noise
    const n = rng() * 2 - 1;
    breathLp = breathLp * 0.82 + n * 0.18;
    const breath = breathLp * 0.065;

    let env;
    if (i < attSamp) {
      env = Math.sin((i / attSamp) * (Math.PI / 2));
    } else if (i < holdEnd) {
      // Gentle musical phrase swell
      const u = (i - attSamp) / Math.max(1, holdEnd - attSamp);
      env = 0.88 + 0.12 * Math.sin(u * Math.PI);
    } else {
      const u = (i - holdEnd) / Math.max(1, relSamp);
      env = u < 1 ? Math.cos(u * (Math.PI / 2)) * 0.88 : 0;
    }

    out[i] = (reed + breath) * env;
  }

  let shaped = runBiquad(out, AULOS_LP);
  shaped = runBiquad(shaped, AULOS_FORMANT);
  mixMono(buf, shaped, startSec, vel * 0.23, pan);
}

/* ── Instrument 4: Tympanon (subtle Mediterranean frame drum) ───────────────── */
const RIM_BP = biquadCoeffs("bandpass", 2400, 1.4);

function addTympanon(buf, kind, startSec, vel = 0.5, pan = -0.08, rng) {
  const dur = kind === "dum" ? 0.38 : kind === "tek" ? 0.16 : 0.12;
  const len = Math.floor(dur * SR);
  const out = new Float32Array(len);
  const noise = new Float32Array(len);

  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    noise[i] = rng() * 2 - 1;
    if (kind === "dum") {
      const f = 74 + 46 * Math.exp(-t * 28);
      phase += (2 * Math.PI * f) / SR;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 9.5);
      out[i] = (Math.sin(phase) * 0.85 + Math.sin(phase * 1.59) * 0.18) * env;
    } else if (kind === "tek") {
      const f = 186 + 52 * Math.exp(-t * 45);
      phase += (2 * Math.PI * f) / SR;
      const env = Math.min(1, t / 0.002) * Math.exp(-t * 24);
      out[i] = Math.sin(phase) * 0.65 * env;
    } else {
      // Soft skin brush uses the filtered noise layer added below
      out[i] = 0;
    }
  }

  const skinTap = runBiquad(noise, RIM_BP);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const tapEnv =
      kind === "dum"
        ? Math.exp(-t * 90) * 0.14
        : kind === "tek"
          ? Math.exp(-t * 48) * 0.38
          : Math.min(1, t / 0.014) * Math.exp(-t * 22) * 0.24;
    out[i] += skinTap[i] * tapEnv;
  }

  const gain = kind === "dum" ? 0.32 : kind === "tek" ? 0.22 : 0.14;
  mixMono(buf, out, startSec, vel * gain, pan);
}

/* ── Instrument 5: Warm Low Gut Strings / Bowed Modal Drone ─────────────────── */
const DRONE_LP = biquadCoeffs("lowpass", 480, 0.75);

function addDrone(buf, midi, startSec, durSec, vel = 0.4, pan = 0, fifth = true) {
  const len = Math.floor(durSec * SR);
  const out = new Float32Array(len);
  const base = midiToFreq(midi);
  const freqs = fifth
    ? [base * 0.998, base, base * 1.002, base * 1.498, base * 1.501]
    : [base * 0.998, base, base * 1.002];
  const weights = fifth ? [0.34, 0.42, 0.34, 0.17, 0.17] : [0.38, 0.46, 0.38];
  const phases = new Float64Array(freqs.length);
  const fadeIn = Math.floor(Math.min(2.4, durSec * 0.22) * SR);
  const fadeOut = Math.floor(Math.min(3.0, durSec * 0.26) * SR);

  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let sum = 0;
    for (let v = 0; v < freqs.length; v++) {
      phases[v] += (2 * Math.PI * freqs[v]) / SR;
      const p = phases[v];
      // Warm bowed gut string: fundamental + gentle 2nd & 3rd harmonics
      sum += (Math.sin(p) * 0.72 + Math.sin(p * 2) * 0.22 + Math.sin(p * 3) * 0.08) * weights[v];
    }
    const breathe = 0.86 + 0.14 * Math.sin(2 * Math.PI * 0.14 * t + 0.4);
    let env = 1;
    if (i < fadeIn) env = Math.sin((i / fadeIn) * (Math.PI / 2));
    else if (i > len - fadeOut) env = Math.sin(((len - i) / fadeOut) * (Math.PI / 2));
    out[i] = sum * breathe * env;
  }

  const warm = runBiquad(out, DRONE_LP);
  mixMono(buf, warm, startSec, vel * 0.22, pan);
}

/* ── Mediterranean Courtyard Reverb + Warm Mastering ────────────────────────── */
function applyReverb(buf, wet = 0.26) {
  const { L, R, len } = buf;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);

  // Early reflections (stone colonnade warmth)
  const erL = [
    [Math.floor(0.013 * SR), 0.18],
    [Math.floor(0.027 * SR), 0.13],
    [Math.floor(0.043 * SR), 0.09],
  ];
  const erR = [
    [Math.floor(0.017 * SR), 0.18],
    [Math.floor(0.031 * SR), 0.13],
    [Math.floor(0.051 * SR), 0.09],
  ];

  // Four damped comb filters per channel (Schroeder / Freeverb style)
  const combsL = [1557, 1617, 1491, 1422].map((d) => ({
    buf: new Float32Array(d),
    idx: 0,
    lp: 0,
    fb: 0.78,
  }));
  const combsR = [1580, 1640, 1514, 1445].map((d) => ({
    buf: new Float32Array(d),
    idx: 0,
    lp: 0,
    fb: 0.78,
  }));
  const apL = [225, 556].map((d) => ({ buf: new Float32Array(d), idx: 0 }));
  const apR = [248, 579].map((d) => ({ buf: new Float32Array(d), idx: 0 }));

  for (let i = 0; i < len; i++) {
    const inL = L[i];
    const inR = R[i];
    const mono = (inL + inR) * 0.5;

    let revL = 0;
    let revR = 0;
    for (const c of combsL) {
      const y = c.buf[c.idx];
      c.lp = y * 0.72 + c.lp * 0.28;
      c.buf[c.idx] = mono + c.lp * c.fb;
      c.idx = (c.idx + 1) % c.buf.length;
      revL += y;
    }
    for (const c of combsR) {
      const y = c.buf[c.idx];
      c.lp = y * 0.72 + c.lp * 0.28;
      c.buf[c.idx] = mono + c.lp * c.fb;
      c.idx = (c.idx + 1) % c.buf.length;
      revR += y;
    }
    revL *= 0.25;
    revR *= 0.25;

    for (const a of apL) {
      const b = a.buf[a.idx];
      const y = -revL + b;
      a.buf[a.idx] = revL + b * 0.5;
      a.idx = (a.idx + 1) % a.buf.length;
      revL = y;
    }
    for (const a of apR) {
      const b = a.buf[a.idx];
      const y = -revR + b;
      a.buf[a.idx] = revR + b * 0.5;
      a.idx = (a.idx + 1) % a.buf.length;
      revR = y;
    }

    let eL = 0;
    let eR = 0;
    for (const [d, g] of erL) if (i >= d) eL += L[i - d] * g;
    for (const [d, g] of erR) if (i >= d) eR += R[i - d] * g;

    outL[i] = inL * (1 - wet * 0.3) + (revL + eL * 0.45) * wet;
    outR[i] = inR * (1 - wet * 0.3) + (revR + eR * 0.45) * wet;
  }
  buf.L = outL;
  buf.R = outR;
}

function master(buf, targetRms = 0.125) {
  const { L, R, len } = buf;
  // Clean musical fade-in (0.5s) and natural reverb tail fade-out (2.6s)
  const fi = Math.floor(0.5 * SR);
  const fo = Math.floor(2.6 * SR);
  for (let i = 0; i < fi && i < len; i++) {
    const g = i / fi;
    L[i] *= g;
    R[i] *= g;
  }
  for (let i = 0; i < fo && i < len; i++) {
    const idx = len - 1 - i;
    const g = i / fo;
    L[idx] *= g * g;
    R[idx] *= g * g;
  }

  let sq = 0;
  let peak = 1e-6;
  for (let i = 0; i < len; i++) {
    sq += L[i] * L[i] + R[i] * R[i];
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sq / (2 * len)) || 1e-6;
  const gain = Math.min(targetRms / rms, 0.84 / peak);
  for (let i = 0; i < len; i++) {
    L[i] = Math.tanh(L[i] * gain * 1.05) * 0.94;
    R[i] = Math.tanh(R[i] * gain * 1.05) * 0.94;
  }
}

/* ── Write stereo 16-bit WAV then encode compact MP3 via ffmpeg ─────────────── */
function saveMp3(buf, relPath) {
  const outMp3 = path.join(OUT_ROOT, relPath);
  mkdirSync(path.dirname(outMp3), { recursive: true });
  const tmpWav = `${outMp3}.tmp.wav`;

  const dataBytes = buf.len * 4;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(2, 22); // stereo
  wav.writeUInt32LE(SR, 24);
  wav.writeUInt32LE(SR * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataBytes, 40);

  let off = 44;
  for (let i = 0; i < buf.len; i++) {
    const sL = Math.max(-1, Math.min(1, buf.L[i]));
    const sR = Math.max(-1, Math.min(1, buf.R[i]));
    wav.writeInt16LE(Math.round(sL * 32767), off);
    wav.writeInt16LE(Math.round(sR * 32767), off + 2);
    off += 4;
  }

  writeFileSync(tmpWav, wav);
  execFileSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-i", tmpWav, "-codec:a", "libmp3lame", "-b:a", "128k", outMp3],
    { stdio: "inherit" },
  );
  unlinkSync(tmpWav);
}

/* ── Musical Phrase Sequencer Helpers ───────────────────────────────────────── */
function playMelody(buf, steps, beatSec, startBeat, fn, rng) {
  let b = startBeat;
  let prev = null;
  for (const step of steps) {
    const [pitch, beats, vel = 0.6] = step;
    if (pitch !== null) {
      const jitter = (rng() - 0.5) * 0.012;
      fn(note(pitch), b * beatSec + jitter, beats * beatSec, vel, prev);
      prev = note(pitch);
    } else {
      prev = null;
    }
    b += beats;
  }
}

function playArpBar(buf, chordNotes, beatSec, startBeat, pattern, rng, opts = {}) {
  const { pan = -0.25, vel = 0.62, lyre = false, durMult = 2.4 } = opts;
  const sub = beatSec / 2;
  for (let i = 0; i < pattern.length; i++) {
    const idx = pattern[i];
    if (idx === null) continue;
    const m = note(chordNotes[idx % chordNotes.length]);
    const t = startBeat * beatSec + i * sub + (rng() - 0.5) * 0.01;
    const v = vel * (i === 0 ? 1.1 : i % 2 === 0 ? 0.94 : 0.78);
    if (lyre) addLyre(buf, m, t, sub * durMult, v, pan + (idx - 1.5) * 0.06, rng);
    else addKithara(buf, m, t, sub * durMult, v, pan + (idx - 1.5) * 0.06, rng);
  }
}

/* ════════════════════════════════════════════════════════════════════════════
   THE 11 ORIGINAL COMPOSITIONS ACROSS ALL 5 GAMEPLAY STATES
   ════════════════════════════════════════════════════════════════════════════ */

const TRACKS = [
  /* ── 1. LOBBY: Aegean Dawn (A Dorian / Hypodorian, 74 BPM, ~54s) ────────── */
  {
    file: "lobby/01-aegean-dawn.mp3",
    title: "Aegean Dawn",
    mood: "lobby",
    instruments: "Kithara, Lyre & Low Gut Drone",
    compose() {
      const rng = makeRng(101);
      const beat = 60 / 74;
      const buf = createTrack(66 * beat + 4);
      addDrone(buf, note("A2"), 0.2, 62 * beat, 0.5, 0, true);

      const chords = [
        ["A3", "E4", "A4", "B4", "C5"],
        ["G3", "D4", "G4", "A4", "B4"],
        ["F3", "C4", "F4", "A4", "C5"],
        ["E3", "B3", "E4", "G4", "B4"],
      ];
      const patA = [0, 1, 2, 3, 2, 1, 4, 2];
      const patB = [0, 2, 1, 3, 4, 2, 1, null];

      // 16 bars of 4 beats with a breathing half-bar rest at bar 8
      for (let bar = 0; bar < 16; bar++) {
        if (bar === 7) {
          addKithara(buf, note("E3"), bar * 4 * beat, 3.8 * beat, 0.7, -0.2, rng);
          addKithara(buf, note("B3"), (bar * 4 + 0.15) * beat, 3.6 * beat, 0.55, -0.1, rng);
          addKithara(buf, note("E4"), (bar * 4 + 0.3) * beat, 3.4 * beat, 0.5, 0.0, rng);
          continue;
        }
        const ch = chords[bar % 4];
        playArpBar(buf, ch, beat, bar * 4, bar % 2 === 0 ? patA : patB, rng, {
          pan: -0.26,
          vel: bar >= 8 ? 0.64 : 0.54,
        });
        if (bar >= 4 && bar < 15 && bar !== 7) {
          addTympanon(buf, "dum", bar * 4 * beat, 0.36, -0.1, rng);
          if (bar % 2 === 1) addTympanon(buf, "brush", (bar * 4 + 2.5) * beat, 0.34, 0.1, rng);
        }
      }

      // Delicate upper lyre theme entering at bar 2
      playMelody(
        buf,
        [
          ["E5", 2, 0.6],
          ["D5", 1, 0.52],
          ["C5", 1, 0.55],
          ["B4", 2.5, 0.6],
          ["A4", 1.5, 0.5],
          ["C5", 1.5, 0.58],
          ["D5", 1.5, 0.55],
          ["E5", 1, 0.62],
          ["D5", 3, 0.56],
          [null, 1],
          ["A5", 2, 0.64],
          ["G5", 1, 0.56],
          ["E5", 1, 0.54],
          ["D5", 2, 0.58],
          ["C5", 1, 0.52],
          ["B4", 1, 0.48],
          ["A4", 4, 0.6],
        ],
        beat,
        8,
        (m, t, d, v) => addLyre(buf, m, t, d * 1.4, v, 0.32, rng),
        rng,
      );

      // Warm distant aulos entering at bar 9
      playMelody(
        buf,
        [
          ["E5", 3, 0.52],
          ["D5", 1, 0.48],
          ["C5", 2, 0.5],
          ["B4", 2, 0.46],
          ["A4", 3, 0.54],
          [null, 1],
          ["B4", 1.5, 0.5],
          ["C5", 1.5, 0.54],
          ["E5", 2, 0.58],
          ["D5", 2, 0.52],
          ["C5", 1, 0.48],
          ["B4", 2, 0.46],
          ["A4", 4, 0.52],
        ],
        beat,
        36,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.14, rng, prev),
        rng,
      );

      applyReverb(buf, 0.28);
      master(buf, 0.12);
      return buf;
    },
  },

  /* ── 2. LOBBY: Harbour of Delos (D Dorian 6/8 maritime sway, ~52s) ──────── */
  {
    file: "lobby/02-harbour-of-delos.mp3",
    title: "Harbour of Delos",
    mood: "lobby",
    instruments: "Kithara, Lyre & Soft Aulos",
    compose() {
      const rng = makeRng(102);
      const beat = 60 / 108; // 8th-note pulse in 6/8
      const buf = createTrack(96 * beat + 4);
      addDrone(buf, note("D2"), 0.3, 90 * beat, 0.44, 0, true);

      const chords = [
        ["D3", "A3", "D4", "F4", "A4"],
        ["C3", "G3", "C4", "E4", "G4"],
        ["A2", "E3", "A3", "C4", "E4"],
        ["D3", "A3", "D4", "E4", "A4"],
      ];
      for (let bar = 0; bar < 15; bar++) {
        const ch = chords[bar % 4];
        const b0 = bar * 6;
        if (bar === 7) {
          addKithara(buf, note("A3"), b0 * beat, 5 * beat, 0.62, -0.2, rng);
          addLyre(buf, note("E5"), (b0 + 2) * beat, 4 * beat, 0.5, 0.3, rng);
          continue;
        }
        const seq = [0, 1, 2, 4, 3, 2];
        for (let s = 0; s < 6; s++) {
          const m = note(ch[seq[s]]);
          addKithara(
            buf,
            m,
            (b0 + s) * beat + (rng() - 0.5) * 0.01,
            3.2 * beat,
            s === 0 ? 0.68 : s === 3 ? 0.58 : 0.44,
            -0.25 + s * 0.04,
            rng,
          );
        }
        if (bar >= 2 && bar < 14) {
          addTympanon(buf, "dum", b0 * beat, 0.34, -0.12, rng);
          addTympanon(buf, "brush", (b0 + 3) * beat, 0.3, 0.12, rng);
        }
      }

      playMelody(
        buf,
        [
          ["A4", 3, 0.5],
          ["C5", 2, 0.54],
          ["D5", 1, 0.5],
          ["E5", 4, 0.58],
          ["D5", 2, 0.5],
          ["C5", 3, 0.52],
          ["A4", 3, 0.48],
          ["G4", 4, 0.48],
          [null, 2],
          [null, 6],
          ["D5", 3, 0.55],
          ["F5", 2, 0.58],
          ["E5", 1, 0.52],
          ["D5", 3, 0.54],
          ["C5", 3, 0.5],
          ["A4", 5, 0.52],
          [null, 1],
          ["G4", 2, 0.48],
          ["A4", 2, 0.52],
          ["C5", 2, 0.54],
          ["D5", 6, 0.56],
        ],
        beat,
        12,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.18, rng, prev),
        rng,
      );

      applyReverb(buf, 0.27);
      master(buf, 0.115);
      return buf;
    },
  },

  /* ── 3. PEACE: Olive Groves (G Mixolydian / Dorian pastoral, ~56s) ──────── */
  {
    file: "peace/01-olive-groves.mp3",
    title: "Olive Groves",
    mood: "peace",
    instruments: "Lyre, Kithara & Pastoral Aulos",
    compose() {
      const rng = makeRng(201);
      const beat = 60 / 70;
      const buf = createTrack(64 * beat + 4);
      addDrone(buf, note("G2"), 0.5, 58 * beat, 0.36, -0.05, true);

      const chords = [
        ["G3", "D4", "G4", "A4", "B4"],
        ["F3", "C4", "F4", "A4", "C5"],
        ["C3", "G3", "C4", "D4", "E4"],
        ["D3", "A3", "D4", "F#4", "A4"],
      ];
      const pat = [0, 1, 2, null, 3, 2, 1, null];

      for (let bar = 0; bar < 15; bar++) {
        // Generous breathing space on bars 6 and 12
        if (bar === 6 || bar === 12) {
          addLyre(buf, note("D5"), (bar * 4 + 1) * beat, 3.2 * beat, 0.44, 0.28, rng);
          continue;
        }
        playArpBar(buf, chords[bar % 4], beat, bar * 4, pat, rng, {
          pan: -0.24,
          vel: 0.54,
          durMult: 3.0,
        });
      }

      playMelody(
        buf,
        [
          ["D5", 2, 0.54],
          ["B4", 1, 0.48],
          ["A4", 1, 0.48],
          ["G4", 3, 0.52],
          [null, 1],
          ["A4", 1.5, 0.5],
          ["B4", 1.5, 0.54],
          ["D5", 1, 0.56],
          ["C5", 2.5, 0.52],
          ["B4", 1.5, 0.48],
          ["A4", 3, 0.5],
          [null, 5],
          ["E5", 2, 0.56],
          ["D5", 1, 0.52],
          ["B4", 1, 0.48],
          ["C5", 2, 0.52],
          ["A4", 2, 0.48],
          ["G4", 4, 0.54],
        ],
        beat,
        8,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.16, rng, prev),
        rng,
      );

      // Sparkling lyre replies
      playMelody(
        buf,
        [
          ["G5", 1.5, 0.46],
          ["F5", 1, 0.42],
          ["D5", 1.5, 0.45],
          [null, 4],
          ["B5", 1.5, 0.44],
          ["A5", 1, 0.4],
          ["G5", 1.5, 0.46],
        ],
        beat,
        36,
        (m, t, d, v) => addLyre(buf, m, t, d * 1.6, v, 0.34, rng),
        rng,
      );

      applyReverb(buf, 0.3);
      master(buf, 0.11);
      return buf;
    },
  },

  /* ── 4. PEACE: Marble and Salt (E Aeolian/Dorian 3/4, ~53s) ─────────────── */
  {
    file: "peace/02-marble-and-salt.mp3",
    title: "Marble and Salt",
    mood: "peace",
    instruments: "Kithara, Lyre & Brushed Tympanon",
    compose() {
      const rng = makeRng(202);
      const beat = 60 / 82;
      const buf = createTrack(72 * beat + 4);
      addDrone(buf, note("E2"), 0.4, 66 * beat, 0.34, 0, true);

      const chords = [
        ["E3", "B3", "E4", "G4", "B4"],
        ["D3", "A3", "D4", "F#4", "A4"],
        ["C3", "G3", "C4", "E4", "G4"],
        ["B2", "F#3", "B3", "D4", "F#4"],
      ];
      for (let bar = 0; bar < 22; bar++) {
        const ch = chords[bar % 4];
        const b0 = bar * 3;
        if (bar === 11) {
          addKithara(buf, note("E3"), b0 * beat, 3.5 * beat, 0.56, -0.22, rng);
          addKithara(buf, note("B3"), (b0 + 1) * beat, 2.8 * beat, 0.44, -0.1, rng);
          continue;
        }
        addKithara(buf, note(ch[0]), b0 * beat, 2.8 * beat, 0.64, -0.28, rng);
        addKithara(buf, note(ch[2]), (b0 + 1) * beat, 2.2 * beat, 0.5, -0.16, rng);
        addKithara(buf, note(ch[3]), (b0 + 1.5) * beat, 1.9 * beat, 0.44, -0.08, rng);
        addKithara(buf, note(ch[4]), (b0 + 2) * beat, 2.0 * beat, 0.48, -0.2, rng);
        if (bar >= 4 && bar < 20 && bar !== 11) {
          addTympanon(buf, "dum", b0 * beat, 0.28, -0.06, rng);
          addTympanon(buf, "brush", (b0 + 2) * beat, 0.26, 0.14, rng);
        }
      }

      playMelody(
        buf,
        [
          ["B4", 2, 0.58],
          ["G4", 1, 0.5],
          ["A4", 2, 0.54],
          ["F#4", 1, 0.48],
          ["G4", 2, 0.52],
          ["E4", 1, 0.46],
          ["F#4", 3, 0.5],
          ["E5", 2, 0.6],
          ["D5", 1, 0.54],
          ["B4", 2, 0.56],
          ["A4", 1, 0.5],
          ["G4", 2, 0.54],
          ["F#4", 1, 0.48],
          ["E4", 3, 0.54],
          [null, 6],
          ["G5", 2, 0.56],
          ["F#5", 1, 0.5],
          ["E5", 2, 0.54],
          ["D5", 1, 0.48],
          ["B4", 3, 0.52],
          ["A4", 2, 0.48],
          ["G4", 1, 0.46],
          ["E4", 3, 0.52],
        ],
        beat,
        12,
        (m, t, d, v) => addLyre(buf, m, t, d * 1.5, v, 0.28, rng),
        rng,
      );

      applyReverb(buf, 0.28);
      master(buf, 0.11);
      return buf;
    },
  },

  /* ── 5. PEACE: Terracotta Noon (Sparse contemplative kithara & drone, ~50s) ─ */
  {
    file: "peace/03-terracotta-noon.mp3",
    title: "Terracotta Noon",
    mood: "peace",
    instruments: "Solo Kithara & Warm Drone",
    compose() {
      const rng = makeRng(203);
      const beat = 60 / 62;
      const buf = createTrack(50 * beat + 4);
      addDrone(buf, note("D2"), 0.8, 45 * beat, 0.34, 0, true);

      // Unhurried solo kithara phrases with organic pauses — ideal for long sessions
      playMelody(
        buf,
        [
          ["D4", 1.5, 0.62],
          ["A4", 1.5, 0.56],
          ["F4", 2, 0.54],
          ["E4", 1, 0.48],
          ["D4", 3, 0.58],
          [null, 2],
          ["C4", 1, 0.54],
          ["E4", 1.5, 0.56],
          ["G4", 1.5, 0.6],
          ["A4", 2, 0.58],
          ["F4", 3, 0.52],
          [null, 2],
          ["D4", 1, 0.6],
          ["F4", 1, 0.56],
          ["A4", 1.5, 0.62],
          ["C5", 1.5, 0.6],
          ["A4", 2, 0.56],
          ["G4", 1, 0.5],
          ["F4", 2, 0.54],
          [null, 2],
          ["E4", 1.5, 0.52],
          ["F4", 1.5, 0.54],
          ["D4", 2, 0.58],
          ["C4", 1, 0.48],
          ["A3", 3, 0.55],
          [null, 2],
          ["D4", 2, 0.58],
          ["A4", 2, 0.54],
          ["D5", 3, 0.58],
          ["A4", 4, 0.5],
        ],
        beat,
        2,
        (m, t, d, v) => {
          addKithara(buf, m, t, d * 1.8, v, -0.15 + (m - 60) * 0.02, rng);
          if (d >= 2 && rng() > 0.4) {
            addKithara(buf, m - 12, t + 0.03, d * 1.9, v * 0.55, -0.25, rng);
          }
        },
        rng,
      );

      applyReverb(buf, 0.33);
      master(buf, 0.105);
      return buf;
    },
  },

  /* ── 6. ASSEMBLY: Counsel at the Bema (A Dorian solemn debate, ~52s) ────── */
  {
    file: "assembly/01-bema-counsel.mp3",
    title: "Counsel at the Bema",
    mood: "assembly",
    instruments: "Dual Aulos, Kithara & Civic Tympanon",
    compose() {
      const rng = makeRng(301);
      const beat = 60 / 84;
      const buf = createTrack(70 * beat + 4);
      addDrone(buf, note("A2"), 0.2, 65 * beat, 0.46, 0, true);

      const chords = [
        ["A3", "E4", "A4", "B4"],
        ["G3", "D4", "G4", "A4"],
        ["D3", "A3", "D4", "F#4"],
        ["E3", "B3", "E4", "G4"],
      ];

      for (let bar = 0; bar < 16; bar++) {
        const ch = chords[bar % 4];
        const b0 = bar * 4;
        // Measured civic pulse
        addTympanon(buf, "dum", b0 * beat, 0.52, -0.08, rng);
        addTympanon(buf, "tek", (b0 + 1.5) * beat, 0.36, 0.12, rng);
        addTympanon(buf, "dum", (b0 + 2) * beat, 0.4, -0.08, rng);
        addTympanon(buf, "tek", (b0 + 3) * beat, 0.42, 0.12, rng);
        if (bar % 2 === 1) addTympanon(buf, "tek", (b0 + 3.5) * beat, 0.28, 0.16, rng);

        // Deliberative plucked chords
        addKithara(buf, note(ch[0]), b0 * beat, 2.2 * beat, 0.72, -0.28, rng);
        addKithara(buf, note(ch[1]), (b0 + 0.5) * beat, 1.8 * beat, 0.55, -0.18, rng);
        addKithara(buf, note(ch[2]), (b0 + 2) * beat, 2.0 * beat, 0.64, -0.22, rng);
        addKithara(buf, note(ch[3]), (b0 + 3) * beat, 1.4 * beat, 0.52, -0.14, rng);
      }

      // First orator (aulos, slightly left)
      playMelody(
        buf,
        [
          ["A4", 2, 0.58],
          ["B4", 1, 0.54],
          ["C5", 1, 0.56],
          ["D5", 2, 0.6],
          ["B4", 2, 0.52],
          ["A4", 3, 0.56],
          [null, 5],
          ["E5", 2, 0.62],
          ["D5", 1, 0.58],
          ["C5", 1, 0.56],
          ["B4", 2, 0.56],
          ["A4", 2, 0.54],
          ["G4", 2, 0.5],
          ["A4", 2, 0.56],
        ],
        beat,
        8,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, -0.18, rng, prev),
        rng,
      );

      // Second orator answering (aulos, slightly right, higher register)
      playMelody(
        buf,
        [
          ["E5", 1.5, 0.56],
          ["F#5", 1.5, 0.58],
          ["E5", 1, 0.54],
          ["D5", 2, 0.56],
          ["C5", 2, 0.52],
          [null, 12],
          ["C5", 1.5, 0.54],
          ["D5", 1.5, 0.58],
          ["E5", 2, 0.62],
          ["D5", 1, 0.54],
          ["B4", 2, 0.52],
          ["A4", 4, 0.58],
        ],
        beat,
        20,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.24, rng, prev),
        rng,
      );

      applyReverb(buf, 0.24);
      master(buf, 0.125);
      return buf;
    },
  },

  /* ── 7. ASSEMBLY: Ostraka and Oaths (D Dorian 7/8 Kalamatianos feel, ~50s) ─ */
  {
    file: "assembly/02-ostraka-and-oaths.mp3",
    title: "Ostraka and Oaths",
    mood: "assembly",
    instruments: "Kithara Ostinato, Lyre & 7/8 Tympanon",
    compose() {
      const rng = makeRng(302);
      const eighth = 60 / 168; // crisp 7/8 = 3 + 2 + 2 ancient Greek syrtos/kalamatianos
      const buf = createTrack(140 * eighth + 4);
      addDrone(buf, note("D2"), 0.2, 130 * eighth, 0.44, 0, true);

      const bass = ["D3", "D3", "C3", "C3", "A2", "A2", "C3", "D3"];
      const ostinato = [
        ["D4", "A4", "F4", "E4", "D4", "A3", "E4"],
        ["C4", "G4", "E4", "D4", "C4", "G3", "D4"],
        ["A3", "E4", "C4", "B3", "A3", "E3", "C4"],
        ["D4", "A4", "G4", "F4", "E4", "D4", "A3"],
      ];

      for (let bar = 0; bar < 19; bar++) {
        const e0 = bar * 7;
        const line = ostinato[Math.floor(bar / 2) % 4];
        addKithara(buf, note(bass[bar % bass.length]), e0 * eighth, 6 * eighth, 0.72, -0.3, rng);
        for (let i = 0; i < 7; i++) {
          const acc = i === 0 || i === 3 || i === 5;
          addKithara(
            buf,
            note(line[i]),
            (e0 + i) * eighth,
            (acc ? 3.0 : 1.8) * eighth,
            acc ? 0.62 : 0.42,
            -0.18 + i * 0.04,
            rng,
          );
        }
        // 3 + 2 + 2 frame drum pattern
        addTympanon(buf, "dum", e0 * eighth, 0.56, -0.1, rng);
        addTympanon(buf, "tek", (e0 + 2) * eighth, 0.3, 0.14, rng);
        addTympanon(buf, "dum", (e0 + 3) * eighth, 0.42, -0.08, rng);
        addTympanon(buf, "tek", (e0 + 5) * eighth, 0.46, 0.12, rng);
      }

      // Lyre debate melody on top
      playMelody(
        buf,
        [
          ["A4", 3, 0.58],
          ["C5", 2, 0.56],
          ["D5", 2, 0.6],
          ["E5", 3, 0.62],
          ["D5", 2, 0.54],
          ["C5", 2, 0.54],
          ["A4", 3, 0.56],
          ["G4", 2, 0.5],
          ["A4", 2, 0.54],
          ["F4", 5, 0.52],
          [null, 2],
          ["D5", 3, 0.6],
          ["F5", 2, 0.62],
          ["E5", 2, 0.58],
          ["D5", 3, 0.58],
          ["C5", 2, 0.54],
          ["A4", 2, 0.52],
          ["G4", 3, 0.52],
          ["A4", 4, 0.56],
          ["D5", 7, 0.6],
        ],
        eighth,
        28,
        (m, t, d, v) => addLyre(buf, m, t, d * 1.35, v, 0.28, rng),
        rng,
      );

      applyReverb(buf, 0.23);
      master(buf, 0.125);
      return buf;
    },
  },

  /* ── 8. CRISIS: Smoke Over the Agora (E Phrygian tension, ~52s) ─────────── */
  {
    file: "crisis/01-smoke-over-the-agora.mp3",
    title: "Smoke Over the Agora",
    mood: "crisis",
    instruments: "Low Drone, Phrygian Kithara, Tympanon & Plaintive Aulos",
    compose() {
      const rng = makeRng(401);
      const beat = 60 / 78;
      const buf = createTrack(66 * beat + 4);
      addDrone(buf, note("E2"), 0.15, 62 * beat, 0.62, 0, true);

      // E Phrygian (E F G A B C D) — stark semitone tension between E and F
      const motifA = ["E3", "F3", "E3", "B3", "C4", "B3", "G3", "F3"];
      const motifB = ["E3", "B3", "C4", "B3", "A3", "G3", "F3", "E3"];

      for (let bar = 0; bar < 15; bar++) {
        const b0 = bar * 4;
        const line = bar % 4 === 3 ? motifB : motifA;
        // Restless heartbeat frame drum
        addTympanon(buf, "dum", b0 * beat, 0.62, -0.1, rng);
        addTympanon(buf, "dum", (b0 + 0.75) * beat, 0.42, -0.06, rng);
        addTympanon(buf, "tek", (b0 + 2) * beat, 0.45, 0.14, rng);
        if (bar >= 4) {
          addTympanon(buf, "tek", (b0 + 3.25) * beat, 0.36, 0.18, rng);
        }

        for (let i = 0; i < 8; i++) {
          if (bar % 4 === 2 && (i === 5 || i === 6)) continue; // breath of dread
          addKithara(
            buf,
            note(line[i]),
            (b0 + i * 0.5) * beat,
            1.6 * beat,
            i === 0 || i === 3 ? 0.68 : 0.46,
            -0.25 + (i % 3) * 0.1,
            rng,
          );
        }
      }

      // Plaintive Phrygian aulos lament
      playMelody(
        buf,
        [
          ["B4", 2.5, 0.6],
          ["C5", 1.5, 0.64],
          ["B4", 2, 0.56],
          ["A4", 1, 0.52],
          ["G4", 1, 0.5],
          ["F4", 3, 0.62],
          ["E4", 3, 0.56],
          [null, 2],
          ["E5", 2, 0.64],
          ["F5", 1.5, 0.68],
          ["E5", 1.5, 0.6],
          ["D5", 1, 0.54],
          ["C5", 2, 0.58],
          ["B4", 2, 0.56],
          ["A4", 1.5, 0.52],
          ["G4", 1.5, 0.5],
          ["F4", 2, 0.58],
          ["E4", 5, 0.58],
        ],
        beat,
        12,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.15, rng, prev),
        rng,
      );

      applyReverb(buf, 0.29);
      master(buf, 0.13);
      return buf;
    },
  },

  /* ── 9. CRISIS: Empty Granaries (D Phrygian Dominant sparse dread, ~48s) ── */
  {
    file: "crisis/02-empty-granaries.mp3",
    title: "Empty Granaries",
    mood: "crisis",
    instruments: "Low Kithara, Gut Drone & Dry Tympanon",
    compose() {
      const rng = makeRng(402);
      const beat = 60 / 68;
      const buf = createTrack(54 * beat + 4);
      addDrone(buf, note("D2"), 0.2, 50 * beat, 0.58, 0, false);
      addDrone(buf, note("A2"), 2.0, 46 * beat, 0.26, 0.08, false);

      // Stark minor-second & augmented-second modal figures (D Eb F# G A Bb)
      const bars = [
        ["D3", "A3", "Eb4", "D4"],
        ["D3", "A3", "Bb3", "A3"],
        ["Eb3", "Bb3", "F#4", "G4"],
        ["D3", "A3", "F#3", "D3"],
      ];
      for (let bar = 0; bar < 12; bar++) {
        const b0 = bar * 4;
        const notes = bars[bar % 4];
        addTympanon(buf, "dum", b0 * beat, 0.5, -0.06, rng);
        addTympanon(buf, "tek", (b0 + 2.5) * beat, 0.34, 0.14, rng);
        for (let i = 0; i < 4; i++) {
          addKithara(
            buf,
            note(notes[i]),
            (b0 + i) * beat,
            2.4 * beat,
            i === 0 ? 0.68 : 0.52,
            -0.2 + i * 0.12,
            rng,
          );
        }
        // Anxious double-plucked upper note on alternate bars
        if (bar % 2 === 1) {
          addLyre(buf, note("Eb5"), (b0 + 1.5) * beat, 1.5 * beat, 0.44, 0.28, rng);
          addLyre(buf, note("D5"), (b0 + 2.0) * beat, 2.2 * beat, 0.5, 0.26, rng);
        }
      }

      playMelody(
        buf,
        [
          ["A4", 2, 0.54],
          ["Bb4", 2, 0.6],
          ["A4", 1.5, 0.52],
          ["G4", 1.5, 0.5],
          ["F#4", 2, 0.56],
          ["Eb4", 2, 0.54],
          ["D4", 4, 0.56],
          [null, 3],
          ["D5", 2, 0.58],
          ["Eb5", 2, 0.62],
          ["C5", 1.5, 0.54],
          ["Bb4", 1.5, 0.54],
          ["A4", 4, 0.56],
        ],
        beat,
        14,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, -0.14, rng, prev),
        rng,
      );

      applyReverb(buf, 0.32);
      master(buf, 0.125);
      return buf;
    },
  },

  /* ── 10. THREAT: Three Crowns (Driving 5/8 ancient propulsion, ~52s) ────── */
  {
    file: "threat/01-three-crowns.mp3",
    title: "Three Crowns",
    mood: "threat",
    instruments: "Driving Kithara, Urgent Aulos & 5/8 Tympanon",
    compose() {
      const rng = makeRng(501);
      const eighth = 60 / 192; // taut 5/8 = 3 + 2 urgency (no brass, pure Mediterranean momentum)
      const buf = createTrack(160 * eighth + 4);
      addDrone(buf, note("E2"), 0.1, 152 * eighth, 0.6, 0, true);

      const ost = [
        ["E3", "B3", "E4", "G4", "F#4"],
        ["E3", "B3", "E4", "A4", "G4"],
        ["D3", "A3", "D4", "F#4", "E4"],
        ["C3", "G3", "B3", "E4", "D4"],
      ];

      for (let bar = 0; bar < 30; bar++) {
        const e0 = bar * 5;
        const pat = ost[Math.floor(bar / 2) % 4];
        // Crisp 3 + 2 tympanon propulsion
        addTympanon(buf, "dum", e0 * eighth, 0.68, -0.1, rng);
        addTympanon(buf, "tek", (e0 + 2) * eighth, 0.42, 0.14, rng);
        addTympanon(buf, "dum", (e0 + 3) * eighth, 0.54, -0.06, rng);
        addTympanon(buf, "tek", (e0 + 4) * eighth, 0.46, 0.18, rng);

        for (let i = 0; i < 5; i++) {
          addKithara(
            buf,
            note(pat[i]),
            (e0 + i) * eighth,
            (i === 0 ? 3.2 : 1.7) * eighth,
            i === 0 ? 0.78 : i === 3 ? 0.68 : 0.48,
            -0.26 + i * 0.1,
            rng,
          );
        }
        if (bar >= 10) {
          addLyre(buf, note(pat[3]) + 12, (e0 + 3) * eighth, 2.2 * eighth, 0.46, 0.3, rng);
        }
      }

      // Soaring urgent aulos theme
      playMelody(
        buf,
        [
          ["B4", 3, 0.64],
          ["E5", 2, 0.68],
          ["G5", 3, 0.7],
          ["F#5", 2, 0.64],
          ["E5", 3, 0.66],
          ["D5", 2, 0.6],
          ["B4", 5, 0.62],
          ["C5", 3, 0.62],
          ["D5", 2, 0.64],
          ["E5", 3, 0.68],
          ["G5", 2, 0.7],
          ["F#5", 5, 0.66],
          [null, 5],
          ["B5", 3, 0.7],
          ["A5", 2, 0.66],
          ["G5", 3, 0.68],
          ["F#5", 2, 0.64],
          ["E5", 5, 0.7],
          ["B4", 5, 0.62],
          ["E5", 10, 0.68],
        ],
        eighth,
        30,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.12, rng, prev),
        rng,
      );

      applyReverb(buf, 0.24);
      master(buf, 0.135);
      return buf;
    },
  },

  /* ── 11. THREAT: The Final Archon (A Phrygian/Dorian ceremonial urgency, ~50s) */
  {
    file: "threat/02-final-archon.mp3",
    title: "The Final Archon",
    mood: "threat",
    instruments: "Relentless Kithara, Low Strings, Aulos & Frame Drum",
    compose() {
      const rng = makeRng(502);
      const beat = 60 / 104;
      const buf = createTrack(84 * beat + 4);
      addDrone(buf, note("A2"), 0.1, 78 * beat, 0.62, 0, true);

      const prog = [
        ["A3", "E4", "A4", "C5"],
        ["G3", "D4", "G4", "B4"],
        ["F3", "C4", "F4", "A4"],
        ["E3", "B3", "E4", "G#4"],
      ];

      for (let bar = 0; bar < 20; bar++) {
        const b0 = bar * 4;
        const ch = prog[bar % 4];
        // Relentless 8th-note low kithara ostinato
        for (let s = 0; s < 8; s++) {
          const idx = s % 4 === 0 ? 0 : s % 2 === 0 ? 1 : 2;
          addKithara(
            buf,
            note(ch[idx]),
            (b0 + s * 0.5) * beat,
            1.4 * beat,
            s === 0 ? 0.78 : s === 4 ? 0.7 : 0.48,
            -0.24 + (s % 4) * 0.08,
            rng,
          );
        }
        // Ceremonial driving tympanon
        addTympanon(buf, "dum", b0 * beat, 0.68, -0.1, rng);
        addTympanon(buf, "tek", (b0 + 1) * beat, 0.44, 0.12, rng);
        addTympanon(buf, "dum", (b0 + 1.5) * beat, 0.52, -0.06, rng);
        addTympanon(buf, "tek", (b0 + 2.5) * beat, 0.46, 0.14, rng);
        addTympanon(buf, "dum", (b0 + 3) * beat, 0.6, -0.08, rng);
        addTympanon(buf, "tek", (b0 + 3.5) * beat, 0.42, 0.16, rng);
      }

      playMelody(
        buf,
        [
          ["E5", 2, 0.66],
          ["F5", 1, 0.64],
          ["E5", 1, 0.62],
          ["D5", 2, 0.64],
          ["C5", 2, 0.6],
          ["B4", 2, 0.62],
          ["C5", 1, 0.6],
          ["D5", 1, 0.62],
          ["E5", 4, 0.68],
          ["A5", 2, 0.7],
          ["G5", 1, 0.64],
          ["F5", 1, 0.64],
          ["E5", 2, 0.66],
          ["D5", 2, 0.62],
          ["C5", 2, 0.62],
          ["B4", 2, 0.6],
          ["A4", 4, 0.66],
        ],
        beat,
        16,
        (m, t, d, v, prev) => addAulos(buf, m, t, d, v, 0.14, rng, prev),
        rng,
      );

      // High lyre accents on second half
      playMelody(
        buf,
        [
          ["A5", 2, 0.56],
          ["E5", 2, 0.52],
          ["G5", 2, 0.54],
          ["D5", 2, 0.5],
          ["F5", 2, 0.54],
          ["C5", 2, 0.5],
          ["E5", 4, 0.58],
        ],
        beat,
        48,
        (m, t, d, v) => addLyre(buf, m, t, d * 1.4, v, -0.26, rng),
        rng,
      );

      applyReverb(buf, 0.25);
      master(buf, 0.135);
      return buf;
    },
  },
];

console.log(`Generating ${TRACKS.length} original Ancient Greek tracks into assets/music/…`);
const manifest = {
  schema: 1,
  note: "Drop any .mp3, .ogg, .wav, .m4a, .flac, or .webm file into assets/music/<mood>/ — Hegemony discovers it automatically. Edit this file only to override titles, moods, gain trim, or enabled state.",
  tracks: {},
};

for (const track of TRACKS) {
  const t0 = Date.now();
  const buf = track.compose();
  saveMp3(buf, track.file);
  const dur = Math.round(buf.len / SR);
  manifest.tracks[track.file] = {
    title: track.title,
    moods: [track.mood],
    instruments: track.instruments,
    durationSec: dur,
    gainDb: 0,
    enabled: true,
  };
  console.log(
    `  ✓ ${track.file.padEnd(36)} ${String(dur).padStart(2)}s  "${track.title}" (${Date.now() - t0}ms)`,
  );
}

writeFileSync(path.join(OUT_ROOT, "tracks.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log("Wrote assets/music/tracks.json.");
