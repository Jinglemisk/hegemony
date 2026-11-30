import { Color } from "three";
import type { MeshToonMaterial, Texture } from "three";
import type { Terrain } from "../../../game/types";
import type { BoardShape } from "./mapModel";
import { GROUND } from "./palette";

/**
 * The land's surface: a pattern on each tile's top, chosen by its terrain, and sand where
 * the coast is near. It is drawn in the tile material's own shader, on the colour before
 * the light, so shadows and the tone ramp still work on it and the tiles stay one draw
 * call. The sand reads the sea's own coast field, so sand and shallows meet at the coast.
 *
 * The patterns come from the baked noise, whose mipmaps filter them; the furrows, which
 * are computed, fade out by the pixels they cover, or they would shimmer in the overview.
 * Where a tile wears its owner's paint the pattern is light and dark only, so the paint
 * keeps its hue.
 */

const TERRAINS: readonly Terrain[] = ["plains", "hill", "forest", "mountain", "oracle"];
/** A terrain as the tile shader takes it. */
export const terrainIndex = (terrain: Terrain) => TERRAINS.indexOf(terrain);

export function groundMaterial(
  material: MeshToonMaterial,
  { coast, noise, shape }: { coast: Texture; noise: Texture; shape: BoardShape },
) {
  const uniforms = {
    uCoast: { value: coast },
    uNoise: { value: noise },
    uHalf: { value: shape.half },
    ...Object.fromEntries(
      Object.entries(GROUND).map(([name, colour]) => [
        `u${name[0].toUpperCase()}${name.slice(1)}`,
        { value: new Color(colour) },
      ]),
    ),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      // The terrain, and how far the tile wears its owner's paint.
      attribute vec2 aTerrain;
      attribute vec4 aFrom;
      varying vec2 vGround;
      varying vec2 vTile;
      varying float vTop;
      flat varying float vTerrain;
      flat varying float vPaint;
      flat varying vec4 vFrom;
      ${shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGround = (instanceMatrix * vec4(position, 1.0)).xz;
        vTile = position.xz;
        vTop = normal.y;
        vTerrain = aTerrain.x;
        vPaint = aTerrain.y;
        vFrom = aFrom;`,
      )}`;
    shader.fragmentShader = `
      uniform sampler2D uCoast; uniform sampler2D uNoise; uniform float uHalf;
      ${Object.keys(GROUND)
        .map((name) => `uniform vec3 u${name[0].toUpperCase()}${name.slice(1)};`)
        .join(" ")}
      varying vec2 vGround;
      varying vec2 vTile;
      varying float vTop;
      flat varying float vTerrain;
      flat varying float vPaint;
      flat varying vec4 vFrom;
      vec3 groundAt(vec3 base, float paint) {
        vec2 p = vGround;
        // Broad, warped brushwork: no tile is one flat tone, and none repeats another.
        vec4 broad = texture2D(uNoise, p * 0.19);
        vec2 warp = (broad.rg - 0.5) * 0.22;
        vec4 mid = texture2D(uNoise, p.yx * 0.43 + warp);
        float tone = (broad.r - 0.5) * 0.2 + (mid.r - 0.5) * 0.14;
        vec3 hue = base;
        if (vTerrain < 0.5) {
          // Plains: strips of plough land, each its own way, some ripe and some fallow.
          vec4 strip = texture2D(uNoise, p * 0.085 + warp * 0.12);
          float a = floor(strip.a * 5.0) * 0.63 + 0.3;
          vec2 dir = vec2(cos(a), sin(a));
          float across = dot(p + warp * 0.25, dir);
          float px = fwidth(dot(p, dir)) * 17.0;
          float furrow = sin(across * 6.2832 * 17.0) * (1.0 - smoothstep(0.25, 0.6, px));
          hue = mix(hue, uRipe, smoothstep(0.45, 0.8, strip.a) * 0.7);
          hue = mix(hue, uFallow, (1.0 - smoothstep(0.12, 0.35, strip.a)) * 0.55);
          tone += furrow * 0.07 * (0.6 + 0.8 * mid.g);
          tone -= (1.0 - smoothstep(0.02, 0.1, strip.b)) * 0.1;
        } else if (vTerrain < 1.5) {
          // Hills: dry grass in drifts, and scrub in tufts where the drift is thick.
          vec4 tuft = texture2D(uNoise, p * 0.36 + warp * 0.5);
          float grown = smoothstep(0.42, 0.68, broad.r + (tuft.a - 0.5) * 0.5);
          float bush = smoothstep(0.22, 0.45, tuft.b) * step(0.45, tuft.a) * grown;
          hue = mix(hue, uScrub, grown * 0.3 + bush * 0.55);
          tone -= bush * 0.1;
          tone += (mid.g - 0.5) * 0.16;
        } else if (vTerrain < 2.5) {
          // Forest: leaf litter, dark under the trees, with fallen ochre.
          vec4 leaf = texture2D(uNoise, p * 0.62 + warp);
          hue = mix(hue, uMoss, smoothstep(0.4, 0.75, mid.r) * 0.6);
          hue = mix(hue, uLitter, step(0.7, leaf.a) * smoothstep(0.12, 0.3, leaf.b) * 0.5);
          tone += (leaf.a - 0.5) * 0.16 * smoothstep(0.05, 0.2, leaf.b) - 0.02;
        } else if (vTerrain < 3.5) {
          // Mountains: broken scree, each stone its own grey, cracks between.
          vec4 slab = texture2D(uNoise, p * 0.1 + warp * 0.3);
          vec4 stone = texture2D(uNoise, p * 0.33 + warp * 0.35);
          hue = mix(hue, uScree, smoothstep(0.35, 0.75, stone.a) * 0.6);
          tone += (stone.a - 0.5) * 0.18 + (slab.a - 0.5) * 0.1;
          tone -= (1.0 - smoothstep(0.02, 0.14, stone.b)) * 0.16;
        } else {
          // The Oracle's ground: worn flags.
          vec4 flag = texture2D(uNoise, p * 0.17);
          tone += (flag.a - 0.5) * 0.1 - (1.0 - smoothstep(0.01, 0.08, flag.b)) * 0.12;
        }
        vec3 col = mix(hue, base, paint);
        // Paint can be near black, where a share of nothing shows nothing: lift it too.
        col = col * (1.0 + tone) + paint * max(tone, 0.0) * 0.12;
        // Sand along the coast, its edge broken.
        float inland = 0.5 - texture2D(uCoast, (p + uHalf) / (2.0 * uHalf)).r * 3.0;
        float sand = 1.0 - smoothstep(0.07, 0.19, inland + (mid.r - 0.5) * 0.13);
        vec3 shore = uSand * (1.0 + (mid.g - 0.5) * 0.14);
        return mix(col, shore, sand * mix(0.85, 0.3, paint));
      }
      ${shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // A tile changing hands: its new colour spreads from the middle over the old.
        float wiped = 1.0;
        if (vFrom.a < 1.0) {
          wiped = 1.0 - smoothstep(vFrom.a * 1.15 - 0.12, vFrom.a * 1.15, length(vTile));
          diffuseColor.rgb = mix(vFrom.rgb, diffuseColor.rgb, wiped);
        }
        if (vTop > 0.5) diffuseColor.rgb = groundAt(diffuseColor.rgb, vPaint);`,
      )}`;
  };
}
