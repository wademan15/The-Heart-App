/**
 * The heart as Francisco Torrent-Guasp unrolled it: one continuous band of muscle from the root of the
 * pulmonary artery to the root of the aorta, wound into two loops.
 *
 *   1. Right segment: from the pulmonary artery around the free wall of the right ventricle, to the back.
 *   2. Left segment: on around the free wall of the left ventricle, to the front. Together, the basal loop.
 *   3. Central fold: the band turns over by 180 degrees and goes from the outside to the inside.
 *   4. Descending segment: down the inside of the left ventricle as a right-handed helix.
 *   5. The apex: a small spiral, where the band turns from inside to outside.
 *   6. Ascending segment: up the outside as a left-handed helix, crossing the descending one at about a
 *      right angle in the septum, to the aorta.
 *
 * It never changes its direction of turn. Each beat runs along it in that same order.
 * Course, order, fold and crossings: Kocica et al. 2006, Eur J Cardiothorac Surg 29 Suppl 1, S21-40.
 * The exact proportions below are drawn by eye to make a whole heart of it; they are not measurements.
 */

import * as THREE from 'three';
import type { AlienRenderFrame } from './alienTypes.ts';
import { BEAT_SLOTS, NOISE_GLSL, clamp, grains, lightGrains, type Living } from './livingGlassKit.ts';

const RAD = Math.PI / 180;
const LONG = 1.95;
const WIDE = 0.74;

const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Radius of the left ventricle at a height, 0 at the base and -LONG at the apex. */
function chamber(y: number): number {
  const t = clamp(-y / LONG, 0, 1);
  return WIDE * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.3))) * (0.90 + 0.22 * Math.sin(Math.PI * Math.min(1, t * 1.25)));
}

interface Station { u: number; turn: number; y: number; depth: number; half: number; over: number; right: number }

/**
 * Turn is measured around the long axis: 0 the front, 90 the person's right side, 180 the back,
 * 270 their left side. `depth` is 1 on the outside and smaller inside, `half` is half the band's width,
 * `over` how far the band has turned over, `right` how much of the right ventricle's bulge it rides on.
 */
const STATIONS: Station[] = [
  { u: 0.000, turn: -34, y: 0.10, depth: 1.06, half: 0.26, over: 0, right: 0.75 },
  { u: 0.060, turn: -4, y: -0.20, depth: 1.05, half: 0.46, over: 0, right: 0.95 },
  { u: 0.170, turn: 72, y: -0.62, depth: 1.04, half: 0.62, over: 0, right: 1 },
  { u: 0.280, turn: 168, y: -0.62, depth: 1.03, half: 0.60, over: 0, right: 0.35 },
  { u: 0.380, turn: 254, y: -0.56, depth: 1.03, half: 0.56, over: 0, right: 0 },
  { u: 0.470, turn: 336, y: -0.46, depth: 1.00, half: 0.48, over: 0.04, right: 0 },
  { u: 0.530, turn: 384, y: -0.52, depth: 0.86, half: 0.40, over: 0.55, right: 0 },
  { u: 0.590, turn: 424, y: -0.78, depth: 0.74, half: 0.56, over: 1, right: 0 },
  { u: 0.670, turn: 482, y: -1.26, depth: 0.74, half: 0.56, over: 1, right: 0 },
  { u: 0.730, turn: 560, y: -1.62, depth: 0.82, half: 0.40, over: 1, right: 0 },
  { u: 0.775, turn: 672, y: -1.80, depth: 0.93, half: 0.19, over: 1, right: 0 },
  { u: 0.820, turn: 742, y: -1.58, depth: 0.99, half: 0.46, over: 1, right: 0 },
  { u: 0.900, turn: 790, y: -1.00, depth: 0.99, half: 0.62, over: 1, right: 0 },
  { u: 0.970, turn: 822, y: -0.40, depth: 0.92, half: 0.44, over: 1, right: 0 },
  { u: 1.000, turn: 838, y: 0.00, depth: 0.70, half: 0.24, over: 1, right: 0 }
];

const spline = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

