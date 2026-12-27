/** Where the heart lives: inside the chest, with a lung on each side that fills and empties with the breath. */

import * as THREE from 'three';
import { fullView, grains, hash, lightGrains, type Living } from '../livingGlassKit.ts';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface Twig { a: THREE.Vector3; b: THREE.Vector3; wide: number; from: number; to: number }

/**
 * Airways grown the way a lung solves it: every branch heads for the middle of the air sacs it must
 * serve, then splits them in two and does the same again.
 */
function airways(): { twigs: Twig[]; sacs: THREE.Vector3[] } {
  const twigs: Twig[] = [];
  const all: THREE.Vector3[] = [];
  const grow = (from: THREE.Vector3, sacs: THREE.Vector3[], walked: number, reach: number) => {
    const c = V3(0, 0, 0);
    for (const s of sacs) c.add(s);
    c.divideScalar(sacs.length);
    const to = sacs.length > 1 ? from.clone().lerp(c, reach) : c;
    const long = from.distanceTo(to);
    twigs.push({ a: from, b: to, wide: 0.0056 * Math.pow(sacs.length, 0.46), from: walked, to: walked + long });
    if (sacs.length < 2) return;
    // Split across the direction the sacs are spread widest
    const spread = V3(0, 0, 0);
    for (const s of sacs) spread.add(V3(Math.abs(s.x - c.x), Math.abs(s.y - c.y), Math.abs(s.z - c.z)));
    const axis = spread.y >= spread.x && spread.y >= spread.z ? 'y' : spread.x >= spread.z ? 'x' : 'z';
    const sorted = [...sacs].sort((p, q) => p[axis] - q[axis]);
    const at = Math.max(1, Math.min(sorted.length - 1, Math.round(sorted.length * (0.30 + hash(twigs.length) * 0.40))));
    grow(to, sorted.slice(0, at), walked + long, 0.34 + hash(twigs.length + 0.7) * 0.2);
    grow(to, sorted.slice(at), walked + long, 0.34 + hash(twigs.length + 0.9) * 0.2);
  };
  const fork = V3(0, 1.62, -1.55);
  twigs.push({ a: V3(0, 3.6, -1.6), b: fork, wide: 0.12, from: 0, to: 0.6 });
  for (const side of [-1, 1]) {
    const hilum = V3(side * 0.95, 0.78, -1.45);
    twigs.push({ a: fork, b: hilum, wide: 0.085, from: 0.6, to: 1.6 });
    const sacs: THREE.Vector3[] = [];
    for (let i = 0; sacs.length < 1500 && i < 12000; i++) {
      const k = i * 4 + (side > 0 ? 40000 : 0);
      const x = hash(k) * 2 - 1, y = hash(k + 1.3) * 2 - 1, z = hash(k + 2.7) * 2 - 1;
      if (x * x + y * y + z * z > 1) continue;
      // Narrow at the top, broad at the base, and hollowed where the heart leans in
      const p = V3(side * 2.62 + x * 1.90 * (1 - 0.38 * Math.max(0, y)), 0.05 + y * 2.75 - Math.abs(x) * 0.20, -1.55 + z * 1.05);
      if (Math.hypot(p.x * (side > 0 ? 0.86 : 1.02), (p.y + 0.35) * 0.72) < 1.15 && p.z > -1.8) continue;
      sacs.push(p);
      all.push(p);
    }
    grow(hilum, sacs, 1.6, 0.42);
  }
  return { twigs, sacs: all };
}

