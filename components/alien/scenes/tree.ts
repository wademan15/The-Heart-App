/**
 * II-B: an old tree standing in open country at night. It is grown the way a real one grows, each twig
 * reaching for its own patch of light, with bark, roots and leaves. What is not ordinary is what lives in it:
 * every beat starts in the hollow of the trunk, climbs under the bark and runs out through the roots.
 * The crown is the person's coherence. Lose it and the leaves let go, one after another, and lie in the grass;
 * find it and they grow back, blossoms open among them, and fruit swells for as long as it is held.
 */

import * as THREE from 'three';
import { NOISE_GLSL, TAU, grains, hash, lightGrains, mix, smoothstep, type GlassTextures } from '../livingGlassKit.ts';
import { createLandscape, horizonOf, viewY } from './landscape.ts';
import { SHED_GLSL, TURNS, createShedding } from './shedding.ts';
import type { GlassScene } from './sceneTypes.ts';

/** Where the soil is, in the tree's own space. */
const SOIL = -2.30;
const LIFT = 0.25;
const TRUNK_TOP = -0.50;

/** The masses of the crown: where, and how far across and high. */
const CROWN: [number, number, number, number, number][] = [
  [0.05, 1.75, 0.0, 1.25, 0.80], [-1.15, 1.35, 0.25, 1.05, 0.68], [1.25, 1.42, -0.15, 1.05, 0.66],
  [-2.05, 0.62, 0.0, 0.80, 0.50], [2.10, 0.70, 0.20, 0.82, 0.50], [0.35, 1.05, 0.95, 1.00, 0.60],
  [-0.40, 1.00, -0.95, 1.05, 0.62], [0.95, 0.42, -0.70, 0.75, 0.42], [-1.05, 0.38, 0.75, 0.72, 0.40]
];

interface Node { p: THREE.Vector3; up: number; kids: number[]; tips: number; path: number }
interface Chain { at: THREE.Vector3[]; r: number[]; path: number[]; root: boolean }

/** The line of the trunk: it leans and corrects itself, as a tree that has stood in wind for centuries does. */
const trunkAt = (s: number) => new THREE.Vector3(0.20 * Math.sin(s * 3.6 - 0.3) - 0.10 * s + 0.06, SOIL + s * (TRUNK_TOP - SOIL), 0.08 * Math.sin(s * 4.0));

