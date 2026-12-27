/**
 * Living glass kit: the pieces every Alien chamber outside the Horizon Harp is built from, so all of
 * them share one world. Dark blown glass, sapphire for the breath, molten gold only when it is earned.
 *
 * Everything that moves here moves because of the person: the wave is their own recent heart rate,
 * the travelling light is their own last beats, and the air around it swells with their breath.
 */

import * as THREE from 'three';
import type { AlienRenderFrame } from './alienTypes.ts';
import {
  computeBishopTubeFrames,
  createDynamicTubeGeometry,
  createFrameClock,
  createSmoothWaveformReader,
  writeTubeGeometryFromFrames
} from './horizonGlassScenes.ts';
import {
  createLiquidCoreMaterial,
  createPhasePearlMaterial,
  createSmokedGlassBackMaterial,
  createSmokedGlassTubeMaterial,
  createSoftGlowTexture,
  createStarLensTexture
} from './horizonGlassShaders.ts';

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Repeatable 0..1 noise, so a scene looks the same each time it is opened. */
export const hash = (i: number) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export const BEAT_SLOTS = 5;
const NO_BEAT = 99;

export interface Living {
  dt: number;
  reset: boolean;
  /** Decoration clock. It stands still while motion is calm. */
  t: number;
  breath: number;
  pulse: number;
  /** The chamber's own goal, 0..1 */
  goal: number;
  gold: number;
  reward: number;
  /** 0..1, one slow swell when the goal is reached */
  arrival: number;
  /** Seconds since each of the last beats, newest first */
  beatAges: number[];
  /** The person's heart rate around a closed loop, about -1..1, newest near u = 0.9 */
  loopWave: (u: number) => number;
  /** The same rhythm from oldest (0) to now (1) */
  wave: (u: number) => number;
}

export function createLivingTracker() {
  const clock = createFrameClock();
  const reader = createSmoothWaveformReader();
  const beatAges = new Array<number>(BEAT_SLOTS).fill(NO_BEAT);
  let lastCount = -1;
  const wave = (u: number) => reader.sampleNorm(u);
  const loopWave = (u: number) => {
    const s = u - Math.floor(u);
    const seam = smoothstep(0.9, 1, s);
    return wave(Math.min(1, s / 0.9)) * (1 - seam) + wave(0) * seam;
  };
  const L: Living = {
    dt: 0, reset: true, t: 0, breath: 0.5, pulse: 0, goal: 0, gold: 0, reward: 0, arrival: 0, beatAges, loopWave, wave
  };
  return (f: AlienRenderFrame): Living => {
    const { dt, reset } = clock(f);
    reader.update(f.waveformSmooth, f.hrScrollFrac, dt, reset);
    const goal = clamp(f.goal ?? Math.max(f.coherence, f.mayerLock), 0, 1);
    const k = reset ? 1 : 1 - Math.exp(-dt * 1.6);
    L.dt = dt;
    L.reset = reset;
    L.t = f.nowSec;
    L.breath = clamp(f.breathVal, 0, 1);
    L.pulse = f.beatPulse;
    L.goal += (goal - L.goal) * k;
    L.gold += (smoothstep(0.24, 0.84, goal) - L.gold) * k;
    L.reward += (smoothstep(0.68, 0.9, goal) - L.reward) * k;
    L.arrival = clamp(f.arrival ?? 0, 0, 1);
    for (let i = 0; i < BEAT_SLOTS; i++) beatAges[i] = Math.min(NO_BEAT, beatAges[i] + dt);
    if (f.beatCount !== lastCount) {
      if (lastCount >= 0 && f.hasLiveSignal) {
        beatAges.pop();
        beatAges.unshift(0);
      }
      lastCount = f.beatCount;
    }
    return L;
  };
}

export interface GlassTextures {
  star: THREE.Texture;
  /** A plain white glow, coloured where it is used */
  glow: THREE.Texture;
  cyan: THREE.Texture;
}

export function createGlassTextures(): GlassTextures {
  return {
    star: createStarLensTexture('#fffef6', '#f59e0b', 512, 1.0),
    glow: createSoftGlowTexture('rgba(255, 255, 255, 0.85)', 'rgba(214, 214, 214, 0.27)', 256),
    cyan: createSoftGlowTexture('rgba(215, 242, 255, 0.82)', 'rgba(37, 150, 230, 0.24)', 256)
  };
}

