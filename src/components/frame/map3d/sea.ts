import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
} from "three";
import type { Texture } from "three";
import { clamp } from "./camera";
import type { BoardShape } from "./mapModel";
import { SEA } from "./palette";
import { RISE_GLSL } from "./rise";
import type { Rise } from "./rise";

/**
 * The sea: one plane and one shader. Its depth, shadow and surf read a distance field of
 * the coast, baked once per board into a texture, so any coastline (several islands, an
 * inlet) gets the same water. The grout between the tiles is the sea seen through the
 * joints, painted dark.
 */

const DEG = Math.PI / 180;
const APOTHEM = Math.sqrt(3) / 2;
/** Texels per world unit: the prototype's 256 across 18 units. */
const DENSITY = 256 / 18;

/** The signed distance to the coast, sampled on a square about the origin: negative
 *  on land, stored as (d + 0.5) / 3 so −0.5 … 2.5 fills a byte. */
type CoastField = { key: string; data: Uint8Array<ArrayBuffer>; n: number };
/** The last board's, kept for the sea to lay. */
let baked: CoastField | null = null;

/** Bake a board's field, a tile at a time, so a board dealt while another is showing can
 *  be worked out over a few frames. */
export function* coastSteps(shape: BoardShape): Generator<void, void> {
  if (baked?.key === shape.key) return;
  const n = Math.min(512, Math.ceil(2 * shape.half * DENSITY));
  const at = (i: number) => -shape.half + ((i + 0.5) * 2 * shape.half) / n;
  /** The texels within `r` of the box [x0, x1] × [y0, y1], as index ranges. */
  const texels = (x0: number, x1: number, y0: number, y1: number, r: number) => {
    const index = (v: number) => ((v + shape.half) * n) / (2 * shape.half) - 0.5;
    const lo = (v: number) => clamp(Math.floor(index(v - r)), 0, n - 1);
    const hi = (v: number) => clamp(Math.ceil(index(v + r)), 0, n - 1);
    return [lo(x0), hi(x1), lo(y0), hi(y1)] as const;
  };

  // Each tile marks the texels on its top, and each coast side measures only the texels
  // within 2.5 of it: farther out the byte is already full on the sea, empty on land. An
  // archipelago has several times one island's coast, and this keeps its bake short.
  const land = new Uint8Array(n * n);
  for (const cell of shape.cells) {
    const [i0, i1, j0, j1] = texels(cell.x, cell.x, cell.y, cell.y, 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = at(i) - cell.x;
        const dy = at(j) - cell.y;
        if (
          Math.max(
            Math.abs(dx),
            Math.abs(0.5 * dx + APOTHEM * dy),
            Math.abs(-0.5 * dx + APOTHEM * dy),
          ) <= APOTHEM
        )
          land[j * n + i] = 1;
      }
    }
  }
  const d2 = new Float64Array(n * n).fill(Infinity);
  for (const cell of shape.cells) {
    yield;
    for (const side of cell.seaSides) {
      const a0 = (60 * side - 30) * DEG;
      const a1 = (60 * side + 30) * DEG;
      const [ax, ay] = [cell.x + Math.cos(a0), cell.y + Math.sin(a0)];
      const [bx, by] = [cell.x + Math.cos(a1), cell.y + Math.sin(a1)];
      const vx = bx - ax;
      const vy = by - ay;
      const [i0, i1, j0, j1] = texels(
        Math.min(ax, bx),
        Math.max(ax, bx),
        Math.min(ay, by),
        Math.max(ay, by),
        2.5,
      );
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const px = at(i);
          const py = at(j);
          const u = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
          const dx = px - ax - u * vx;
          const dy = py - ay - u * vy;
          d2[j * n + i] = Math.min(d2[j * n + i], dx * dx + dy * dy);
        }
      }
    }
  }
  yield;
  const data = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const d = Math.sqrt(d2[k]);
    data[k] = clamp(((land[k] ? -d : d) + 0.5) / 3, 0, 1) * 255;
  }
  baked = { key: shape.key, data, n };
}

function coastField(shape: BoardShape): CoastField {
  for (const step of coastSteps(shape)) void step;
  return baked!;
}