export function buildChest() {
  const group = new THREE.Group();
  const wall = fullView(
    {}, '', /* glsl */ `
      float g = smoothstep(0.0, 0.9, uGold * 2.3 - length(q) * 0.75);
      vec3 light = kindle(vec3(0.020, 0.105, 0.330), vec3(0.560, 0.190, 0.040), g);
      float d = length(q * vec2(0.80, 1.0) - vec2(-0.02, 0.0));
      float flesh = fbm(vec3(q * 2.2 + vec2(0.0, uBreath * 0.05), 2.0)), grain = fbm(vec3(q * vec2(5.0, 9.0) + flesh * 2.0, 5.0));
      col = vec3(0.0012, 0.0030, 0.0085) + light * (exp(-d * 1.45) * (0.16 + 0.46 * flesh * flesh + 0.12 * grain) + exp(-d * 0.55) * 0.13 * flesh * (0.6 + 0.8 * grain)) * (0.80 + uPulse * 0.28);
      // Deep in the body: soft folds, lit through from the heart, moving with the breath
      float fold = 1.0 - abs(noise(vec3(q.x * 1.5 + flesh, q.y * 2.6 - uBreath * 0.10 + flesh * 1.4, 8.0)) * 2.0 - 1.0);
      col += light * pow(fold, 5.0) * exp(-d * 0.75) * 0.17 * (0.85 + uPulse * 0.25);
      col *= smoothstep(3.0, 0.6, length(q * vec2(0.75, 1.0)));
    `
  );
  group.add(wall.mesh);
  const { twigs, sacs } = airways();
  const TREE = 62000, SOFT = 70000, COUNT = TREE + SOFT;
  const weight = twigs.map((t) => t.a.distanceTo(t.b) * (0.22 + t.wide * 26));
  const total = weight.reduce((a, b) => a + b, 0);
  const place = new Float32Array(COUNT * 3), air = new Float32Array(COUNT * 2);
  let n = 0;
  const p = V3(0, 0, 0);
  twigs.forEach((t, i) => {
    const want = (weight[i] / total) * TREE;
    const take = Math.floor(want) + (hash(i + 0.5) < want % 1 ? 1 : 0);
    for (let k = 0; k < take && n < TREE; k++) {
      const u = (k + hash(n + 3.1)) / take, a = hash(n + 9.7) * Math.PI * 2, r = t.wide * Math.sqrt(hash(n + 21.9));
      p.copy(t.a).lerp(t.b, u);
      place.set([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.5, p.z + Math.sin(a) * r], n * 3);
      air.set([(t.from + (t.to - t.from) * u) / 5.2, Math.min(1, t.wide / 0.05)], n * 2);
      n++;
    }
  });
  // The spongy body of each lung, millions of sacs seen as a soft glow around the airways
  for (let k = 0; k < SOFT; k++) {
    const s = sacs[k % sacs.length], a = hash(k + 5.5) * Math.PI * 2, up = hash(k + 8.8) * 2 - 1, r = 0.38 * Math.cbrt(hash(k + 13.3)), f = Math.sqrt(1 - up * up) * r;
    place.set([s.x + Math.cos(a) * f, s.y + up * r, s.z + Math.sin(a) * f], n * 3);
    air.set([(1.6 + Math.hypot(Math.abs(s.x) - 0.95, s.y - 0.78, s.z + 1.45) * 1.15) / 5.2, -1], n * 2);
    n++;
  }
  const lungs = grains(
    COUNT, {}, 'attribute vec2 aAir;',
    /* glsl */ `
      // The chest opens sideways and downward as the breath comes in
      float swell = (uBreath - 0.5) * smoothstep(0.30, 0.75, aAir.x);
      p.x *= 1.0 + swell * 0.085; p.y -= swell * 0.16 * (0.6 - p.y * 0.25); p.z += swell * 0.12;
      // Air lights the way it has reached: down the windpipe, out to the last sacs, and back
      float reached = smoothstep(-0.18, 0.12, uBreath * 1.12 - aAir.x);
      float edge = exp(-pow((uBreath * 1.12 - aAir.x) / 0.13, 2.0));
      // Each beat pushes blood through them, a moment after it leaves the heart
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = aAir.x - 0.22 - uAges[i] * 0.62; surge += exp(-d * d * 60.0) * exp(-uAges[i] * 0.7); }
      size = 0.15 + aRnd.w * aRnd.w * 0.20 + (1.0 - aAir.y) * aRnd.x * 0.08;
      float g = smoothstep(0.0, 0.30, uGoldAll * 1.8 - 0.35 - aAir.x * 0.95 + (aRnd.y - 0.5) * 0.12);
      vColor = mix(mix(SAPPHIRE, ICE, 0.10 + reached * 0.30 + edge * 0.30), mix(MOLTEN, CHAMPAGNE, 0.06 + reached * 0.25 + edge * 0.25), g);
      float soft = step(aAir.y, -0.5);
      size = mix(size, 0.22 + aRnd.x * 0.75, soft);
      vAlpha = mix(0.075 + reached * 0.12 + edge * 0.16 + surge * 0.20, 0.050 + reached * 0.085 + edge * 0.085 + surge * 0.07, soft);
    `
  );
  lungs.points.geometry.setAttribute('position', new THREE.BufferAttribute(place, 3));
  lungs.points.geometry.setAttribute('aAir', new THREE.BufferAttribute(air, 2));
  lungs.points.geometry.setDrawRange(0, n);
  lungs.points.renderOrder = -10;
  group.add(lungs.points);
  return {
    group,
    light: (L: Living, aspect: number) => { wall.light(L, aspect); lightGrains(lungs.uniforms, L); }
  };
}