const COOL = new THREE.Color(0x38bdf8);
const DAWN = new THREE.Color(0xfff0d4);
const GOLD = new THREE.Color(0xffab3d);

/** Blue to gold by way of warm white, since the straight road between them is grey. */
export const goldTint = (out: THREE.Color, gold: number) => {
  const g = clamp(gold, 0, 1);
  return g < 0.5 ? out.copy(COOL).lerp(DAWN, g * 2) : out.copy(DAWN).lerp(GOLD, g * 2 - 1);
};

function shellMaterials(thick: number) {
  const back = createSmokedGlassBackMaterial({ tintHex: 0x0b366a, opacity: 0.56 });
  const front = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x0c6cb8),
    causticStrength: 0.4,
    baseAlpha: 0.03,
    rimBoost: 1.12 * thick,
    stripBoost: 1.12
  });
  return { back, front };
}

export interface CoreLook {
  gold?: number;
  hdr?: number;
  head?: number;
  reward?: number;
}

export interface GlassPiece {
  group: THREE.Group;
  core: THREE.ShaderMaterial;
  front: THREE.ShaderMaterial;
  light: (L: Living, look?: CoreLook) => void;
}

function lightPiece(core: THREE.ShaderMaterial, front: THREE.ShaderMaterial) {
  return (L: Living, look: CoreLook = {}) => {
    const gold = look.gold ?? L.gold;
    const reward = look.reward ?? L.reward;
    core.uniforms.uTime.value = L.t;
    core.uniforms.uPulse.value = L.pulse;
    core.uniforms.uGoldBlend.value = gold;
    core.uniforms.uReward.value = reward;
    if (look.hdr !== undefined) core.uniforms.uHdrScale.value = look.hdr;
    if (look.head !== undefined) core.uniforms.uHeadU.value = ((look.head % 1) + 1) % 1;
    front.uniforms.uPulse.value = L.pulse;
    front.uniforms.uGoldMix.value = 0.04 + gold * 0.5 + reward * 0.2;
  };
}

export interface GlassTube extends GlassPiece {
  shape: (
    at: (u: number, out: THREE.Vector3) => void,
    glassRadius: (u: number) => number,
    coreRadius: (u: number) => number
  ) => void;
}

/** A glass tube whose path is redrawn every frame. */
export function glassTube(
  segs: number,
  closed: boolean,
  opts: { comet?: boolean; floor?: number; sharpness?: number; radial?: number; fadeEnds?: boolean } = {}
): GlassTube {
  const radial = opts.radial ?? 20;
  const { back, front } = shellMaterials(1);
  const core = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: 1.3,
    cometMode: opts.comet ?? false,
    cometSharpness: opts.sharpness ?? 2.2,
    cometBaseFloor: opts.floor ?? 0.12,
    fadeEnds: opts.fadeEnds ?? false
  });
  const shellGeo = createDynamicTubeGeometry(segs, radial);
  const coreGeo = createDynamicTubeGeometry(segs, 12);
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    group.add(m);
  };
  add(shellGeo, back, 1);
  add(coreGeo, core, 3);
  add(shellGeo, front, 6);
  return {
    group,
    core,
    front,
    light: lightPiece(core, front),
    shape: (at, glassRadius, coreRadius) => {
      const twist = computeBishopTubeFrames(segs, closed, at, false);
      writeTubeGeometryFromFrames(shellGeo, segs, radial, closed, twist, glassRadius);
      writeTubeGeometryFromFrames(coreGeo, segs, 12, closed, twist, coreRadius);
    }
  };
}

export interface GlassPearl {
  group: THREE.Group;
  light: (L: Living, gold?: number, strength?: number) => void;
}

