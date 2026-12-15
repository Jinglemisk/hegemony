import {
  CustomBlending,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGL3DRenderTarget,
  WebGLRenderTarget,
} from "three";
import type { PerspectiveCamera, WebGLRenderer } from "three";
import { CLOUD } from "./palette";

/**
 * The clouds the camera falls through as a game begins: one bank of weather over the
 * board, marched through in a shader, so it has a near side and a far side, lights and
 * shades itself from the board's own sun, and slides past as the camera moves. It is
 * marched at a fraction of the screen's resolution (clouds are soft) into a texture of its
 * own, then laid over the drawn board with the shadow it casts there.
 */

/** Where the bank is and how much of it there is, frame by frame. */
export type Clouds = {
  /** The bank's foot, in world units above the camera: under 0 the camera looks down on it. */
  foot: number;
  /** How tall it stands. */
  tall: number;
  /** How much of the sky it fills: 0 none, 1 no gap. */
  cover: number;
  /** How much thicker it is toward the screen's edges: it closes in, and opens, from there. */
  ring: number;
  /** What hides the rest at the thick of it: 1 nothing shows through. */
  veil: number;
  /** The shadow clouds cast on the sea and the land: how dark, and how much of it. */
  shade: number;
  shadow: number;
  /** How far the wind has carried it, and how far the camera has fallen through it. */
  wind: number;
  drop: number;
};

/** Four texels to the finest cell: fewer, and the clouds near the eye show the grid. */
const NOISE = 128;
/** Device pixels to one marched pixel: at first, and on a GPU that cannot keep up. */
const COARSE = [4, 6, 9];

const QUAD = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** One slice of the noise: R the billows (gradient noise swollen by cells), G, B and A
 *  cells at three sizes, all tiling, so the march reads every size from one texture. */
const BAKE = /* glsl */ `
  varying vec2 vUv;
  uniform float uSlice;
  vec3 hash(vec3 p) {
    uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673U, 3812015801U, 2798796415U);
    uint n = q.x ^ q.y ^ q.z;
    q = n * uvec3(1597334673U, 3812015801U, 2798796415U);
    return vec3(q) / float(0xffffffffU);
  }
  float cells(vec3 p, float n) {
    p *= n;
    vec3 at = floor(p);
    float near = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 cell = vec3(x, y, z);
      vec3 to = cell + hash(mod(at + cell, n)) - (p - at);
      near = min(near, dot(to, to));
    }
    return 1.0 - sqrt(near);
  }
  float gradient(vec3 p, float n) {
    p *= n;
    vec3 at = floor(p);
    vec3 f = p - at;
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float sum = 0.0;
    for (int k = 0; k < 8; k++) {
      vec3 c = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
      vec3 g = hash(mod(at + c, n)) * 2.0 - 1.0;
      vec3 w = mix(1.0 - u, u, c);
      sum += dot(g, f - c) * w.x * w.y * w.z;
    }
    return sum;
  }
  void main() {
    vec3 p = vec3(vUv, uSlice);
    float billow = 0.5 + 0.5 * (gradient(p, 4.0) + 0.5 * gradient(p, 8.0) + 0.25 * gradient(p, 16.0)) * 1.5;
    float big = cells(p, 4.0) * 0.625 + cells(p, 8.0) * 0.25 + cells(p, 16.0) * 0.125;
    float mid = cells(p, 8.0) * 0.625 + cells(p, 16.0) * 0.25 + cells(p, 32.0) * 0.125;
    float fine = cells(p, 16.0) * 0.75 + cells(p, 32.0) * 0.25;
    gl_FragColor = vec4(clamp(mix(big, 1.0, billow * 0.62), 0.0, 1.0), big, mid, fine);
  }`;

