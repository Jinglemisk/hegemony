import { Vector2 } from "three";
import type { WebGLProgramParametersWithUniforms } from "three";
import type { BoardShape } from "./mapModel";

/**
 * The islands rising out of the sea, and sinking back: one number for the whole board
 * (0 under the water, 1 standing), read in the shaders. Each tile goes up as one column,
 * with everything on it, the middle of the board first. Only where a vertex is drawn
 * moves: the shadows are looked up where the land will stand, so the shadow map is right
 * at every height and is drawn once.
 */

/** Deep enough to hide the tallest thing on the board, the Oracle. */
const DEPTH = 1.25;
/** How much of the run the last tile waits for. */
const SPREAD = 0.55;

export const RISE_GLSL = /* glsl */ `
  uniform float uRise; uniform float uReach; uniform vec2 uOrigin;
  /** The centre of the hex a point lies in, so a tile and its trees move together. */
  vec2 hexOf(vec2 p) {
    vec2 q = p + uOrigin;
    vec3 c = vec3(0.57735 * q.x - q.y / 3.0, 0.0, q.y / 1.5);
    c.y = -c.x - c.z;
    vec3 r = floor(c + 0.5);
    vec3 d = abs(r - c);
    if (d.x > d.y && d.x > d.z) r.x = -r.y - r.z;
    else if (d.z > d.y) r.z = -r.x - r.y;
    return vec2(1.7320508 * (r.x + r.z * 0.5), 1.5 * r.z) - uOrigin;
  }
  /** How far the land at a point has come up. */
  float risen(vec2 p) {
    float wait = min(length(p) / uReach, 1.0) * ${SPREAD.toFixed(2)};
    float k = clamp((uRise - wait) / ${(1 - SPREAD).toFixed(2)}, 0.0, 1.0);
    return 1.0 - pow(1.0 - k, 3.0);
  }`;

/** The shader's `risen`, before its easing, for what is not drawn by it (a label): how
 *  far a tile has come up, `out` being its distance from the middle over the reach. */
export const tileRise = (rise: number, out: number) =>
  Math.min(1, Math.max(0, (rise - Math.min(out, 1) * SPREAD) / (1 - SPREAD)));

export function createRise() {
  const uniforms = {
    uRise: { value: 1 },
    uReach: { value: 1 },
    uOrigin: { value: new Vector2() },
  };
  /** Patch a material's shader; every material that stands on the land takes it. */
  const patch = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      ${RISE_GLSL}
      ${shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        if (uRise < 1.0) {
          vec4 stands = modelMatrix * vec4(position, 1.0);
          #ifdef USE_INSTANCING
            stands = modelMatrix * instanceMatrix[3];
          #endif
          mvPosition.xyz -= viewMatrix[1].xyz * ${DEPTH.toFixed(2)} * (1.0 - risen(hexOf(stands.xz)));
          gl_Position = projectionMatrix * mvPosition;
        }`,
      )}`;
  };
  return {
    uniforms,
    patch,
    setShape(shape: BoardShape) {
      uniforms.uReach.value = shape.reach;
      uniforms.uOrigin.value.set(shape.origin.x, shape.origin.y);
    },
  };
}

export type Rise = ReturnType<typeof createRise>;