/** A molten bead with its own soft light: the heart itself, or something the heart has earned. */
export function glassPearl(radius: number, tex: GlassTextures, haloScale = 7): GlassPearl {
  const mat = createPhasePearlMaterial(true, true);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), mat);
  bead.renderOrder = 4;
  const haloMat = new THREE.SpriteMaterial({
    map: tex.glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const halo = new THREE.Sprite(haloMat);
  halo.renderOrder = 5;
  const group = new THREE.Group();
  group.add(bead, halo);
  return {
    group,
    light: (L, gold = L.gold, strength = 1) => {
      mat.uniforms.uPulse.value = L.pulse;
      mat.uniforms.uGoldBlend.value = gold;
      bead.scale.setScalar(1 + L.pulse * 0.14);
      goldTint(haloMat.color, gold);
      haloMat.opacity = clamp((0.34 + L.pulse * 0.22 + L.reward * 0.2) * strength, 0, 1);
      halo.scale.setScalar(radius * haloScale * (1 + L.pulse * 0.12 + L.breath * 0.1));
    }
  };
}

const POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d) * 4.0;
    if (r > 1.0) discard;
    float a = exp(-r * 3.6) - 0.027;
    gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
  }
`;

/** Glowing grains whose motion is worked out on the graphics card. The vertex code sets p, size, vColor and vAlpha. */
export function grains(
  count: number,
  uniforms: Record<string, THREE.IUniform>,
  head: string,
  body: string,
  seedPos?: (i: number, out: THREE.Vector3) => void
): { points: THREE.Points; uniforms: Record<string, THREE.IUniform> } {
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    if (seedPos) seedPos(i, v);
    pos.set([v.x, v.y, v.z], i * 3);
    for (let k = 0; k < 4; k++) rnd[i * 4 + k] = hash(i * 4.13 + k * 71.7);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);
  const all: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uBreath: { value: 0.5 }, uPulse: { value: 0 }, uGoldAll: { value: 0 }, uGoal: { value: 0 },
    uPx: { value: 1 }, uDim: { value: 1 }, uAges: { value: new Array<number>(BEAT_SLOTS).fill(NO_BEAT) },
    ...uniforms
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: all,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath, uPulse, uGoldAll, uGoal, uPx, uDim;
      uniform float uAges[${BEAT_SLOTS}];
      attribute vec4 aRnd;
      varying vec3 vColor;
      varying float vAlpha;
      const vec3 SAPPHIRE = vec3(0.10, 0.46, 1.10);
      const vec3 ICE = vec3(0.62, 0.86, 1.25);
      const vec3 MOLTEN = vec3(1.30, 0.56, 0.06);
      const vec3 CHAMPAGNE = vec3(1.40, 1.02, 0.46);
      ${head}
      void main() {
        vec3 p = position;
        float size = 1.0;
        vColor = SAPPHIRE;
        vAlpha = 1.0;
        // Each grain turns to gold in its own time, so halfway there is some of each and never a muddy mix
        float uGold = smoothstep(aRnd.z * 0.72, aRnd.z * 0.72 + 0.28, uGoldAll);
        ${body}
        vAlpha *= uDim;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // Never finer than a sliver of the view, so grains glow the same on a phone and a large screen
        gl_PointSize = clamp(max(size / max(0.5, -mv.z), 0.105) * uPx, 1.0, 64.0);
      }
    `,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const points = new THREE.Points(geo, mat);
  points.renderOrder = 4;
  // Grain size follows the drawing buffer, so a sharper screen does not shrink them
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    all.uPx.value = (target ? target.height : renderer.domElement.height) * 0.034;
  };
  return { points, uniforms: all };
}

/** The person's recent heart rate as a strip a shader can read: 0 is oldest, 1 is now, 0.5 is their average. */
export function createWaveStrip() {
  const N = 128;
  const data = new Float32Array(N * 4);
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
  return {
    tex,
    update: (L: Living) => {
      for (let i = 0; i < N; i++) data[i * 4] = L.wave(i / (N - 1));
      tex.needsUpdate = true;
    }
  };
}

/** Reads the strip smoothly in any shader. Returns about -1..1. */
export const WAVE_GLSL = /* glsl */ `
  uniform sampler2D uWave;
  float wave(float u) {
    float x = clamp(u, 0.0, 1.0) * 127.0;
    int i = int(min(x, 126.0));
    float t = fract(x); t = x >= 126.999 ? 1.0 : t * t * (3.0 - 2.0 * t);
    return mix(texelFetch(uWave, ivec2(i, 0), 0).r, texelFetch(uWave, ivec2(i + 1, 0), 0).r, t);
  }
`;

