import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RepeatWrapping,
} from "three";
import { rng } from "./layout";

/**
 * The noise the sea and the ground are drawn with, baked once into one tiling texture.
 * A lookup costs a fraction of computing noise per pixel, and its mipmaps filter the
 * pattern: a far view blurs it to its average where computed noise would shimmer.
 *
 * R is broad noise (8 lumps across the tile) and G fine noise (32), each centred on 0.5;
 * B is how far a texel is from the border of its cell (24 cells across), and A that
 * cell's own random value.
 */

const N = 256;
const CELLS = 24;

/** Tiling value noise, four octaves from `base` lumps across. */
function fractal(base: number, key: string) {
  const random = rng(7, key);
  const out = new Float32Array(N * N);
  let total = 0;
  for (let octave = 0, amp = 1; octave < 4; octave++, amp *= 0.5) {
    const n = Math.min(N, base << octave);
    const lattice = Float32Array.from({ length: n * n }, () => random());
    total += amp;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = (i * n) / N;
        const y = (j * n) / N;
        const [x0, y0] = [Math.floor(x), Math.floor(y)];
        const [x1, y1] = [(x0 + 1) % n, (y0 + 1) % n];
        let [u, v] = [x - x0, y - y0];
        u = u * u * (3 - 2 * u);
        v = v * v * (3 - 2 * v);
        const a = lattice[y0 * n + x0] * (1 - u) + lattice[y0 * n + x1] * u;
        const b = lattice[y1 * n + x0] * (1 - u) + lattice[y1 * n + x1] * u;
        out[j * N + i] += amp * (a * (1 - v) + b * v);
      }
    }
  }
  // Stretched about its middle, so a lookup uses the whole byte.
  return out.map((v) => Math.min(1, Math.max(0, 0.5 + (v / total - 0.5) * 1.9)));
}

function bake() {
  const broad = fractal(8, "broad");
  const fine = fractal(32, "fine");
  const random = rng(7, "cells");
  const points = Array.from({ length: CELLS * CELLS }, () => [random(), random(), random()]);
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = (i * CELLS) / N;
      const y = (j * CELLS) / N;
      let near = 9;
      let next = 9;
      let value = 0;
      for (let cy = Math.floor(y) - 1; cy <= Math.floor(y) + 1; cy++) {
        for (let cx = Math.floor(x) - 1; cx <= Math.floor(x) + 1; cx++) {
          const p = points[((cy + CELLS) % CELLS) * CELLS + ((cx + CELLS) % CELLS)];
          const d = Math.hypot(cx + p[0] - x, cy + p[1] - y);
          if (d < near) {
            next = near;
            near = d;
            value = p[2];
          } else if (d < next) next = d;
        }
      }
      const at = (j * N + i) * 4;
      data[at] = broad[j * N + i] * 255;
      data[at + 1] = fine[j * N + i] * 255;
      data[at + 2] = Math.min(1, next - near) * 255;
      data[at + 3] = value * 255;
    }
  }
  return data;
}

let baked: Uint8Array<ArrayBuffer> | null = null;

/** The noise as a texture: the bake is kept, the texture is the scene's to dispose. */
export function createNoise() {
  baked ??= bake();
  const texture = new DataTexture(baked, N, N, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
