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
  gold: THREE.Texture;
  cyan: THREE.Texture;
}

export function createGlassTextures(): GlassTextures {
  return {
    star: createStarLensTexture('#fffef6', '#f59e0b', 512, 1.0),
    gold: createSoftGlowTexture('rgba(255, 245, 210, 0.85)', 'rgba(245, 158, 11, 0.28)', 256),
    cyan: createSoftGlowTexture('rgba(215, 242, 255, 0.82)', 'rgba(37, 150, 230, 0.24)', 256)
  };
}

const COOL = new THREE.Color(0x38bdf8);
const GOLD = new THREE.Color(0xf5b942);

export const goldTint = (out: THREE.Color, gold: number) => out.copy(COOL).lerp(GOLD, clamp(gold, 0, 1));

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

/** A rigid ring of blown glass with liquid light inside. */
export function glassRing(
  radius: number,
  tube: number,
  opts: { comet?: boolean; coreRatio?: number; floor?: number; sharpness?: number; bands?: boolean } = {}
): GlassPiece {
  const { back, front } = shellMaterials(1);
  const core = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: 1.25,
    cometMode: opts.comet ?? true,
    cometSharpness: opts.sharpness ?? 2.4,
    cometBaseFloor: opts.floor ?? 0.1,
    ringBands: opts.bands ?? false
  });
  const shellGeo = new THREE.TorusGeometry(radius, tube, 32, 150);
  const coreGeo = new THREE.TorusGeometry(radius, tube * (opts.coreRatio ?? 0.44), 18, 150);
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    group.add(m);
  };
  add(shellGeo, back, 1);
  add(coreGeo, core, 3);
  add(shellGeo, front, 6);
  return { group, core, front, light: lightPiece(core, front) };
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
    map: tex.gold, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false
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
    uT: { value: 0 }, uBreath: { value: 0.5 }, uPulse: { value: 0 }, uGold: { value: 0 }, uGoal: { value: 0 },
    uPx: { value: 1 }, uAges: { value: new Array<number>(BEAT_SLOTS).fill(NO_BEAT) },
    ...uniforms
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: all,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath, uPulse, uGold, uGoal, uPx;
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
        ${body}
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(size * uPx / max(0.5, -mv.z), 1.0, 64.0);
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

export function lightGrains(u: Record<string, THREE.IUniform>, L: Living, gold = L.gold) {
  u.uT.value = L.t;
  u.uBreath.value = L.breath;
  u.uPulse.value = L.pulse;
  u.uGold.value = gold;
  u.uGoal.value = L.goal;
  for (let i = 0; i < BEAT_SLOTS; i++) u.uAges.value[i] = L.beatAges[i];
}

/** A hairline circle, drawn in its own plane. */
export function hairline(radius: number, opacity: number, segs = 160): THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial> {
  const pts = new Float32Array(segs * 3);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TAU;
    pts[i * 3] = Math.cos(a) * radius;
    pts[i * 3 + 1] = Math.sin(a) * radius;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false
  });
  return new THREE.LineLoop(geo, mat);
}

/**
 * What every scene shares: the air that swells with the breath, a ring of light that leaves the heart
 * on each beat, and the arrival, one slow wave of gold when the chamber's goal is reached.
 */
export function createLivingAir(tex: GlassTextures) {
  const group = new THREE.Group();
  const air = grains(
    420, {}, '',
    /* glsl */ `
      float drift = uT * (0.010 + aRnd.x * 0.014);
      p *= 0.94 + uBreath * 0.13;
      p.x += sin(drift * 6.28 + aRnd.y * 6.28) * 0.35;
      p.y += cos(drift * 5.10 + aRnd.z * 6.28) * 0.30;
      size = 0.55 + aRnd.w * 1.15;
      vColor = mix(ICE * 0.6, CHAMPAGNE * 0.8, uGold * step(0.35, aRnd.x));
      vAlpha = 0.10 + 0.20 * aRnd.y + uBreath * 0.08;
    `,
    (i, out) => {
      const a = hash(i) * TAU;
      const r = 1.2 + Math.sqrt(hash(i + 900)) * 6.4;
      out.set(Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.72, -4.5 + hash(i + 1800) * 6);
    }
  );
  group.add(air.points);

  const beatRings = Array.from({ length: 3 }, () => hairline(1, 0, 128));
  beatRings.forEach((r) => group.add(r));

  const wave = Array.from({ length: 4 }, () => hairline(1, 0, 160));
  wave.forEach((r) => group.add(r));
  const glowMat = new THREE.SpriteMaterial({
    map: tex.gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const glow = new THREE.Sprite(glowMat);
  group.add(glow);

  return {
    group,
    update: (L: Living, cx: number, cy: number, beatReach: number) => {
      lightGrains(air.uniforms, L);
      for (let i = 0; i < beatRings.length; i++) {
        const age = L.beatAges[i] / 2.6;
        const on = age < 1 && beatReach > 0;
        beatRings[i].visible = on;
        if (!on) continue;
        beatRings[i].position.set(cx, cy, -0.3);
        beatRings[i].scale.setScalar(0.25 + (1 - (1 - age) * (1 - age)) * beatReach);
        beatRings[i].material.opacity = Math.sin(Math.PI * Math.min(1, age + 0.12)) * (1 - age) * (0.12 + L.gold * 0.14);
        goldTint(beatRings[i].material.color, L.gold);
      }
      const a = L.arrival;
      glow.visible = a > 0.002;
      glow.position.set(cx, cy, -0.6);
      glow.scale.setScalar(5 + a * 11);
      glowMat.opacity = Math.sin(Math.PI * a) * 0.3;
      for (let i = 0; i < wave.length; i++) {
        const t = clamp(a * 1.45 - i * 0.13, 0, 1);
        wave[i].visible = t > 0.001 && t < 0.999;
        wave[i].position.set(cx, cy, -0.2);
        wave[i].scale.setScalar(0.4 + t * 7);
        wave[i].material.color.copy(GOLD);
        wave[i].material.opacity = Math.sin(Math.PI * t) * (0.62 - i * 0.1);
      }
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