export const NOISE_GLSL = /* glsl */ `
  float h21(vec2 p) { vec3 a = fract(p.xyx * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  float h31(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return noise(p) * 0.52 + noise(p * 2.03 + 3.1) * 0.27 + noise(p * 4.1 + 7.7) * 0.14 + noise(p * 8.3 + 1.3) * 0.07; }
  // From blue to gold by way of candle white, so nothing in between turns to mud
  vec3 kindle(vec3 cool, vec3 warm, float g) {
    vec3 mid = vec3(1.0, 0.86, 0.68) * dot(cool + warm, vec3(0.23, 0.45, 0.17));
    return g < 0.5 ? mix(cool, mid, smoothstep(0.0, 0.5, g)) : mix(mid, warm, smoothstep(0.5, 1.0, g));
  }
  // Stars scattered at random, none of them on a grid
  float stars(vec2 p) {
    float sum = 0.0;
    for (int k = 0; k < 2; k++) {
      vec2 s = p * (24.0 + float(k) * 17.0) + float(k) * 31.7, g = floor(s);
      float d = length(s - g - 0.15 - 0.7 * vec2(h21(g + 3.1), h21(g + 57.7)));
      sum += step(0.90, h21(g + 141.3)) * exp(-d * d * (700.0 - float(k) * 260.0)) * pow(h21(g + 9.4), 2.0) * 1.5;
    }
    return sum;
  }
`;

/** How many times further back the camera stands on a narrow screen, so a sculpture still fits across it. */
export const stepBack = (aspect: number) => (aspect < 1.15 ? 1 / Math.max(0.5, aspect / 1.15) : 1);

/**
 * A picture that fills the whole view, for scenes that are places rather than objects. The shader
 * body sees `q` (0,0 at the centre, 1 at the top edge) and sets `col`.
 */