/** Twigs reach for free patches of light until every patch is taken; the wood thickens below them. */
function growTree() {
  let seed = 11;
  const next = () => hash(seed++);
  const light: THREE.Vector3[] = [];
  while (light.length < 1500) {
    const [x, y, z, w, h] = CROWN[light.length % CROWN.length];
    const v = new THREE.Vector3(next() * 2 - 1, next() * 2 - 1, next() * 2 - 1);
    // More light at the skin of each mass than inside it
    if (v.lengthSq() > 1 || v.lengthSq() < next() * 0.55) continue;
    light.push(v.set(x + v.x * w, y + v.y * h, z + v.z * w));
  }
  const STEP = 0.085, KILL = 0.17, SEE = 1.7;
  const nodes: Node[] = [];
  const add = (p: THREE.Vector3, up: number) => {
    nodes.push({ p, up, kids: [], tips: 0, path: up < 0 ? 0 : nodes[up].path + p.distanceTo(nodes[up].p) });
    if (up >= 0) nodes[up].kids.push(nodes.length - 1);
    return nodes.length - 1;
  };
  let last = -1;
  for (let y = SOIL - 0.10; y < TRUNK_TOP; y += STEP) {
    const s = (y - SOIL) / (TRUNK_TOP - SOIL);
    last = add(trunkAt(s), last);
  }
  const near = new Int32Array(light.length).fill(-1), far = new Float32Array(light.length).fill(1e9), taken = new Uint8Array(light.length);
  const see = (from: number) => {
    for (let k = from; k < nodes.length; k++) for (let i = 0; i < light.length; i++) {
      if (taken[i]) continue;
      const d = light[i].distanceTo(nodes[k].p);
      if (d < far[i]) { far[i] = d; near[i] = k; }
      if (d < KILL) taken[i] = 1;
    }
  };
  // Five great limbs leave the trunk at different heights, each bound for its own part of the crown
  const LIMBS: [number, number, number, number, number][] = [
    [0, -1.75, 0.35, 0.05, 0.42], [5, 1.70, 0.42, 0.25, 0.40], [2, -0.75, 1.05, 0.62, 0.20], [1, 0.95, 1.15, -0.45, 0.22], [0, 0.15, 1.45, 0.02, 0.05]
  ];
  const first = last + 1;
  for (const [below, x, y, z, sag] of LIMBS) {
    let k = last - below;
    const a = nodes[k].p, count = Math.ceil(Math.hypot(x - a.x, y - a.y, z - a.z) * 0.92 / STEP), o = a.clone(), w = next() * 9;
    for (let i = 1; i <= count; i++) {
      const s = i / count;
      const p = new THREE.Vector3(mix(o.x, x, s), mix(o.y, y, s) - sag * Math.sin(s * 3.1) * 0.45 * (1 - s) + 0.05 * Math.sin(s * 7 + w), mix(o.z, z, s) + 0.07 * Math.sin(s * 6 + w));
      p.x += 0.05 * Math.sin(s * 8 + w * 2);
      k = add(p, k);
    }
  }
  // Finer wood starts only where the limbs have cleared the trunk
  for (let k = first; k < nodes.length; k++) if (nodes[k].p.distanceTo(nodes[last].p) > 0.55) for (let i = 0; i < light.length; i++) {
    const d = light[i].distanceTo(nodes[k].p);
    if (d < far[i]) { far[i] = d; near[i] = k; }
  }
  const pull = new Map<number, THREE.Vector3>(), v = new THREE.Vector3();
  for (let round = 0; round < 90; round++) {
    pull.clear();
    for (let i = 0; i < light.length; i++) {
      if (taken[i] || (far[i] > SEE && round > 18)) continue;
      const g = pull.get(near[i]) ?? new THREE.Vector3();
      pull.set(near[i], g.add(v.subVectors(light[i], nodes[near[i]].p).normalize()));
    }
    const from = nodes.length;
    for (const [k, g] of pull) {
      const old = nodes[k].up >= 0 ? v.subVectors(nodes[k].p, nodes[nodes[k].up].p).normalize() : v.set(0, 1, 0);
      const d = g.normalize().addScaledVector(old, 0.55);
      d.x += (next() - 0.5) * 0.55; d.y += (next() - 0.5) * 0.45; d.z += (next() - 0.5) * 0.55;
      const p = nodes[k].p.clone().addScaledVector(d.normalize(), STEP);
      if (nodes[k].kids.length < 4 && !nodes[k].kids.some((c) => nodes[c].p.distanceTo(p) < STEP * 0.35)) add(p, k);
    }
    if (nodes.length === from) break;
    see(from);
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (!nodes[i].kids.length) nodes[i].tips = 1;
    if (nodes[i].up >= 0) nodes[nodes[i].up].tips += nodes[i].tips;
  }
  const TWIG = 0.0085, power = Math.log(0.235 / TWIG) / Math.log(nodes[0].tips);
  const thick = (n: Node) => {
    const base = TWIG * Math.pow(n.tips, power), s = (n.p.y - SOIL) / (TRUNK_TOP - SOIL);
    return s < 1 && n.tips > nodes[0].tips * 0.45 ? 0.235 * (1.12 - 0.22 * s + 0.80 * Math.exp(-Math.max(0, s) * 6.5)) : base;
  };
  let longest = 0;
  for (const n of nodes) longest = Math.max(longest, n.path);
  // Follow the thickest child from every fork, so wood runs in long unbroken limbs
  const chains: Chain[] = [], starts: [number, number][] = [[-1, 0]];
  while (starts.length) {
    const [from, first] = starts.pop()!;
    const c: Chain = { at: [], r: [], path: [], root: false };
    if (from >= 0) { c.at.push(nodes[from].p); c.r.push(thick(nodes[first]) * 1.12); c.path.push(nodes[from].path / longest); }
    for (let k = first; ;) {
      const n = nodes[k];
      c.at.push(n.p); c.r.push(thick(n)); c.path.push(n.path / longest);
      if (!n.kids.length) break;
      const main = n.kids.reduce((a, b) => (nodes[b].tips > nodes[a].tips ? b : a));
      for (const o of n.kids) if (o !== main) starts.push([k, o]);
      k = main;
    }
    for (let pass = 0; pass < 2; pass++) {
      const was = c.at.map((p) => p.clone());
      for (let i = 1; i < was.length - 1; i++) c.at[i] = was[i].clone().multiplyScalar(0.5).addScaledVector(was[i - 1], 0.25).addScaledVector(was[i + 1], 0.25);
    }
    // Wood swells where a limb leaves its parent, and never changes thickness suddenly
    if (from >= 0) for (let i = 0; i < Math.min(9, c.r.length); i++) c.r[i] *= 1 + 0.55 * Math.exp(-i * 0.55);
    for (let pass = 0; pass < 14; pass++) {
      const was = c.r.slice();
      for (let i = 1; i < was.length - 1; i++) c.r[i] = was[i] * 0.5 + (was[i - 1] + was[i + 1]) * 0.25;
    }
    if (c.at.length > 1) chains.push(c);
  }
  // Roots: they leave the trunk as ridges, reach the soil, and wander off just under and over it
  for (let k = 0; k < 11; k++) {
    const c: Chain = { at: [], r: [], path: [], root: true };
    let a = (k / 11) * TAU + next() * 0.35, out = 0.06;
    const reach = 1.1 + next() * 1.5, thickness = 0.13 + next() * 0.075, p = new THREE.Vector3(Math.cos(a) * out, 0, Math.sin(a) * out);
    for (let i = 0; i <= 26; i++) {
      const s = i / 26;
      const y = SOIL + 0.46 * Math.exp(-s * 9.0) + 0.045 * Math.sin(s * 13 + k * 2.1) * smoothstep(0.15, 0.4, s) + 0.035 * (1 - s) - 0.085 * s * s;
      c.at.push(new THREE.Vector3(p.x, y, p.z));
      c.r.push(thickness * Math.pow(1 - s * 0.94, 1.15) * mix(0.25, 1, smoothstep(0, 0.16, s))); c.path.push(s);
      a += (next() - 0.5) * 0.42 + 0.10 * Math.sin(s * 9 + k);
      out = (reach / 26) * (0.55 + s * 0.9);
      p.x += Math.cos(a) * out; p.z += Math.sin(a) * out;
    }
    chains.push(c);
  }
  const twigs = nodes.filter((n) => n.tips <= 2 && n.path > 0).map((n) => ({ p: n.p, path: n.path / longest, tip: !n.kids.length }));
  return { chains, twigs };
}

const SWAY = /* glsl */ `
  // The trunk stands still; the further out along the wood, the more it breathes and moves in the air
  vec3 sway(vec3 q, float path) {
    float s = path * path;
    q.xz *= 1.0 + (uBreath - 0.5) * 0.075 * s;
    q.y += (uBreath - 0.5) * 0.075 * s;
    q.x += (sin(uT * 0.42 + q.y * 0.8) + 0.4 * sin(uT * 0.9 + q.z * 2.0 + q.x)) * 0.050 * s;
    q.z += cos(uT * 0.36 + q.x * 0.7) * 0.045 * s;
    return q;
  }
`;
/** Moon from high on the left, dawn from low behind, and the tree's own light. */
const LIGHT = /* glsl */ `
  const vec3 MOON = vec3(-0.52, 0.66, 0.54);
  vec3 moonCol(float g) { return mix(vec3(0.075, 0.155, 0.330), vec3(0.215, 0.125, 0.062), g); }
  vec3 dawnCol(float g) { return mix(vec3(0.030, 0.110, 0.300), vec3(1.100, 0.420, 0.080), g); }
  vec3 sapCol(float g) { return kindle(vec3(0.10, 0.50, 1.30), vec3(1.65, 0.80, 0.18), g); }
`;