function station(u: number): Station {
  let i = 0;
  while (i < STATIONS.length - 2 && STATIONS[i + 1].u < u) i++;
  const s = (k: number) => STATIONS[clamp(k, 0, STATIONS.length - 1)];
  const a = s(i - 1), b = s(i), c = s(i + 1), d = s(i + 2);
  const t = clamp((u - b.u) / (c.u - b.u), 0, 1);
  const at = (key: keyof Station) => spline(a[key], b[key], c[key], d[key], t);
  return { u, turn: at('turn'), y: at('y'), depth: at('depth'), half: at('half'), over: clamp(at('over'), 0, 1), right: clamp(at('right'), 0, 1) };
}

/** A place on the wall: an angle, a height and a depth, with the right ventricle's bulge if it is there. */
function wall(turnDeg: number, y: number, depth: number, right: number, out: THREE.Vector3): THREE.Vector3 {
  const a = turnDeg * RAD;
  const r = Math.max(0.05, chamber(y)) * depth;
  // The right ventricle: a pouch on the front and right side, narrower toward the apex
  let off = ((turnDeg - 62) % 360 + 540) % 360 - 180;
  off = Math.abs(off) / 112;
  const pouch = right * 0.50 * Math.pow(Math.max(0, 1 - off * off), 0.8) * ease(-1.75, -0.65, y) * (1 - 0.35 * ease(-0.35, 0.2, y));
  return out.set(-Math.sin(a) * (r + pouch), y, Math.cos(a) * (r + pouch));
}

const centre = (u: number, out: THREE.Vector3) => { const s = station(u); return wall(s.turn, s.y, s.depth, s.right, out); };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3();

/** One point of the band: u along it from pulmonary artery to aorta, v across it from -1 to 1. */
export function sampleBand(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  const s = station(u);
  wall(s.turn, s.y, s.depth, s.right, _c);
  centre(Math.max(0, u - 0.004), _a);
  centre(Math.min(1, u + 0.004), _b);
  _t.subVectors(_b, _a).normalize();
  _n.set(_c.x, _c.y * 0.12 + 0.10, _c.z).normalize();
  _w.crossVectors(_n, _t).normalize();
  _w.applyAxisAngle(_t, s.over * Math.PI);
  const across = v * s.half;
  // Follow the curve of the wall instead of standing off it as a flat strip
  _a.copy(_c).addScaledVector(_w, across);
  const folding = Math.sin(Math.PI * s.over);
  const r = Math.hypot(_a.x, _a.z);
  const y = clamp(_a.y, -LONG * 1.02, 0.35);
  const turn = Math.atan2(-_a.x, _a.z) / RAD;
  wall(turn, Math.min(y, 0), s.depth, s.right, _b);
  const want = Math.hypot(_b.x, _b.z);
  const k = r > 1e-3 ? THREE.MathUtils.lerp(want / r, 1, clamp(folding * 1.2, 0, 1)) : 1;
  return out.set(_a.x * k, _a.y, _a.z * k);
}

/** The heart sits in the chest with its apex to the person's left, forward and down. */
const LEAN = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.30, -0.18, 0.52, 'ZYX')).setPosition(-0.42, 0.72, -0.12);