export function fullView(uniforms: Record<string, THREE.IUniform>, head: string, body: string) {
  const strip = createWaveStrip();
  const all: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uBreath: { value: 0.5 }, uPulse: { value: 0 }, uGold: { value: 0 }, uGoal: { value: 0 }, uArrive: { value: 0 },
    uAspect: { value: 1.78 }, uBack: { value: 1 }, uAges: { value: new Array<number>(BEAT_SLOTS).fill(NO_BEAT) }, uWave: { value: strip.tex },
    ...uniforms
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: all,
      vertexShader: 'varying vec2 vQ; uniform float uAspect, uBack; void main() { vQ = position.xy * vec2(uAspect, 1.0) * uBack; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uT, uBreath, uPulse, uGold, uGoal, uArrive, uAspect, uBack;
        uniform float uAges[${BEAT_SLOTS}];
        varying vec2 vQ;
        ${NOISE_GLSL}
        ${WAVE_GLSL}
        ${head}
        void main() {
          vec2 q = vQ;
          vec3 col = vec3(0.0);
          ${body}
          gl_FragColor = vec4(max(col, 0.0), 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -20;
  return {
    mesh,
    uniforms: all,
    // `ground`: something stands on this picture, so it steps back with the camera and feet stay on the floor
    light: (L: Living, aspect: number, ground = false) => {
      strip.update(L);
      all.uT.value = L.t;
      all.uBreath.value = L.breath;
      all.uPulse.value = L.pulse;
      all.uGold.value = L.gold;
      all.uGoal.value = L.goal;
      all.uArrive.value = L.arrival;
      all.uAspect.value = aspect;
      all.uBack.value = ground ? stepBack(aspect) : 1;
      for (let i = 0; i < BEAT_SLOTS; i++) all.uAges.value[i] = L.beatAges[i];
    }
  };
}

/** The same grains upside down and dimmer, as still water would show them. */
export function reflectGrains(points: THREE.Points, uniforms: Record<string, THREE.IUniform>, dim: number): THREE.Points {
  const twin = new THREE.Points(points.geometry, points.material);
  twin.renderOrder = points.renderOrder;
  const mat = points.material as THREE.ShaderMaterial;
  const before = points.onBeforeRender;
  const as = (value: number): typeof before => (renderer, ...rest) => {
    before.call(points, renderer, ...rest);
    uniforms.uDim.value = value;
    mat.uniformsNeedUpdate = true;
  };
  points.onBeforeRender = as(1);
  twin.onBeforeRender = as(dim);
  return twin;
}

export function lightGrains(u: Record<string, THREE.IUniform>, L: Living, gold = L.gold) {
  u.uT.value = L.t;
  u.uBreath.value = L.breath;
  u.uPulse.value = L.pulse;
  u.uGoldAll.value = gold;
  u.uGoal.value = L.goal;
  for (let i = 0; i < BEAT_SLOTS; i++) u.uAges.value[i] = L.beatAges[i];
}

/**
 * What every scene shares: dust in the air that swells with the breath and is stirred by each beat
 * as it passes, and the arrival, one slow bloom of gold that rolls outward through that same dust.
 */
export function createLivingAir(tex: GlassTextures) {
  const group = new THREE.Group();
  const uniforms: Record<string, THREE.IUniform> = { uArrive: { value: 0 }, uFrom: { value: new THREE.Vector3() }, uDust: { value: 1 } };
  const air = grains(
    2600, uniforms, 'uniform float uArrive, uDust; uniform vec3 uFrom;',
    /* glsl */ `
      float drift = uT * (0.010 + aRnd.x * 0.014);
      p *= 0.94 + uBreath * 0.13;
      p.x += sin(drift * 6.28 + aRnd.y * 6.28) * 0.35;
      p.y += cos(drift * 5.10 + aRnd.z * 6.28) * 0.30;
      vec3 away = p - uFrom;
      float far = length(away);
      float stir = 0.0;
      for (int i = 0; i < 5; i++) { float d = far - uAges[i] * 2.1; stir += exp(-d * d * 3.0) * exp(-uAges[i] * 0.55); }
      float roll = far - uArrive * 10.0;
      float gold = exp(-roll * roll * 0.55) * smoothstep(0.0, 0.08, uArrive) * smoothstep(1.0, 0.75, uArrive);
      p += normalize(away + 1e-3) * (stir * 0.10 + gold * 0.45);
      float quiet = step(aRnd.w, 0.17);
      size = 0.42 + aRnd.w * 0.70 + gold * 0.15;
      vColor = mix(mix(ICE * 0.6, CHAMPAGNE * 0.8, uGold * step(0.35, aRnd.x)), CHAMPAGNE, gold);
      vAlpha = quiet * uDust * (0.10 + 0.20 * aRnd.y + stir * 0.30) + stir * uDust * 0.05 + gold * uDust * quiet * 0.60;
    `,
    (i, out) => {
      const a = hash(i) * TAU;
      const r = 1.2 + Math.sqrt(hash(i + 9000)) * 6.4;
      out.set(Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.72, -4.5 + hash(i + 18000) * 7.5);
    }
  );
  group.add(air.points);
  const glowMat = new THREE.SpriteMaterial({
    map: tex.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
  });
  glowMat.color.copy(GOLD);
  const glow = new THREE.Sprite(glowMat);
  group.add(glow);
  return {
    group,
    update: (L: Living, cx: number, cy: number, dust = 1) => {
      lightGrains(air.uniforms, L);
      uniforms.uArrive.value = L.arrival;
      uniforms.uDust.value = dust;
      uniforms.uFrom.value.set(cx, cy, 0);
      glow.visible = L.arrival > 0.002;
      glow.position.set(cx, cy, -0.6);
      glow.scale.setScalar(5 + L.arrival * 11);
      glowMat.opacity = Math.sin(Math.PI * L.arrival) * 0.42;
    }
  };
}

export function disposeScene(scene: THREE.Object3D) {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      obj.geometry?.dispose();
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (mat instanceof THREE.ShaderMaterial) {
          for (const key in mat.uniforms) {
            const val = mat.uniforms[key]?.value;
            if (val instanceof THREE.DataTexture) val.dispose();
          }
        }
        mat?.dispose();
      }
    } else if (obj instanceof THREE.Sprite) {
      obj.material.dispose();
    }
  });
}