const MARCH = /* glsl */ `
  precision highp sampler3D;
  varying vec2 vUv;
  uniform sampler3D uNoise;
  uniform mat4 uUnproject; uniform mat4 uCamera;
  uniform float uFoot; uniform float uTall; uniform float uCover; uniform float uRing;
  uniform float uVeil; uniform float uShade; uniform float uShadow; uniform float uWind; uniform float uDrop;
  uniform vec3 uSun; uniform vec3 uLit; uniform vec3 uDim; uniform vec2 uAspect;
  const int STEPS = 34;

  /** How thick the bank is at a point: x and z in the world, y up from its foot, 0 to 1. */
  float bank(vec3 p, float cover, bool rough) {
    float h = p.y;
    if (h <= 0.0 || h >= 1.0) return 0.0;
    vec3 q = vec3(p.x + uWind, p.y * uTall + uDrop, p.z + uWind * 0.35);
    vec4 n = texture(uNoise, q * 0.042);
    // Flat feet and round heads.
    float form = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.3, 1.0, h));
    float body = n.r * 0.72 + n.g * 0.28 - (1.0 - cover) - (1.0 - form) * 0.42;
    if (body <= 0.0) return 0.0;
    if (rough) return clamp(body * 2.6, 0.0, 1.0);
    // Bitten by finer billows: round outside, wispy underneath.
    vec4 e = texture(uNoise, q * 0.15);
    vec4 d = texture(uNoise, q * 0.47);
    float bite = e.g * 0.55 + e.b * 0.25 + d.g * 0.2;
    bite = mix(bite, 1.0 - bite, smoothstep(0.05, 0.45, h));
    return clamp((body - bite * 0.3) * 4.5, 0.0, 1.0);
  }

  void main() {
    vec4 far = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 ray = normalize(mat3(uCamera) * (far.xyz / far.w));
    vec3 eye = uCamera[3].xyz;
    vec2 off = (vUv - 0.5) * uAspect;
    float cover = clamp(uCover + uRing * (dot(off, off) * 2.2 - 0.35), 0.0, 1.0);

    // The bank's shadow on the board, where this pixel's ray meets the sea.
    float dark = 0.0;
    if (uShade > 0.0 && ray.y < -0.01) {
      vec3 ground = eye + ray * (-eye.y / ray.y);
      vec2 under = ground.xz + uSun.xz / uSun.y * 9.0;
      float thick = bank(vec3(under.x, 0.35, under.y), uShadow, true);
      dark = smoothstep(0.0, 0.7, thick) * uShade;
    }

    float down = min(ray.y, -0.02);
    float t0 = uFoot + uTall < 0.0 ? (uFoot + uTall) / down : 0.0;
    float t1 = uFoot < 0.0 ? uFoot / down : 0.0;
    vec3 light = vec3(0.0);
    float through = 1.0;
    if (t1 > t0 && cover > 0.0) {
      // Finer steps near the eye, each pixel's begun a little apart so no step shows.
      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float last = t0;
      float toSun = max(dot(ray, uSun), 0.0);
      float glow = 0.75 + 0.5 * pow(toSun, 6.0);
      for (int i = 0; i < STEPS; i++) {
        float k = (float(i) + jitter) / float(STEPS);
        float t = mix(t0, t1, k * mix(1.0, k, 0.55));
        float span = t - last;
        last = t;
        vec3 p = eye + ray * t;
        p.y = (ray.y * t - uFoot) / uTall;
        float thick = bank(p, cover, false);
        if (thick > 0.0) {
          // What stands between here and the sun.
          float block = 0.0;
          for (int j = 1; j <= 3; j++) {
            float s = float(j * j) * 0.34;
            vec3 b = p + vec3(uSun.x, uSun.y / uTall, uSun.z) * s;
            block += bank(b, cover, true) * float(j) * 0.62;
          }
          float lit = exp(-block * 1.7) * 0.7 + exp(-block * 0.35) * 0.3;
          vec3 tint = mix(uDim * (0.8 + 0.3 * p.y), uLit, clamp(lit * glow * 1.3, 0.0, 1.0));
          float stop = 1.0 - exp(-thick * span * 2.4);
          light += tint * stop * through;
          through *= 1.0 - stop;
          if (through < 0.03) break;
        }
      }
    }
    // At the thick of it nothing shows through: billows that swell past the eye, three
    // deep, each begun small and gone before it is too large.
    if (uVeil > 0.0) {
      float lump = 0.0;
      for (int i = 0; i < 3; i++) {
        float age = fract(uDrop * -0.045 + float(i) / 3.0);
        float size = mix(1.15, 0.16, sqrt(age));
        vec4 n = texture(uNoise, vec3(off * size, float(i) * 0.31 + 0.1));
        vec4 d = texture(uNoise, vec3(off * size * 3.1, float(i) * 0.37 + 0.2));
        lump += (n.r * 0.55 + n.b * 0.25 + d.g * 0.2) * (1.0 - abs(2.0 * age - 1.0)) / 1.5;
      }
      vec3 mist = mix(uDim, uLit, smoothstep(0.38, 0.74, lump) * 0.85 + 0.15);
      light = mix(light + mist * through, mist, uVeil * uVeil * 0.75) * uVeil + light * (1.0 - uVeil);
      through *= 1.0 - uVeil;
    }
    gl_FragColor = vec4(light, 1.0 - through * (1.0 - dark));
  }`;