export function createSea(noise: Texture, rise: Rise) {
  const uniforms = {
    ...rise.uniforms,
    uTime: { value: 0 },
    /** The coast field and its reach, which the ground reads too. */
    uSdf: { value: null as DataTexture | null },
    uNoise: { value: noise },
    uHalf: { value: 1 },
    uLit: { value: new Color(SEA.lit) },
    uShelf: { value: new Color(SEA.shelf) },
    uSea: { value: new Color(SEA.sea) },
    uDeep: { value: new Color(SEA.deep) },
    uShallow: { value: new Color(SEA.shallow) },
    uFoam: { value: new Color(SEA.foam) },
    uGrout: { value: new Color(SEA.grout) },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uSdf; uniform sampler2D uNoise; uniform float uHalf;
      uniform vec3 uLit; uniform vec3 uShelf; uniform vec3 uSea; uniform vec3 uDeep;
      uniform vec3 uShallow; uniform vec3 uFoam; uniform vec3 uGrout;
      varying vec2 vW;
      ${RISE_GLSL}
      float coast(vec2 p) {
        vec2 uv = (p + uHalf) / (2.0 * uHalf);
        if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 2.5;
        float d = texture2D(uSdf, uv).r * 3.0 - 0.5;
        // Land still under the sea is open water that pales as it nears the surface, and is
        // land only once its tile has broken it.
        if (uRise < 1.0) {
          float up = risen(d < 0.0 ? hexOf(p) : p);
          d = mix(2.5, d, up * up);
        }
        return d;
      }
      void main() {
        float d = coast(vW);
        if (d < -0.07) { gl_FragColor = vec4(uGrout, 1.0); return; }
        float dw = max(d + 0.04, 0.0);
        // Two drifts of noise crossing: where they agree the surface gathers.
        vec4 slow = texture2D(uNoise, vW * 0.055 + vec2(uTime * 0.0022, -uTime * 0.0017));
        vec4 swell = texture2D(uNoise, vW.yx * 0.14 - vec2(uTime * 0.0051, uTime * 0.0034));
        // The water's depth: a pale shelf by the coast, the sea past it, the deep beyond,
        // the edges wandering; past the coast field's reach, darker toward the horizon.
        float depth = dw + (slow.r - 0.5) * 0.7 * smoothstep(0.1, 0.9, dw);
        vec3 col = mix(uShallow, uShelf, smoothstep(0.02, 0.5, depth));
        col = mix(col, uLit, smoothstep(0.25, 0.95, depth));
        col = mix(col, uSea, smoothstep(0.8, 2.1, depth));
        col = mix(col, uDeep, smoothstep(uHalf * 0.55, uHalf * 2.2, length(vW)) * 0.9);
        col *= 0.93 + 0.1 * slow.g + 0.08 * swell.r;
        // Crests: thin light lines where the swell's noise crosses its middle.
        float ridge = 1.0 - abs(swell.r + slow.g - 1.0) * 5.0;
        col += uShelf * 0.045 * smoothstep(0.4, 1.0, ridge) * smoothstep(0.15, 0.6, dw);
        // The island's shadow on the water, and the dark at its walls' foot.
        vec2 toSun = vec2(-0.768, -0.64);
        float shade = 1.0 - smoothstep(-0.04, 0.05, min(coast(vW + toSun * 0.16), coast(vW + toSun * 0.08)));
        col *= 1.0 - 0.3 * max(shade, 1.0 - smoothstep(0.0, 0.09, dw));
        // Surf: a broken line at the foot of the coast and waves that come in and fade,
        // both come and go along it.
        float reach = texture2D(uNoise, vW * 0.11 + vec2(uTime * 0.004, 0.0)).r;
        float alive = smoothstep(0.36, 0.62, reach);
        float wave = sin(dw * 13.0 + uTime * 1.5 + slow.r * 7.0 + swell.r * 5.0);
        float bands = smoothstep(0.74, 0.98, wave) * (1.0 - smoothstep(0.18, 0.72, dw))
          * smoothstep(0.04, 0.14, dw) * alive * (0.35 + 0.65 * swell.g);
        float surge = 0.05 + 0.055 * alive + 0.022 * sin(uTime * 1.3 + swell.r * 9.0);
        float contact = (1.0 - smoothstep(surge * 0.45, surge, dw + (swell.g - 0.5) * 0.07))
          * (0.55 + 0.45 * alive);
        if (uRise < 1.0) {
          // The water a tile throws off as it comes through.
          float up = risen(vW);
          float churn = smoothstep(0.6, 0.86, up) * (1.0 - smoothstep(0.93, 1.0, up));
          contact = max(contact, churn * (1.0 - smoothstep(0.05, 0.6, dw + (swell.g - 0.5) * 0.5)));
        }
        col = mix(col, uFoam, clamp(max(contact, bands * 0.6), 0.0, 0.94));
        // Sparse glints on open water, adrift with the swell.
        vec4 glint = texture2D(uNoise, vW * vec2(0.5, 0.95) + vec2(uTime * 0.009, uTime * 0.005));
        float sparkle = smoothstep(0.8, 0.97, glint.g) * smoothstep(0.56, 0.76, slow.r)
          * smoothstep(0.6, 1.4, dw);
        col += vec3(0.16, 0.15, 0.11) * sparkle;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(160, 160), material);
  mesh.rotation.x = -Math.PI / 2;
  // Drawn after the tiles, so the water they hide is never shaded.
  mesh.renderOrder = 0.5;
  return {
    mesh,
    uniforms,
    setShape(shape: BoardShape) {
      const { data, n } = coastField(shape);
      const field = new DataTexture(data, n, n, RedFormat);
      field.minFilter = field.magFilter = LinearFilter;
      field.needsUpdate = true;
      uniforms.uSdf.value?.dispose();
      uniforms.uSdf.value = field;
      uniforms.uHalf.value = shape.half;
    },
  };
}