export function buildTree(_tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  group.position.y = LIFT;
  const land = createLandscape({
    water: false, horizon: horizonOf(-1.35, 0.32, 8.4), hills: 0.8, sun: true,
    lamp: { y: viewY(-2.05, -1.35, 0.32, 8.4), power: 0.62, wide: 0.6 }
  });
  group.add(land.mesh);
  const { chains, twigs } = growTree();
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uBreath: { value: 0.5 }, uGold: { value: 0 }, uLit: { value: 0 }, uPulse: { value: 0 }, uFull: { value: 0 }, uHollow: { value: new THREE.Vector2(trunkAt(0.50).x + 0.03, trunkAt(0.50).y) },
    uAges: { value: [99, 99, 99, 99, 99] }
  };

  // Wood
  const pos: number[] = [], nor: number[] = [], bark: number[] = [], info: number[] = [], grain: number[] = [], idx: number[] = [];
  {
    const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
    chains.forEach((c, which) => {
      const around = c.r[1] > 0.15 ? 40 : c.r[1] > 0.05 ? 14 : c.r[1] > 0.018 ? 7 : 4;
      n.set(0, 0, 1);
      let run = which * 1.7;
      // Plates of bark round the limb, a whole number of them so they meet at the back
      const plates = Math.max(3, Math.round(Math.max(...c.r) * 62));
      const base = pos.length / 3;
      c.at.forEach((p, i) => {
        t.subVectors(c.at[Math.min(i + 1, c.at.length - 1)], c.at[Math.max(0, i - 1)]).normalize();
        n.addScaledVector(t, -n.dot(t)).normalize();
        b.crossVectors(t, n);
        if (i) run += p.distanceTo(c.at[i - 1]);
        for (let j = 0; j <= around; j++) {
          const a = (j / around) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          let r = c.r[i];
          if (which === 0) {
            // Old wood is never round: deep flutes that twist as they climb and run down into the roots
            const w = a + p.y * 0.85, foot = Math.exp(-Math.max(0, p.y - SOIL) * 2.6), body = smoothstep(0.35, 0.05, p.y);
            r *= 1 + body * ((0.085 + 0.13 * foot) * Math.cos(w * 5 + 0.6) + 0.07 * Math.cos(w * 3 + 2.0) + 0.045 * Math.sin(w * 8 + p.y * 3.0));
          }
          q.set(n.x * ca + b.x * sa, n.y * ca + b.y * sa, n.z * ca + b.z * sa);
          pos.push(p.x + q.x * r, p.y + q.y * r, p.z + q.z * r);
          nor.push(q.x, q.y, q.z);
          bark.push((j / around) * plates, run, plates);
          grain.push(t.x, t.y, t.z);
          info.push(c.path[i], c.root ? 1 : 0, c.r[i]);
        }
      });
      const row = around + 1;
      for (let i = 0; i < c.at.length - 1; i++) for (let j = 0; j < around; j++) {
        const k = base + i * row + j;
        idx.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
      }
    });
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wood.setAttribute('aBark', new THREE.Float32BufferAttribute(bark, 3));
  wood.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  wood.setAttribute('aAlong', new THREE.Float32BufferAttribute(grain, 3));
  wood.setIndex(idx);
  // The flutes bend the light, so the trunk takes its true surface; thin twigs keep their round one
  wood.computeVertexNormals();
  {
    const normal = wood.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < normal.count; i++) if (info[i * 3 + 2] < 0.05) normal.setXYZ(i, nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
  }
  group.add(new THREE.Mesh(wood, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath; attribute vec3 aBark, aInfo;
      attribute vec3 aAlong; varying vec3 vN, vP, vBark, vInfo, vAlong; ${SWAY}
      void main() {
        vec3 p = aInfo.y > 0.5 ? position : sway(position, aInfo.x);
        vN = normal; vP = p; vBark = aBark; vInfo = aInfo; vAlong = aAlong;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uT, uBreath, uGold, uLit, uPulse, uFull; uniform float uAges[5]; uniform vec2 uHollow;
      varying vec3 vN, vP, vBark, vInfo; varying vec3 vAlong; ${NOISE_GLSL} ${LIGHT}
      // Long plates with wandering cracks between them: distance to the nearest crack, and which plate this is
      vec3 bark(vec2 w, float many) {
        w.x += 0.55 * sin(w.y * 1.1) + 0.30 * sin(w.y * 2.7 + 1.3);
        w.y *= 0.42;
        vec2 cell = floor(w), f = fract(w); float one = 9.0, two = 9.0, id = 0.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j)), c = vec2(mod(cell.x + g.x, many), cell.y + g.y);
          float a = h21(c + many * 3.0), d = length(g + vec2(0.15 + 0.7 * a, 0.1 + 0.8 * h21(c + 41.0)) - f);
          if (d < one) { two = one; one = d; id = a; } else if (d < two) two = d;
        }
        return vec3(two - one, id, 0.0);
      }
      void main() {
        if (vP.y < ${(SOIL - 0.03).toFixed(3)}) discard;
        float path = vInfo.x, root = vInfo.y, r = vInfo.z, g = smoothstep(0.0, 0.45, uGold * 1.45 - path * 0.9);
        float big = smoothstep(0.012, 0.075, r);
        vec3 n = normalize(vN);
        vec2 w = vec2(vBark.x, vBark.y * 5.2);
        vec3 plate = bark(w, vBark.z);
        float crack = 1.0 - smoothstep(0.02, 0.30, plate.x), rough = fbm(vec3(w * vec2(3.0, 5.0), vBark.z));
        float high = (1.0 - crack) * (0.55 + 0.6 * rough) * (0.75 + 0.5 * plate.y);
        // Each plate stands proud of the cracks round it, so its edges catch the light
        vec3 up = normalize(vAlong - n * dot(vAlong, n)), side = cross(up, n);
        float e = 0.10, hx = smoothstep(0.02, 0.42, bark(w + vec2(e, 0.0), vBark.z).x) - smoothstep(0.02, 0.42, plate.x);
        float hy = smoothstep(0.02, 0.42, bark(w + vec2(0.0, e), vBark.z).x) - smoothstep(0.02, 0.42, plate.x);
        n = normalize(n + (side * hx + up * hy * 0.5) * 1.5 * big + (rough - 0.5) * 0.35 * side);
        vec3 eye = normalize(cameraPosition - vec3(vP.x, vP.y + ${LIFT.toFixed(2)}, vP.z));
        // Shade gathers low in the crown and under the limbs
        float under = mix(mix(0.95, 0.45, uFull), 1.0, smoothstep(0.9, -0.5, vP.y));
        vec3 skin = mix(vec3(0.34, 0.30, 0.27), vec3(0.62, 0.56, 0.50), rough) * (0.25 + 0.75 * high);
        float moss = smoothstep(0.45, 0.75, n.y * 0.5 + 0.35 + (rough - 0.5) * 0.7) * smoothstep(0.03, 0.10, r);
        skin = mix(skin, vec3(0.16, 0.34, 0.30), moss * 0.55 * (1.0 - g * 0.5));
        float key = max(0.0, dot(n, normalize(MOON))), rim = pow(1.0 - max(0.0, dot(n, eye)), 3.0);
        vec3 col = skin * (moonCol(g) * (key * 1.9 + 0.16) * under + dawnCol(g) * rim * 0.75);
        // Light thrown up from the lit soil
        col += skin * sapCol(g) * max(0.0, 0.35 - n.y) * exp(-(vP.y - ${SOIL.toFixed(2)}) * 2.4) * 0.20;
        // The living part. Each beat leaves the hollow and runs both ways: up to the leaves, out along the roots
        float surge = 0.0;
        for (int k = 0; k < 5; k++) { float d = path - uAges[k] * 0.55; surge += exp(-d * d * 70.0) * exp(-uAges[k] * 0.42); }
        float awake = smoothstep(path - 0.10, path + 0.12, uLit);
        float vein = pow(crack, 2.0) * (0.15 + 0.85 * smoothstep(0.42, 0.66, noise(vec3(w * vec2(0.45, 0.22) - vec2(0.0, uT * 0.22), vBark.z))));
        float thin = 1.0 - big;
        col += sapCol(g) * vein * (awake * 0.22 + surge * 1.15) * mix(1.0, 0.55, thin) * mix(1.0, 0.8 * (1.0 - path), root);
        // The hollow, with the heart in it
        vec2 h = (vP.xy - vec2(uHollow.x, uHollow.y)) / vec2(0.066, 0.190); h.x += 0.35 * sin(h.y * 1.7) ; h.x *= 1.0 + 0.35 * h.y;
        float hole = length(h) + (rough - 0.5) * 0.22, front = step(0.0, vP.z) * step(root, 0.5) * step(0.12, r);
        float lip = exp(-pow((hole - 1.10) / 0.13, 2.0)) * front, inside = smoothstep(1.03, 0.90, hole) * front;
        col = mix(col * (1.0 + lip * 0.8), sapCol(g) * (0.025 + (0.34 + uPulse * 1.5 + uBreath * 0.20) * exp(-dot(h - vec2(0.05, -0.30), h - vec2(0.05, -0.30)) * 4.5)) * (0.6 + 0.7 * rough), inside);
        col += sapCol(g) * lip * (0.10 + uPulse * 0.30);
        // Where wood meets soil
        col *= mix(0.25, 1.0, smoothstep(${(SOIL - 0.03).toFixed(3)}, ${(SOIL + 0.10).toFixed(3)}, vP.y + (rough - 0.5) * 0.06));
        gl_FragColor = vec4(col, 1.0);
      }
    `
  })));

  // Leaves, each one its own, gathered where the twigs end
  const LEAVES = 40000;
  const leaf = new THREE.InstancedBufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.5, 0.12, 1, 0.5, 0.12, -1, 1, 0, 1, 1, 0], 3));
  leaf.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  const at = new Float32Array(LEAVES * 4), rnd = new Float32Array(LEAVES * 4), out = new Float32Array(LEAVES * 3);
  {
    const ends = twigs.filter((w) => w.tip), v = new THREE.Vector3();
    for (let i = 0; i < LEAVES; i++) {
      const from = i % 3 ? ends[Math.floor(hash(i + 0.7) * ends.length)] : twigs[Math.floor(hash(i + 0.7) * twigs.length)];
      v.set(hash(i + 0.13) - 0.5, hash(i + 3.71) - 0.5, hash(i + 9.37) - 0.5).multiplyScalar(0.36);
      v.y *= 0.72;
      v.add(from.p);
      at.set([v.x, v.y, v.z, from.path], i * 4);
      rnd.set([hash(i + 21.1), hash(i + 33.3), hash(i + 47.7), hash(i + 59.9)], i * 4);
      let best = CROWN[0], d = 1e9;
      for (const c of CROWN) { const e = ((v.x - c[0]) / c[3]) ** 2 + ((v.y - c[1]) / c[4]) ** 2 + ((v.z - c[2]) / c[3]) ** 2; if (e < d) { d = e; best = c; } }
      v.set((v.x - best[0]) / best[3], (v.y - best[1]) / best[4], (v.z - best[2]) / best[3]);
      out.set([v.x, v.y, v.z], i * 3);
    }
  }
  leaf.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  leaf.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
  leaf.setAttribute('aOut', new THREE.InstancedBufferAttribute(out, 3));
  leaf.instanceCount = LEAVES;
  const leafLife = createShedding(3.4, 0.03);
  const leaves = new THREE.Mesh(leaf, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uShed: leafLife.uniform },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath, uLit, uGold, uPulse; uniform float uAges[5];
      attribute vec4 aAt, aRnd; attribute vec3 aOut;
      varying vec2 vUv; varying vec3 vN, vOut; varying float vG, vLight, vTone, vIn; ${NOISE_GLSL} ${SWAY} ${SHED_GLSL}
      void main() {
        vUv = position.xy;
        vec3 s = shed(floor(fract(aRnd.x * 7.31 + aRnd.w * 3.7) * ${TURNS}.0), aRnd.y);
        float left = smoothstep(0.0, 1.0, s.z * 1.6 - aRnd.x * 0.6);
        // Leaves hang half closed until the rhythm wakes them
        float open = smoothstep(aRnd.x * 0.75, aRnd.x * 0.75 + 0.35, uLit), size = (0.036 + 0.032 * aRnd.y) * (0.78 + 0.28 * open) * s.x * left;
        if (size < 0.001) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vec4 fall = falling(sway(aAt.xyz, aAt.w), ${SOIL.toFixed(2)} + 0.012 + 0.03 * aRnd.w, s.y, 0.50 + 0.26 * aRnd.z, 1.0, aRnd);
        float loose = smoothstep(0.0, 0.8, s.y) * (1.0 - fall.w), rest = fall.w;
        float turn = aRnd.z * 6.28318 + min(s.y, 9.0) * (aRnd.x - 0.5) * 2.2 * smoothstep(0.0, 1.0, s.y);
        float nod = mix(1.9, 0.9, open) + (aRnd.w - 0.5) * 1.3 + 0.16 * sin(uT * (0.9 + aRnd.x * 0.8) + aRnd.y * 40.0) * (1.0 - rest) + loose * 0.9 * sin(s.y * 2.1 + aRnd.y * 9.0);
        nod = mix(nod, 1.42 + aRnd.w * 0.3, rest);
        vec3 along = vec3(sin(nod) * cos(turn), cos(nod), sin(nod) * sin(turn));
        vec3 beside = mix(vec3(sin(turn + 1.0), 0.35, cos(turn + 1.0)), vec3(0.0, 1.0, 0.0), rest);
        vec3 across = normalize(cross(along, beside)), face = cross(across, along);
        vec3 q = fall.xyz + (across * position.x * 0.34 * mix(0.6, 1.0, max(open, rest)) + along * position.y + face * position.z) * size * 1.35;
        vN = face; vOut = mix(aOut, vec3(0.0, 1.0, 0.25), max(rest, loose * 0.7));
        vG = smoothstep(aRnd.z * 0.62, aRnd.z * 0.62 + 0.38, uGold);
        float surge = 0.0;
        for (int k = 0; k < 5; k++) { float d = aAt.w + 0.08 * aRnd.w - uAges[k] * 0.55; surge += exp(-d * d * 60.0) * exp(-uAges[k] * 0.42); }
        // Some leaves carry light of their own, more of them the closer to the goal
        vLight = smoothstep(0.86 - uLit * 0.30, 1.0, aRnd.w) * (0.30 + open * 0.90) + surge * (0.10 + 0.55 * aRnd.y) * (1.0 - max(rest, loose)) + loose * 0.10;
        vTone = clamp(aRnd.y * 0.55 + noise(aAt.xyz * 3.2) * 0.75 - 0.15, 0.0, 1.0);
        // Something is lit in the middle of the crown, and it shows through the gaps
        vIn = smoothstep(1.0, 0.25, length(aOut)) * smoothstep(3.2, 0.4, length(aAt.xyz - vec3(0.05, 0.75, 0.0))) * (0.10 + uLit * 0.42 + uPulse * 0.22 + uBreath * 0.08) * (1.0 - max(rest, loose));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN, vOut; varying float vG, vLight, vTone, vIn; ${NOISE_GLSL} ${LIGHT}
      void main() {
        float y = vUv.y, wide = pow(sin(3.14159 * pow(clamp(y, 0.0, 1.0), 0.72)), 0.85);
        if (abs(vUv.x) > wide) discard;
        vec3 n = normalize(gl_FrontFacing ? vN : -vN), o = normalize(vOut + 1e-4);
        float skin = clamp(length(vOut), 0.0, 1.15), deep = mix(0.07, 1.0, smoothstep(0.45, 1.05, skin)) * mix(0.22, 1.0, smoothstep(-0.7, 0.75, o.y + n.y * 0.25));
        float key = max(0.0, dot(normalize(n * 0.55 + o), normalize(MOON)));
        // Light comes through a leaf as well as off it
        float through = pow(max(0.0, dot(o, normalize(vec3(0.0, -0.35, -0.6)))), 1.5) + 0.25 * max(0.0, -o.y);
        vec3 green = mix(vec3(0.16, 0.42, 0.50), vec3(0.34, 0.62, 0.60), vTone), autumn = mix(vec3(0.85, 0.42, 0.12), vec3(1.15, 0.78, 0.28), vTone);
        vec3 tint = mix(green, autumn, vG);
        float vein = smoothstep(0.10, 0.02, abs(vUv.x)) + 0.5 * smoothstep(0.16, 0.05, abs(fract(y * 5.0 - abs(vUv.x) * 1.4) - 0.5));
        vec3 col = tint * (moonCol(vG) * (key * 2.0 + 0.10) + dawnCol(vG) * through * 0.34) * deep;
        col += tint * sapCol(vG) * vIn * (0.35 + 0.65 * vein);
        col += sapCol(vG) * vLight * (0.22 + 0.55 * vein) * mix(0.35, 1.0, deep);
        gl_FragColor = vec4(col, 1.0);
      }
    `
  }));
  leaves.frustumCulled = false;
  group.add(leaves);

  // What the crown bears. Blossoms open first, near the goal; fruit follows only where coherence is held
  const outer: { p: THREE.Vector3; path: number; o: THREE.Vector3 }[] = [];
  for (let i = 0; i < LEAVES; i += 3) {
    const o = new THREE.Vector3(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
    if (o.length() > 0.80) outer.push({ p: new THREE.Vector3(at[i * 4], at[i * 4 + 1], at[i * 4 + 2]), path: at[i * 4 + 3], o: o.normalize() });
  }
  const bear = (shape: THREE.BufferGeometry, count: number, salt: number, wants: (o: THREE.Vector3, p: THREE.Vector3) => boolean, push: number, extra: Record<string, THREE.IUniform>, vertex: string, fragment: string) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = shape.index;
    g.setAttribute('position', shape.getAttribute('position'));
    g.setAttribute('normal', shape.getAttribute('normal'));
    if (shape.getAttribute('uv')) g.setAttribute('uv', shape.getAttribute('uv'));
    const places = outer.filter((e) => wants(e.o, e.p));
    const where = new Float32Array(count * 4), own = new Float32Array(count * 4), face = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const e = places[Math.floor(hash(i + salt) * places.length)];
      where.set([e.p.x + e.o.x * push, e.p.y + e.o.y * push, e.p.z + e.o.z * push, e.path], i * 4);
      own.set([hash(i + salt + 11.3), hash(i + salt + 23.9), hash(i + salt + 37.1), hash(i + salt + 53.7)], i * 4);
      face.set([e.o.x, e.o.y, e.o.z], i * 3);
    }
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(where, 4));
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(own, 4));
    g.setAttribute('aOut', new THREE.InstancedBufferAttribute(face, 3));
    g.instanceCount = count;
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...extra }, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uT, uBreath, uGold, uPulse; uniform float uAges[5];
        attribute vec4 aAt, aRnd; attribute vec3 aOut;
        varying vec3 vN, vEye; varying vec2 vUv; varying float vG, vLight, vTone; ${SWAY} ${SHED_GLSL}
        void main() {
          vec3 s = shed(floor(aRnd.x * ${TURNS - 0.01}), aRnd.y);
          float left = smoothstep(0.0, 1.0, s.z * 1.6 - aRnd.w * 0.6), rest = 0.0;
          if (s.x * left < 0.01) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          vUv = uv; vTone = aRnd.z;
          vG = smoothstep(aRnd.z * 0.6, aRnd.z * 0.6 + 0.4, uGold);
          float surge = 0.0;
          for (int k = 0; k < 5; k++) { float d = aAt.w - uAges[k] * 0.55; surge += exp(-d * d * 60.0) * exp(-uAges[k] * 0.42); }
          vec3 q, n;
          ${vertex}
          vN = n;
          vec4 world = modelMatrix * vec4(q, 1.0);
          vEye = normalize(cameraPosition - world.xyz);
          vLight = (0.55 + 0.25 * uBreath + surge * 0.9) * mix(1.0, 0.22, rest);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vN, vEye; varying vec2 vUv; varying float vG, vLight, vTone; ${NOISE_GLSL} ${LIGHT}
        void main() {
          vec3 n = normalize(vN); if (dot(n, vEye) < 0.0) n = -n;
          float key = max(0.0, dot(n, normalize(MOON))), rim = pow(1.0 - max(0.0, dot(n, vEye)), 2.5);
          vec3 col;
          ${fragment}
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }));
    mesh.frustumCulled = false;
    group.add(mesh);
  };

  // A blossom: five cupped petals round a small lamp
  const petals = new THREE.BufferGeometry();
  {
    const p: number[] = [], u: number[] = [], n: number[] = [], x: number[] = [];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU, c = Math.cos(a), d = Math.sin(a), first = p.length / 3;
      for (const [v, up] of [[0.02, 0], [0.55, 0.13], [1, 0.36]]) for (const w of [-1, 1]) {
        const side = w * 0.46;
        p.push(c * v - d * side, d * v + c * side, up + 0.05); u.push(w, v); n.push(-c * up, -d * up, 1);
      }
      x.push(first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4, first + 3, first + 5, first + 4);
    }
    petals.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    petals.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    petals.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    petals.setIndex(x);
  }
  const blossomLife = createShedding(4.2), fruitLife = createShedding(7);
  bear(petals, 1250, 101.7, () => true, 0.045, { uShed: blossomLife.uniform }, /* glsl */ `
    vec4 fall = falling(sway(aAt.xyz, aAt.w), ${SOIL.toFixed(2)} + 0.03, s.y, 0.40 + 0.16 * aRnd.z, 1.25, aRnd);
    rest = fall.w; left *= 1.0 - 0.75 * smoothstep(10.0 + aRnd.w * 10.0, 26.0 + aRnd.w * 10.0, s.y);
    float size = (0.040 + 0.024 * aRnd.w) * mix(0.35, 1.0, s.x) * left, spin = aRnd.y * 6.28318 + min(s.y, 9.0) * (aRnd.x - 0.5) * 2.0, shut = 1.0 - s.x;
    vec3 way = normalize(mix(aOut + vec3(0.0, 0.25, 0.35) + (aRnd.xyz - 0.5) * 0.7, vec3(0.55 * sin(s.y * 1.6 + aRnd.x * 9.0) * (1.0 - rest), 1.0, 0.35 + 0.5 * cos(s.y * 1.3 + aRnd.w * 9.0) * (1.0 - rest)), smoothstep(0.0, 1.5, s.y)));
    vec3 one = normalize(cross(way, vec3(0.31, 0.2, 0.93))), two = cross(way, one);
    // A bud first, its petals folded up; then it opens
    vec3 b = position; b.xy *= mix(1.0, 0.30, shut); b.z += shut * length(position.xy) * 0.9;
    b.xy = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * b.xy;
    vec3 m = normal; m.xy = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * m.xy;
    q = fall.xyz + (one * b.x + two * b.y + way * b.z) * size; n = normalize(one * m.x + two * m.y + way * m.z);
  `, /* glsl */ `
    float y = vUv.y, wide = sqrt(max(0.0, sin(3.14159 * pow(y, 1.35) * 0.93 + 0.12))) * (0.96 - 0.16 * smoothstep(0.88, 1.0, y) * smoothstep(0.35, 0.0, abs(vUv.x)));
    if (abs(vUv.x) > wide || y > 0.985 - 0.09 * smoothstep(0.30, 0.0, abs(vUv.x))) discard;
    vec3 skin = mix(mix(vec3(0.16, 0.34, 0.72), vec3(0.30, 0.50, 0.88), vTone), mix(vec3(1.12, 0.74, 0.62), vec3(1.18, 0.98, 0.86), vTone), vG);
    float heart = smoothstep(0.42, 0.02, y), lines = 0.86 + 0.14 * cos(vUv.x * 22.0) * smoothstep(0.1, 0.6, y);
    col = skin * lines * (0.16 + key * 0.42 + rim * 0.20 + vLight * 0.34);
    col = mix(col, sapCol(vG) * (0.35 + vLight), heart * 0.85);
  `);
  // Fruit: ripe, heavy, and lit from inside like a lantern
  const orb = new THREE.SphereGeometry(1, 14, 10);
  bear(orb, 260, 307.3, (o) => o.y < 0.15, 0.03, { uShed: fruitLife.uniform }, /* glsl */ `
    float size = (0.046 + 0.022 * aRnd.w) * mix(0.12, 1.0, s.x) * left, soil = ${SOIL.toFixed(2)} + size * 0.85;
    vec3 hang = sway(aAt.xyz, aAt.w); hang.y -= size * 1.2; hang.x += 0.012 * sin(uT * 0.8 + aRnd.y * 30.0);
    // Heavier than a leaf, but the air is kind to it: it comes down slowly and settles without a sound
    vec4 fall = falling(hang, soil, s.y, 1.05, 0.12, aRnd);
    rest = fall.w;
    vec3 b = position; float top = smoothstep(0.55, 1.0, b.y);
    b.xz *= 1.0 + 0.05 * sin(atan(b.z, b.x) * 5.0 + aRnd.z * 6.0); b.y = b.y * 0.92 - top * 0.16 * (1.0 - length(b.xz));
    q = fall.xyz + b * size; n = normalize(normal * vec3(1.0, 1.08, 1.0)); vUv = b.xy;
  `, /* glsl */ `
    float g = vG, face = max(0.0, dot(n, vEye));
    vec3 skin = mix(vec3(0.10, 0.34, 0.80), mix(vec3(1.05, 0.30, 0.05), vec3(1.20, 0.52, 0.08), vTone), g);
    float spot = pow(max(0.0, dot(n, normalize(normalize(MOON) + vEye))), 60.0);
    col = skin * (0.06 + key * 0.34) + skin * sapCol(g) * pow(face, 1.6) * vLight * 0.95 + sapCol(g) * pow(face, 7.0) * vLight * 0.35;
    col += moonCol(g) * spot * 1.6 + dawnCol(g) * rim * 0.25;
    col *= mix(0.35, 1.0, smoothstep(0.95, 0.62, vUv.y)) * mix(0.42, 1.0, smoothstep(0.12, 0.5, vLight));
  `);

  // The roots go on far past where they can be seen: threads of light in the soil, and each beat runs out along them
  const threads: THREE.Vector4[] = [];
  chains.filter((c) => c.root).forEach((c, k) => {
    const walk = (p: THREE.Vector3, a: number, s: number, left: number, depth: number) => {
      for (let i = 0; i < left; i++) {
        threads.push(new THREE.Vector4(p.x, SOIL + 0.004, p.z, s));
        a += (hash(threads.length * 1.7) - 0.5) * 0.22;
        p.x += Math.cos(a) * 0.022; p.z += Math.sin(a) * 0.022; s += 0.0075;
        if (depth < 3 && hash(threads.length * 3.1) > 0.982) walk(p.clone(), a + (hash(threads.length) > 0.5 ? 0.6 : -0.6), s, left * 0.55, depth + 1);
      }
    };
    const m = c.at.length - 9, e = c.at[m], d = c.at[m - 2];
    walk(e.clone(), Math.atan2(e.z - d.z, e.x - d.x) + (hash(k) - 0.5) * 0.3, 0.45, 120, 0);
  });
  // Grass, so the roots go into something. It bends with the breath and takes the tree's light
  const BLADES = 20000;
  const blade = new THREE.InstancedBufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.7, 0.5, 0, 0.7, 0.5, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const stand = new Float32Array(BLADES * 4);
  for (let i = 0; i < BLADES; i++) {
    const a = hash(i + 0.21) * TAU, r = 0.22 + Math.pow(hash(i + 5.5), 0.62) * 5.4;
    stand.set([Math.cos(a) * r, Math.sin(a) * r * (Math.sin(a) > 0 ? 1.45 : 0.78), hash(i + 8.8), hash(i + 13.1)], i * 4);
  }
  // Each blade knows the nearest thread under it, and lights when a beat passes there
  const over = new Float32Array(BLADES * 2);
  for (let i = 0; i < BLADES; i++) {
    let best = 1e9, s = 0;
    for (let k = 0; k < threads.length; k += 4) {
      const d = (threads[k].x - stand[i * 4]) ** 2 + (threads[k].z - stand[i * 4 + 1]) ** 2;
      if (d < best) { best = d; s = threads[k].w; }
    }
    over.set([Math.exp(-best * 130), s], i * 2);
  }
  blade.setAttribute('aOver', new THREE.InstancedBufferAttribute(over, 2));
  blade.setAttribute('aStand', new THREE.InstancedBufferAttribute(stand, 4));
  blade.instanceCount = BLADES;
  const grass = new THREE.Mesh(blade, new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath, uGold; uniform float uAges[5]; attribute vec4 aStand; attribute vec2 aOver;
      varying float vUp, vR, vGlow, vTone; ${NOISE_GLSL}
      void main() {
        float r = length(aStand.xy * vec2(1.0, aStand.y > 0.0 ? 0.69 : 1.0)), clump = noise(vec3(aStand.xy * 2.2, 1.0)), tall = (0.045 + 0.15 * aStand.z * clump) * smoothstep(5.8, 3.0, r) * mix(0.40, 1.0, smoothstep(0.4, 1.6, r));
        float lean = (aStand.w - 0.5) * 1.1 + 0.22 * sin(uT * 0.8 + aStand.x * 1.7 + aStand.y) + (uBreath - 0.5) * 0.18;
        vUp = position.y; vR = r; vTone = aStand.z;
        vGlow = 0.0;
        for (int k = 0; k < 5; k++) { float d = aOver.y - uAges[k] * 0.62; vGlow += exp(-d * d * 30.0) * exp(-uAges[k] * 0.45); }
        vGlow = aOver.x * (0.16 + vGlow);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(aStand.x + position.x * 0.006 + lean * tall * position.y * position.y, ${SOIL.toFixed(2)} - 0.012 + tall * position.y, aStand.y, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGold; varying float vUp, vR, vGlow, vTone; ${NOISE_GLSL} ${LIGHT}
      void main() {
        float g = smoothstep(0.0, 0.6, uGold * 1.8 - vR * 0.22), near = exp(-vR * 0.55);
        vec3 col = mix(vec3(0.10, 0.22, 0.24), vec3(0.40, 0.30, 0.12), g) * (moonCol(g) * (0.25 + vUp * 0.9) + dawnCol(g) * vUp * vUp * 0.30);
        col += sapCol(g) * vUp * (near * 0.10 + vGlow * 0.95) * (0.4 + vTone);
        gl_FragColor = vec4(col, smoothstep(0.0, 0.25, vUp + 0.1) * smoothstep(5.6, 3.2, vR));
      }
    `
  }));
  grass.frustumCulled = false;
  grass.renderOrder = 1;
  group.add(grass);

  const along = new Float32Array(threads.map((t) => t.w));
  const soil = grains(
    threads.length, {}, 'attribute float aAlong;',
    /* glsl */ `
      p += (aRnd.xyz - 0.5) * vec3(0.016, 0.004, 0.016);
      float surge = 0.0;
      for (int k = 0; k < 5; k++) { float d = aAlong - uAges[k] * 0.62; surge += exp(-d * d * 40.0) * exp(-uAges[k] * 0.45); }
      size = 0.19 + aRnd.w * 0.15;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.x * 0.5), mix(MOLTEN, CHAMPAGNE, aRnd.x * 0.6), uGold);
      vAlpha = (0.10 + uGoal * 0.16 + surge * 1.1) * exp(-max(0.0, aAlong - 0.5) * 1.5);
    `,
    (i, v) => { v.set(threads[i].x, threads[i].y, threads[i].z); }
  );
  soil.points.geometry.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  soil.points.renderOrder = 0;
  group.add(soil.points);

  // Leaves of light. They let go one at a time and, against all reason, rise
  const crown = twigs.filter((w) => w.tip);
  const spirits = grains(
    2600, {}, '',
    /* glsl */ `
      float life = fract(uT * (0.022 + aRnd.x * 0.020) + aRnd.y), up = life * life * (1.4 + aRnd.w * 2.2);
      p.y += up + 0.10 * sin(life * 9.0 + aRnd.z * 20.0);
      p.x += sin(life * 5.0 + aRnd.x * 30.0) * (0.10 + life * 0.55);
      p.z += cos(life * 4.0 + aRnd.w * 30.0) * (0.10 + life * 0.45);
      size = 0.40 + pow(aRnd.w, 4.0) * 1.10;
      vColor = mix(mix(SAPPHIRE, ICE, 0.35 + aRnd.x * 0.5), mix(MOLTEN, CHAMPAGNE, 0.3 + aRnd.x * 0.5), uGold);
      vAlpha = smoothstep(0.0, 0.10, life) * pow(1.0 - life, 1.4) * step(aRnd.z, 0.18 + uGoal * 0.80);
    `,
    (i, v) => {
      const from = crown[Math.floor(hash(i + 71.3) * crown.length)].p;
      if (i % 5) v.copy(from); else v.set((hash(i + 1.9) - 0.5) * 3.4, SOIL + 0.05, (hash(i + 2.9) - 0.5) * 2.6);
    }
  );
  group.add(spirits.points);

  let life = 0, ripe = 0;
  return {
    group, camera: { z: 8.4, y: -1.35, lookY: 0.32 }, center: [0, 0.2], dust: 0,
    update: (_f, L, _w, aspect) => {
      land.light(L, aspect, true);
      uniforms.uT.value = L.t;
      uniforms.uBreath.value = L.breath;
      uniforms.uPulse.value = L.pulse;
      uniforms.uGold.value = L.gold;
      uniforms.uLit.value = mix(0.24, 1.15, smoothstep(0.05, 0.85, L.goal));
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
      // The tree answers slowly: a wobble costs a few leaves, only real scatter strips it, and fruit needs holding
      const ease = (sec: number) => (L.reset ? 1 : 1 - Math.exp(-L.dt / sec));
      life += (smoothstep(0.10, 0.80, L.goal) - life) * ease(3.2);
      const held = smoothstep(0.90, 0.985, life);
      ripe += (held - ripe) * ease(held > ripe ? 7 : 2.5);
      leafLife.update(Math.min(1, life * 1.18), L.dt, L.reset);
      blossomLife.update(smoothstep(0.62, 0.97, life), L.dt, L.reset);
      fruitLife.update(ripe * 1.05, L.dt, L.reset);
      uniforms.uFull.value = life;
      lightGrains(soil.uniforms, L);
      lightGrains(spirits.uniforms, L);
    }
  };
}