/** The march laid over the board, its coarse pixels smoothed. */
const LAY = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uMarch; uniform vec2 uPixel;
  void main() {
    vec4 sum = texture2D(uMarch, vUv) * 0.25;
    sum += texture2D(uMarch, vUv + uPixel * vec2(0.9, 0.35)) * 0.1875;
    sum += texture2D(uMarch, vUv + uPixel * vec2(-0.35, 0.9)) * 0.1875;
    sum += texture2D(uMarch, vUv + uPixel * vec2(-0.9, -0.35)) * 0.1875;
    sum += texture2D(uMarch, vUv + uPixel * vec2(0.35, -0.9)) * 0.1875;
    gl_FragColor = sum;
  }`;

export function createClouds(renderer: WebGLRenderer, sun: Vector3) {
  const flat = new OrthographicCamera();
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const page = new Scene().add(quad);
  const draw = (material: ShaderMaterial, target: WebGLRenderTarget | null, layer?: number) => {
    quad.material = material;
    renderer.setRenderTarget(target, layer);
    renderer.render(page, flat);
  };

  const noise = new WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
  const { texture } = noise;
  texture.format = RGBAFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;

  const march = new WebGLRenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType });
  const uniforms = {
    uNoise: { value: texture },
    uUnproject: { value: new Matrix4() },
    uCamera: { value: new Matrix4() },
    uFoot: { value: 0 },
    uTall: { value: 1 },
    uCover: { value: 0 },
    uRing: { value: 0 },
    uVeil: { value: 0 },
    uShade: { value: 0 },
    uShadow: { value: 0 },
    uWind: { value: 0 },
    uDrop: { value: 0 },
    uSun: { value: sun.clone().normalize() },
    uLit: { value: new Vector3(...CLOUD.lit) },
    uDim: { value: new Vector3(...CLOUD.dim) },
    uAspect: { value: new Vector2(1, 1) },
  };
  const raw = { vertexShader: QUAD, depthTest: false, depthWrite: false };
  const marching = new ShaderMaterial({
    ...raw,
    uniforms,
    fragmentShader: MARCH,
    blending: NoBlending,
  });
  const laying = new ShaderMaterial({
    ...raw,
    uniforms: { uMarch: { value: march.texture }, uPixel: { value: new Vector2() } },
    fragmentShader: LAY,
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });

  let screen = [1, 1];
  let level = 0;
  const resize = (width: number, height: number) => {
    screen = [width, height];
    const w = Math.max(1, Math.ceil(width / COARSE[level]));
    const h = Math.max(1, Math.ceil(height / COARSE[level]));
    march.setSize(w, h);
    laying.uniforms.uPixel.value.set(1 / w, 1 / h);
    uniforms.uAspect.value.set(width / height, 1);
  };

  return {
    resize,
    /** Frames are late: march fewer pixels. Soft as they are, the clouds hardly show it. */
    coarsen() {
      if (level === COARSE.length - 1) return;
      level += 1;
      resize(screen[0], screen[1]);
    },
    /** Draw the noise and build both shaders, before a frame needs them. */
    async prepare() {
      const baking = new ShaderMaterial({
        ...raw,
        uniforms: { uSlice: { value: 0 } },
        fragmentShader: BAKE,
        blending: NoBlending,
      });
      for (const material of [baking, marching, laying]) {
        quad.material = material;
        await renderer.compileAsync(page, flat);
      }
      for (let i = 0; i < NOISE; i++) {
        baking.uniforms.uSlice.value = (i + 0.5) / NOISE;
        draw(baking, noise as unknown as WebGLRenderTarget, i);
      }
      baking.dispose();
      draw(marching, march);
      draw(laying, null);
    },
    /** Lay the clouds over what the renderer has just drawn. */
    render(clouds: Clouds, camera: PerspectiveCamera) {
      uniforms.uUnproject.value.copy(camera.projectionMatrixInverse);
      uniforms.uCamera.value.copy(camera.matrixWorld);
      uniforms.uFoot.value = clouds.foot;
      uniforms.uTall.value = clouds.tall;
      uniforms.uCover.value = clouds.cover;
      uniforms.uRing.value = clouds.ring;
      uniforms.uVeil.value = clouds.veil;
      uniforms.uShade.value = clouds.shade;
      uniforms.uShadow.value = clouds.shadow;
      uniforms.uWind.value = clouds.wind;
      uniforms.uDrop.value = clouds.drop;
      draw(marching, march);
      const { autoClear } = renderer;
      renderer.autoClear = false;
      draw(laying, null);
      renderer.autoClear = autoClear;
    },
  };
}
