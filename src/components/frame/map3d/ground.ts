import { Color } from "three";
import type { MeshToonMaterial, Texture } from "three";
import type { Terrain } from "../../../game/types";
import type { createPaintings } from "./paintings";
import { GROUND } from "./palette";
import type { Rise } from "./rise";

/**
 * The land's surface: a painting on each tile's top, chosen by its terrain, and sand where
 * the coast is near. It is drawn in the tile material's own shader, on the colour before
 * the light, so shadows and the tone ramp still work on it and the tiles stay one draw
 * call. The sand reads the sea's own coast field, so sand and shallows meet at the coast.
 *
 * Where a tile wears its owner's paint the painting is light and dark only, so the paint
 * keeps its hue. A drought dries the plains' colour out and cracks them, paint or no.
 *
 * The owner picked the paintings' own colours (2026-11-30, confirmed 2026-12-10) over the
 * same paintings in the palette's colours and over patterns drawn from the noise.
 */

const TERRAINS: readonly Terrain[] = ["plains", "hill", "forest", "mountain", "oracle"];
/** A terrain as the tile shader takes it. */
export const terrainIndex = (terrain: Terrain) => TERRAINS.indexOf(terrain);

export function groundMaterial(
  material: MeshToonMaterial,
  {
    coast,
    half,
    noise,
    paintings,
    rise,
  }: {
    /** The sea's coast field and its reach, shared: a new board changes both at once. */
    coast: { value: Texture | null };
    half: { value: number };
    noise: Texture;
    paintings: ReturnType<typeof createPaintings>;
    rise: Rise;
  },
) {
  const uniforms = {
    ...paintings.uniforms,
    uCoast: coast,
    uNoise: { value: noise },
    uHalf: half,
    ...Object.fromEntries(
      Object.entries(GROUND).map(([name, colour]) => [
        `u${name[0].toUpperCase()}${name.slice(1)}`,
        { value: new Color(colour) },
      ]),
    ),
  };
  material.onBeforeCompile = (shader) => {
    rise.patch(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      // The terrain, how far the tile wears its owner's paint, and how far the year's card
      // has left it barren.
      attribute vec3 aTerrain;
      attribute vec4 aFrom;
      varying vec2 vGround;
      varying vec2 vTile;
      varying float vTop;
      flat varying float vTerrain;
      flat varying float vPaint;
      flat varying float vWoe;
      flat varying vec4 vFrom;
      // Which way its painting lies, in twelfths; odd ones are mirrored.
      flat varying float vTurn;
      ${shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGround = (instanceMatrix * vec4(position, 1.0)).xz;
        vTile = position.xz;
        vTop = normal.y;
        vTerrain = aTerrain.x;
        vPaint = aTerrain.y;
        vWoe = aTerrain.z;
        vFrom = aFrom;
        vTurn = floor(fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 43758.5) * 12.0);`,
      )}`;
    shader.fragmentShader = `
      uniform sampler2D uCoast; uniform sampler2D uNoise; uniform float uHalf;
      uniform highp sampler2DArray uPaintings; uniform vec3 uMeans[4]; uniform float uLoaded;
      ${Object.keys(GROUND)
        .map((name) => `uniform vec3 u${name[0].toUpperCase()}${name.slice(1)};`)
        .join(" ")}
      varying vec2 vGround;
      varying vec2 vTile;
      varying float vTop;
      flat varying float vTerrain;
      flat varying float vPaint;
      flat varying float vWoe;
      flat varying vec4 vFrom;
      flat varying float vTurn;
      vec3 groundAt(vec3 base, float paint) {
        vec2 p = vGround;
        // Broad, warped brushwork: no tile is one flat tone, and none repeats another.
        vec4 broad = texture2D(uNoise, p * 0.19);
        vec2 warp = (broad.rg - 0.5) * 0.22;
        vec4 mid = texture2D(uNoise, p.yx * 0.43 + warp);
        float tone = (broad.r - 0.5) * 0.2 + (mid.r - 0.5) * 0.14;
        vec3 hue = base;
        if (vTerrain < 3.5) {
          int k = int(vTerrain + 0.5);
          float a = vTurn * 0.5236;
          vec2 uv = mat2(cos(a), sin(a), -sin(a), cos(a)) * vTile * 0.49 + 0.5;
          if (mod(vTurn, 2.0) > 0.5) uv.x = 1.0 - uv.x;
          vec3 art = texture(uPaintings, vec3(uv, vTerrain)).rgb;
          vec3 mean = uMeans[k];
          const vec3 LUMA = vec3(0.3, 0.59, 0.11);
          tone = (dot(art, LUMA) / dot(mean, LUMA) - 1.0) * uLoaded * paint * 0.6;
          hue = mix(base, art, uLoaded);
        }
        if (vTerrain > 3.5) {
          // The Oracle's ground: worn flags.
          vec4 flag = texture2D(uNoise, p * 0.17);
          tone += (flag.a - 0.5) * 0.1 - (1.0 - smoothstep(0.01, 0.08, flag.b)) * 0.12;
        }
        // What the year's card does to the land, wide enough to read in the overview.
        float lum = dot(hue, vec3(0.3, 0.59, 0.11));
        if (vTerrain < 0.5 && vWoe > 0.0) {
          // Drought: the colour baked out of the plain, and the mud cracked into plates.
          vec4 mud = texture2D(uNoise, p * 0.13 + warp * 0.22);
          vec4 chip = texture2D(uNoise, p.yx * 0.31 + warp * 0.3);
          hue = mix(hue, uParched * (0.55 + 0.75 * lum) * (0.93 + 0.14 * mud.a), vWoe * 0.85);
          float crack = 1.0 - smoothstep(0.02, 0.1, mud.b);
          crack = max(crack, (1.0 - smoothstep(0.01, 0.07, chip.b)) * 0.55);
          tone -= crack * vWoe * 0.5;
        } else if (vTerrain > 1.5 && vTerrain < 2.5 && vWoe > 0.0) {
          // Wildfire: burnt to ash in patches, what is left of the green showing through.
          float burn = smoothstep(0.34, 0.5, broad.r * 0.6 + mid.r * 0.4) * vWoe;
          hue = mix(hue, uAsh * (0.5 + 1.3 * lum + 0.5 * (mid.g - 0.5)), burn * 0.92);
          tone -= burn * 0.12;
          tone += (1.0 - burn) * vWoe * paint * 0.2;
        } else if (vTerrain > 2.5 && vTerrain < 3.5 && vWoe > 0.0) {
          // Silent mines: water standing in the hollows, a wet rim round it.
          float low = broad.r * 0.65 + mid.r * 0.35;
          float pool = (1.0 - smoothstep(0.43, 0.47, low)) * vWoe;
          float rim = (1.0 - smoothstep(0.47, 0.53, low)) * vWoe;
          hue = mix(hue * (1.0 - 0.22 * rim), uFlood * (0.85 + 0.5 * (mid.g - 0.35)), pool * 0.9);
          tone -= pool * paint * 0.22;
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