function ribbon(U: number, V: number) {
  const n = (U + 1) * (V + 1);
  const pos = new Float32Array(n * 3), flat = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const p = new THREE.Vector3();
  const idx: number[] = [];
  for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
    const k = i * (V + 1) + j, u = i / U, v = (j / V) * 2 - 1;
    sampleBand(u, v, p).applyMatrix4(LEAN);
    pos.set([p.x, p.y, p.z], k * 3);
    flat.set([(u - 0.5) * 6.4, v * station(u).half * 0.9, 0.12 * Math.sin(u * 9)], k * 3);
    uv.set([u, v], k * 2);
    if (i < U && j < V) idx.push(k, k + V + 1, k + 1, k + 1, k + V + 1, k + V + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aFlat', new THREE.BufferAttribute(flat, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The two great arteries, growing out of the two ends of the band and dissolving as they leave. */
function vessels(): THREE.BufferGeometry {
  const root = sampleBand(1, 0, new THREE.Vector3()).applyMatrix4(LEAN);
  const pulm = sampleBand(0, 0, new THREE.Vector3()).applyMatrix4(LEAN);
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const at = (o: THREE.Vector3, x: number, y: number, z: number) => o.clone().add(V3(x, y, z));
  const lines: { pts: THREE.Vector3[]; r: [number, number]; u: [number, number] }[] = [
    { pts: [at(root, 0.06, -0.10, -0.02), at(root, -0.06, 0.24, 0.02), at(root, -0.06, 0.62, 0), at(root, 0.16, 0.94, -0.12), at(root, 0.52, 0.92, -0.36), at(root, 0.70, 0.52, -0.54), at(root, 0.72, -0.05, -0.62)], r: [0.215, 0.165], u: [1, 1.42] },
    { pts: [at(pulm, 0.02, -0.12, -0.02), at(pulm, 0.02, 0.18, -0.06), at(pulm, 0.10, 0.46, -0.26), at(pulm, 0.30, 0.60, -0.56), at(pulm, 0.62, 0.62, -0.82)], r: [0.200, 0.135], u: [0, -0.30] }
  ];
  const S = 70, Q = 36;
  const pos: number[] = [], uv: number[] = [], flat: number[] = [], idx: number[] = [];
  for (const l of lines) {
    const c = new THREE.CatmullRomCurve3(l.pts);
    const f = c.computeFrenetFrames(S, false);
    const base = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      const u = i / S, o = c.getPointAt(u), r = THREE.MathUtils.lerp(l.r[0], l.r[1], u);
      for (let j = 0; j <= Q; j++) {
        const a = (j / Q) * Math.PI * 2;
        o.toArray(_v3);
        for (let k = 0; k < 3; k++) _v3[k] += (f.normals[i].getComponent(k) * Math.cos(a) + f.binormals[i].getComponent(k) * Math.sin(a)) * r;
        pos.push(..._v3);
        flat.push(0, 0, 0);
        uv.push(THREE.MathUtils.lerp(l.u[0], l.u[1], u), (j / Q) * 2 - 1);
        if (i < S && j < Q) { const k = base + i * (Q + 1) + j; idx.push(k, k + Q + 1, k + 1, k + 1, k + Q + 1, k + Q + 2); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlat', new THREE.Float32BufferAttribute(flat, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const _v3: number[] = [0, 0, 0];

/** How a beat moves the wall: it narrows, shortens, and wrings, base one way and apex the other. */
const BEAT = /* glsl */ `
  uniform float uEnv, uTwist, uUnroll;
  vec3 beat(vec3 q) {
    vec3 axis = normalize(vec3(0.44, -0.83, 0.30));
    vec3 o = vec3(-0.36, 0.66, -0.10);
    vec3 d = q - o;
    float along = dot(d, axis);
    vec3 out_ = d - axis * along;
    float a = uTwist * (clamp(along / 1.9, -0.2, 1.1) - 0.35);
    out_ = out_ * cos(a) + cross(axis, out_) * sin(a);
    float in_ = smoothstep(-0.25, 0.35, along);
    return o + axis * (along - in_ * uEnv * 0.07 * (1.9 - along) * 0.5) + out_ * (1.0 - uEnv * 0.085 * in_);
  }
`;

const FIBRE_GLSL = /* glsl */ `
  float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  // Long strands laid side by side, each with its own brightness, drifting slightly across the band
  float strands(float v, float u, float n) {
    float x = (v + 0.035 * sin(u * 23.0 + v * 4.0) + 0.02 * sin(u * 61.0)) * n;
    float i = floor(x), f = fract(x) - 0.5;
    float lit = 0.30 + 0.70 * h11(i + n) * (0.65 + 0.35 * sin(u * 40.0 * (0.6 + h11(i + 3.0)) + i));
    return exp(-f * f * 11.0) * lit;
  }
`;

const SLICES = 420;
const ACROSS = 26;
let bandGeo: THREE.BufferGeometry | null = null;
let vesselGeo: THREE.BufferGeometry | null = null;

/**
 * The blood inside: in at the back of each ventricle, down, around the tip in a vortex, and out by its
 * artery. The right side runs to the pulmonary artery, the left side to the aorta.
 */
function bloodstream(shared: Record<string, THREE.IUniform>, count: number) {
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const inside = (pts: THREE.Vector3[]) => pts.map((p) => p.applyMatrix4(LEAN));
  const root = sampleBand(1, 0, V3(0, 0, 0)).applyMatrix4(LEAN), pulm = sampleBand(0, 0, V3(0, 0, 0)).applyMatrix4(LEAN);
  const from = (o: THREE.Vector3, x: number, y: number, z: number) => o.clone().add(V3(x, y, z));
  const left = [
    ...inside([V3(0.26, 0.30, -0.34), V3(0.32, -0.25, -0.24), V3(0.26, -0.95, -0.08), V3(0.04, -1.56, 0.04), V3(-0.20, -1.10, 0.06), V3(-0.14, -0.50, 0.04)]),
    from(root, 0, 0, 0), from(root, -0.06, 0.40, 0.01), from(root, 0.06, 0.84, -0.06), from(root, 0.44, 0.95, -0.30)
  ];
  const right = [
    ...inside([V3(-0.62, 0.22, -0.34), V3(-0.86, -0.30, -0.02), V3(-0.82, -0.80, 0.28), V3(-0.52, -1.02, 0.58), V3(-0.40, -0.66, 0.80), V3(-0.12, -0.26, 0.86)]),
    from(pulm, 0, 0, 0), from(pulm, 0.02, 0.20, -0.07), from(pulm, 0.10, 0.44, -0.24), from(pulm, 0.34, 0.61, -0.58)
  ];
  const g = grains(
      count, { ...shared, uFlow: { value: 0 }, uLeft: { value: left }, uRight: { value: right } },
      `${BEAT} uniform float uFlow, uPresence; uniform vec3 uLeft[10], uRight[10];
      vec3 knot(int i, float side) { i = clamp(i, 0, 9); return side < 0.5 ? uLeft[i] : uRight[i]; }
      vec3 stream(float s, float side) {
        float x = clamp(s, 0.0, 0.9999) * 9.0; int i = int(floor(x)); float t = x - float(i);
        vec3 a = knot(i - 1, side), b = knot(i, side), c = knot(i + 1, side), d = knot(i + 2, side);
        return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
      }`,
      /* glsl */ `
        float side = step(0.58, aRnd.z);
        float s = fract(aRnd.x + uFlow);
        vec3 at = stream(s, side), ahead = stream(min(s + 0.02, 1.0), side);
        vec3 dir = normalize(ahead - at + 1e-4);
        vec3 n = normalize(cross(dir, vec3(0.31, 0.22, 0.92))), b = cross(dir, n);
        // Wide where the chamber is wide, gathered where it leaves; threads of it wind around each other
        float chamberish = smoothstep(0.0, 0.14, s) * (1.0 - smoothstep(0.50, 0.66, s));
        float thread = floor(aRnd.y * 9.0) / 9.0;
        float r = mix(0.125, mix(0.27, 0.21, side), chamberish) * (0.25 + 0.75 * sqrt(fract(aRnd.y * 9.0) * 0.45 + thread * 0.55));
        float a = thread * 6.28318 * 4.0 + s * 9.0 + (aRnd.w - 0.5) * 0.9 + uT * 0.15;
        p = beat(at + (n * cos(a) + b * sin(a)) * r);
        float squeeze_ = smoothstep(0.42, 0.95, s) * uEnv;
        float haze = step(0.97, aRnd.w);
        size = mix(0.13 + fract(aRnd.w * 13.0) * 0.17 + squeeze_ * 0.10, 1.5, haze);
        vec3 cool = mix(mix(ICE, SAPPHIRE, 0.25 + aRnd.w * 0.3), SAPPHIRE, side * 0.8), warm = mix(mix(CHAMPAGNE, MOLTEN, 0.2 + aRnd.w * 0.3), MOLTEN, side * 0.8);
        vColor = mix(cool, warm, smoothstep(0.0, 0.25, uGoldAll * 1.3 - s));
        vAlpha = uPresence * mix(0.30 + squeeze_ * 0.30 - 0.16 * smoothstep(0.5, 0.7, s), 0.030, haze) * smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.86, s);
      `,
      (_i, out) => out.set(0, 0, 0)
    );
  g.points.renderOrder = 7;
  return g;
}

export interface BandHeart {
  group: THREE.Group;
  update: (f: AlienRenderFrame, L: Living, presence?: number, unroll?: number) => void;
}

/** How hard the heart is squeezing at this point of the beat, 0..1. */
function squeeze(phase: number): number {
  if (phase < 0.16) return 0.25 * (phase / 0.16);
  if (phase < 0.44) return 0.25 + 0.75 * Math.sin(((phase - 0.16) / 0.28) * Math.PI * 0.68);
  if (phase < 0.56) return (1 - (phase - 0.44) / 0.12) * 0.84;
  return 0;
}

/** `scale` is the size it is shown at; small hearts get fewer and bolder strands so they still read. */
export function createBandHeart(scale = 1, count = 9000): BandHeart {
  bandGeo ??= ribbon(SLICES, ACROSS);
  vesselGeo ??= vessels();
  const fine = clamp(scale, 0.12, 1.2);
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uEnv: { value: 0 }, uTwist: { value: 0 }, uUnroll: { value: 0 },
    uPresence: { value: 1 }, uAges: { value: new Array<number>(BEAT_SLOTS).fill(99) }, uFine: { value: fine }
  };
  const material = () => new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aFlat; varying vec3 vN, vV; varying vec2 vB; varying float vNear;
      ${BEAT}
      void main() {
        vB = uv;
        vec3 q = mix(beat(position), aFlat, uUnroll);
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        vNear = mv.z - modelViewMatrix[3].z; vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uT, uGold, uPulse, uPresence, uFine; uniform float uAges[${BEAT_SLOTS}];
      varying vec3 vN, vV; varying vec2 vB; varying float vNear;
      ${NOISE_GLSL} ${FIBRE_GLSL}
      void main() {
        float u = vB.x, v = vB.y;
        float vessel = step(1.0001, u) + step(u, -0.0001);
        vec3 N = normalize(vN), V = normalize(vV);
        if (dot(N, V) < 0.0) N = -N;
        float nv = clamp(dot(N, V), 0.0, 1.0);
        float rim = pow(1.0 - nv, 2.2);
        float n = mix(7.0, 19.0, smoothstep(0.15, 0.9, uFine));
        float fibre = strands(v, u, n) + 0.55 * strands(v + 0.013, u * 1.3 + 2.0, n * 2.7) * smoothstep(0.3, 0.8, uFine);
        // The beat runs the length of the band in order, and gold follows the same road
        float surge = 0.0;
        for (int i = 0; i < ${BEAT_SLOTS}; i++) { float d = u - uAges[i] * 1.30 + 0.06; surge += exp(-d * d * (d > 0.0 ? 520.0 : 34.0)) * exp(-uAges[i] * 0.5); }
        float g = smoothstep(0.0, 0.16, uGold * 1.30 - clamp(u, 0.0, 1.0) * 1.05 + (h11(floor(v * n) + 7.0) - 0.5) * 0.10);
        vec3 deep = kindle(vec3(0.006, 0.070, 0.260), vec3(0.260, 0.060, 0.004), g);
        vec3 body = kindle(vec3(0.045, 0.330, 0.960), vec3(1.080, 0.370, 0.022), g);
        vec3 hot = kindle(vec3(0.600, 0.930, 1.450), vec3(1.750, 1.130, 0.400), g);
        // Light catching a bundle of glass fibres: brightest across them, sliding as the heart turns
        vec3 H = normalize(V + normalize(vec3(-0.45, 0.70, 0.55)));
        float gloss = pow(clamp(dot(N, H), 0.0, 1.0), 26.0);
        vec3 H2 = normalize(V + normalize(vec3(0.75, 0.10, 0.35)));
        float gloss2 = pow(clamp(dot(N, H2), 0.0, 1.0), 14.0);
        float edge = smoothstep(1.0, 0.965, abs(v)) * (1.0 - vessel) + vessel;
        float lip = exp(-pow((abs(v) - 0.955) / 0.022, 2.0)) * (1.0 - vessel);
        vec3 col = deep * (0.14 + 0.36 * rim) + body * fibre * (0.20 + 0.45 * rim) + body * lip * 0.42;
        col += (vec3(0.75, 0.88, 1.10) * 0.55 + hot * 0.45) * (gloss * 0.60 + gloss2 * 0.20) * (0.28 + fibre * 0.9);
        col += hot * surge * (0.06 + fibre * 0.62);
        float ends = smoothstep(1.40, 1.12, u) * smoothstep(-0.29, -0.10, u);
        float a = (0.66 + 0.24 * fibre + 0.20 * rim) * edge * ends;
        col *= mix(0.42, 1.12, smoothstep(-1.0, 0.9, vNear / max(uFine, 0.2)));
        col *= edge * ends * mix(0.10, 1.0, uPresence) * mix(1.0, 0.62, vessel);
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95) * mix(0.35, 1.0, uPresence));
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  });
  const group = new THREE.Group();
  const band = new THREE.Mesh(bandGeo.clone(), material());
  // Glass over glass has to be drawn from the far side to the near one, so its slices are put in that order
  const index = band.geometry.index!;
  index.setUsage(THREE.DynamicDrawUsage);
  const perSlice = ACROSS * 6;
  const natural = (index.array as Uint16Array | Uint32Array).slice();
  const middle = new Float32Array(SLICES * 3);
  const bandPos = band.geometry.getAttribute('position');
  for (let i = 0; i < SLICES; i++) for (let k = 0; k < 3; k++) middle[i * 3 + k] = bandPos.array[(i * (ACROSS + 1) + ACROSS / 2) * 3 + k];
  const order = Array.from({ length: SLICES }, (_, i) => i);
  const depth = new Float32Array(SLICES);
  const nearer = (a: number, b: number) => depth[a] - depth[b];
  const sortSlices = () => {
    const e = group.matrixWorld.elements;
    for (let i = 0; i < SLICES; i++) depth[i] = e[2] * middle[i * 3] + e[6] * middle[i * 3 + 1] + e[10] * middle[i * 3 + 2];
    order.sort(nearer);
    for (let i = 0; i < SLICES; i++) {
      const from = order[i] * perSlice;
      for (let k = 0; k < perSlice; k++) index.array[i * perSlice + k] = natural[from + k];
    }
    index.needsUpdate = true;
  };
  band.renderOrder = 5;
  const pipes = new THREE.Mesh(vesselGeo.clone(), material());
  pipes.renderOrder = 4;
  for (const m of [band, pipes]) m.frustumCulled = false;

  // Sparks riding on the muscle itself
  const p = new THREE.Vector3();
  const blood = grains(
    count, uniforms, `${BEAT} uniform float uPresence; attribute float aU;`,
    /* glsl */ `
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = aU - uAges[i] * 1.30 + 0.06; surge += exp(-d * d * 60.0) * exp(-uAges[i] * 0.5); }
      p = beat(p);
      p += 0.018 * vec3(sin(uT * 0.7 + aRnd.x * 40.0), cos(uT * 0.6 + aRnd.y * 40.0), sin(uT * 0.8 + aRnd.w * 40.0));
      size = (0.14 + aRnd.w * aRnd.w * 0.28 + surge * 0.12) * ${(0.4 + fine * 0.6).toFixed(3)};
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.y * 0.6 + surge * 0.4), mix(MOLTEN, CHAMPAGNE, aRnd.y * 0.5 + surge * 0.5), uGold);
      vAlpha = uPresence * (0.10 + surge * 0.85);
    `,
    (i, out) => {
      const u = (i * 0.61803398875) % 1;
      sampleBand(u, ((i * 0.7548776662) % 1) * 2 - 1, p).applyMatrix4(LEAN);
      out.copy(p);
    }
  );
  const along = new Float32Array(count);
  for (let i = 0; i < count; i++) along[i] = (i * 0.61803398875) % 1;
  blood.points.geometry.setAttribute('aU', new THREE.BufferAttribute(along, 1));
  blood.points.renderOrder = 6;
  const flow = bloodstream(uniforms, Math.round(count * 2.2));
  group.add(pipes, band, blood.points, flow.points);
  let pumped = 0;
  group.scale.setScalar(scale);
  return {
    group,
    update: (f, L, presence = 1, unroll = 0) => {
      const env = squeeze(f.beatPhase);
      group.updateMatrixWorld();
      sortSlices();
      uniforms.uT.value = L.t;
      uniforms.uGold.value = L.gold;
      uniforms.uPulse.value = L.pulse * presence;
      uniforms.uEnv.value = env * presence;
      uniforms.uTwist.value = ((clamp(f.hvmbTwistDeg || 15, 6, 26) * Math.PI) / 180) * env * presence;
      uniforms.uPresence.value = presence;
      uniforms.uUnroll.value = unroll;
      for (let i = 0; i < BEAT_SLOTS; i++) uniforms.uAges.value[i] = presence > 0.05 ? L.beatAges[i] : 99;
      // Blood drifts in while the heart rests and is thrown out while it squeezes
      pumped += L.dt * (0.05 + env * 0.42);
      lightGrains(flow.uniforms, L);
      flow.uniforms.uFlow.value = pumped;
      flow.points.visible = unroll < 0.02 && presence > 0.05;
      lightGrains(blood.uniforms, L);
      blood.uniforms.uPresence.value = presence;
      pipes.visible = unroll < 0.02;
      blood.points.visible = unroll < 0.02 && presence > 0.05;
    }
  };
}
