/**
 * I-C: a glass harp on the stage of an old opera house. Each string is one speed of the heart's own rhythm, the slow
 * ones long and the quick ones short, and it swings as wide as that speed is strong. When breath and heart
 * agree, a few neighbouring strings carry everything, and light leaves them and drifts out toward the empty seats, where the lamps come on one by one.
 */

import * as THREE from 'three';
import { grains, hash, lightGrains, reflectGrains, type GlassTextures } from '../livingGlassKit.ts';
import { createHall, STAGE_Y } from './hall.ts';
import type { GlassScene } from './sceneTypes.ts';

const STRINGS = 42;
const SLOWEST = 0.04, FASTEST = 0.4;
const WIDE = 0.17;

/** The neck: up from the pillar, down through the dip, and over the shoulder. */
const NECK = new THREE.CatmullRomCurve3([
  [-1.42, 1.72], [-1.18, 2.02], [-0.78, 1.90], [-0.25, 1.36], [0.35, 1.02], [0.92, 1.10], [1.32, 1.02], [1.44, 0.72]
].map(([x, y]) => new THREE.Vector3(x, y, 0)));
/** The lowest point of the harp: where it meets the boards. */
const FOOT_Y = -2.2;
const FOOT = new THREE.Vector3(-1.22, -1.98, 0), SHOULDER = new THREE.Vector3(1.44, 0.72, 0);

export function buildHarp(_tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const hall = createHall();
  group.add(hall.mesh);
  const harp = new THREE.Group();
  group.add(harp);

  // The frame is spun from fine threads of light wound along three glass limbs: neck, pillar and sound box
  type Limb = { at: (u: number, v: THREE.Vector3) => void; radius: (u: number) => number; threads: number; count: number; wind: number; deep?: number };
  const knob = (u: number, c: number, w: number) => Math.exp(-(((u - c) / w) ** 2));
  const limbs: Limb[] = [
    { at: (u, v) => NECK.getPoint(u, v), radius: (u) => 0.085 + 0.075 * knob(u, 0.12, 0.10) + 0.02 * u, threads: 22, count: 20000, wind: 0.9 },
    { at: (u, v) => v.set(-1.42 + 0.07 * Math.sin(u * Math.PI), 1.72 - u * 3.72, 0), radius: (u) => 0.066 + 0.055 * knob(u, 0, 0.05) + 0.03 * knob(u, 0.12, 0.012) + 0.03 * knob(u, 0.86, 0.012) + 0.10 * knob(u, 1, 0.06), threads: 14, count: 17000, wind: 2.6 },
    { at: (u, v) => { v.lerpVectors(SHOULDER, FOOT, u); v.x += Math.sin(u * Math.PI) * 0.12; v.y -= Math.sin(u * Math.PI) * 0.12; }, radius: (u) => 0.10 + 0.21 * Math.pow(u, 0.9), threads: 44, count: 40000, wind: 0.35 },
    { at: (u, v) => v.set(-1.78 + u * 1.14, FOOT_Y + 0.12, 0), radius: (u) => 0.12 * Math.sqrt(Math.max(0.02, 1 - (2 * u - 1) ** 6)), threads: 90, count: 16000, wind: 0, deep: 3.4 }
  ];
  const GRAINS = limbs.reduce((n, l) => n + l.count, 0);
  const place3 = new Float32Array(GRAINS * 3), normal = new Float32Array(GRAINS * 4);
  {
    const p = new THREE.Vector3(), q = new THREE.Vector3(), side = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
    let n = 0;
    limbs.forEach((l, k) => {
      for (let i = 0; i < l.count; i++, n++) {
        const u = hash(n + 0.17), thread = Math.floor(hash(n + 5.3) * l.threads);
        l.at(u, p); l.at(Math.min(1, u + 0.004), q);
        if (u > 0.995) { l.at(u - 0.004, q); q.subVectors(p, q); } else q.sub(p);
        side.crossVectors(q.normalize(), Z).normalize();
        const a = (thread / l.threads + u * l.wind) * Math.PI * 2 + (hash(n + 9.1) - 0.5) * 0.14;
        const c = Math.cos(a), d = Math.sin(a), rad = l.radius(u);
        place3.set([p.x + side.x * c * rad, p.y + side.y * c * rad, d * rad * (l.deep ?? 1)], n * 3);
        normal.set([side.x * c, side.y * c, d, (k === 0 ? u : k === 1 ? 1 - u : 1 - u * 0.9) + k * 10], n * 4);
      }
    });
  }
  const frame = grains(
    GRAINS, {}, 'attribute vec4 aNormal;',
    /* glsl */ `
      vec3 nv = normalize(normalMatrix * aNormal.xyz), eye = normalize((modelViewMatrix * vec4(p, 1.0)).xyz);
      float facing = -dot(nv, eye), rim = pow(1.0 - abs(facing), 2.0);
      float shine = pow(max(0.0, dot(nv, normalize(vec3(-0.45, 0.62, 0.64)))), 14.0);
      float u = fract(aNormal.w / 10.0) * 10.0;
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = u - uAges[i] * 0.75; surge += exp(-d * d * 30.0) * exp(-uAges[i] * 0.8); }
      size = 0.13 + aRnd.w * 0.09;
      vColor = mix(mix(SAPPHIRE, ICE, rim * 0.6 + shine), mix(MOLTEN, CHAMPAGNE, rim * 0.5 + shine), uGold);
      vAlpha = (facing > 0.0 ? 1.0 : 0.35) * (0.10 + rim * 0.34 + shine * 0.9 + surge * 0.40);
    `
  );
  frame.points.geometry.setAttribute('position', new THREE.BufferAttribute(place3, 3));
  frame.points.geometry.setAttribute('aNormal', new THREE.BufferAttribute(normal, 4));
  harp.add(frame.points);

  // Where each string meets the sound box and the neck
  const neck = NECK.getSpacedPoints(400);
  const foot: number[] = [], head: number[] = [], across: number[] = [];
  for (let i = 0; i < STRINGS; i++) {
    const x = -1.20 + (i / (STRINGS - 1)) * 2.42;
    across.push(x);
    foot.push(FOOT.y + ((x - FOOT.x) / (SHOULDER.x - FOOT.x)) * (SHOULDER.y - FOOT.y) + 0.10);
    head.push(neck.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best)).y);
  }

  const swing = new Float32Array(STRINGS);
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uSwing: { value: swing }, uGold: { value: 0 }, uPulse: { value: 0 }, uAges: { value: [99, 99, 99, 99, 99] }, uDim: { value: 1 }
  };
  const place: number[] = [], along: number[] = [], index: number[] = [];
  for (let i = 0; i < STRINGS; i++) {
    const n = place.length / 3;
    for (const [side, s] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      place.push(across[i] + side * WIDE, s ? head[i] : foot[i], 0);
      along.push(side, s, i);
    }
    index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geo.setAttribute('aString', new THREE.Float32BufferAttribute(along, 3));
  geo.setIndex(index);
  const strings = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uSwing[${STRINGS}];
      attribute vec3 aString;
      varying vec3 vS; varying float vSwing;
      void main() { vS = aString; vSwing = uSwing[int(aString.z + 0.5)]; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uT, uGold, uPulse, uDim; uniform float uAges[5];
      varying vec3 vS; varying float vSwing;
      void main() {
        float s = vS.y, i = floor(vS.z + 0.5), x = vS.x * ${WIDE.toFixed(3)};
        float belly = sin(3.14159 * s), a = max(0.0005, vSwing * ${(WIDE * 0.86).toFixed(3)} * belly);
        float line = max(0.0055, fwidth(x) * 0.8);
        // The string itself, swinging slowly enough to follow, inside the blur of everywhere it has just been
        float now = x - a * sin(uT * (0.9 + i * 0.021) + i * 2.4);
        float core = exp(-now * now / (line * line));
        float r = abs(x) / a;
        float veil = smoothstep(1.06, 0.92, r) * (0.30 + 0.70 * pow(min(r, 1.0), 5.0)) * smoothstep(0.004, 0.03, a);
        // Each beat runs its fingers across the strings, long to short, and the light climbs them
        float run = 0.0;
        for (int k = 0; k < 5; k++) { float d = s - (uAges[k] - i * 0.016) * 1.15; run += exp(-d * d * 26.0) * exp(-uAges[k] * 0.9); }
        float g = smoothstep(0.0, 0.5, uGold * 1.5 - (1.0 - vSwing) * 0.62);
        vec3 cool = mix(vec3(0.07, 0.34, 0.90), vec3(0.50, 0.80, 1.20), vSwing);
        vec3 warm = mix(vec3(0.95, 0.40, 0.05), vec3(1.30, 0.86, 0.36), vSwing);
        vec3 col = g < 0.5 ? mix(cool, vec3(1.0, 0.86, 0.66) * 0.8, g * 2.0) : mix(vec3(1.0, 0.86, 0.66) * 0.8, warm, g * 2.0 - 1.0);
        float ends = smoothstep(0.0, 0.03, s) * smoothstep(1.0, 0.97, s);
        gl_FragColor = vec4(col * (core * (0.36 + vSwing * 0.58 + run * 0.8) + veil * (0.09 + run * 0.10) * (0.4 + vSwing)) * ends * uDim, 1.0);
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  }));
  strings.renderOrder = 4;
  harp.add(strings);

  // What you would hear, seen: light shaken loose from the strings that move the most
  const SOUND = 20000;
  const from = new Float32Array(SOUND);
  const sound = grains(
    SOUND, { uSwing: { value: swing } }, `attribute float aFrom; uniform float uSwing[${STRINGS}];`,
    /* glsl */ `
      float loud = uSwing[int(aFrom + 0.5)];
      float life = fract(uT * (0.030 + aRnd.x * 0.035) + aRnd.y);
      float way = aRnd.z > 0.5 ? 1.0 : -1.0;
      float gone = pow(life, 0.8);
      p.x += way * loud * 0.12 + sin(aRnd.w * 40.0 + life * 5.0) * gone * 0.55;
      p.y += gone * (0.25 + aRnd.w * 0.75) + sin(life * 7.0 + aRnd.x * 20.0) * 0.08;
      p.z += way * gone * (0.5 + aRnd.w * 1.9);
      size = 0.13 + pow(aRnd.w, 5.0) * 0.42;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.x), mix(MOLTEN, CHAMPAGNE, aRnd.x), uGold);
      vAlpha = loud * loud * 0.62 * smoothstep(0.0, 0.06, life) * pow(1.0 - life, 1.6);
    `,
    (n, v) => {
      const i = Math.floor(hash(n + 0.31) * STRINGS), s = 0.08 + 0.84 * hash(n + 7.7);
      from[n] = i;
      v.set(across[i], foot[i] + (head[i] - foot[i]) * s, 0);
    }
  );
  sound.points.geometry.setAttribute('aFrom', new THREE.BufferAttribute(from, 1));
  harp.add(sound.points);

  // The boards are waxed, so the harp stands on its own reflection
  const mirror = new THREE.Group();
  const under = new THREE.Mesh(geo, (strings.material as THREE.ShaderMaterial).clone());
  (under.material as THREE.ShaderMaterial).uniforms = { ...uniforms, uDim: { value: 0.22 } };
  under.renderOrder = -6;
  const shade = reflectGrains(frame.points, frame.uniforms, 0.20);
  shade.renderOrder = -6;
  mirror.add(shade, under);
  group.add(mirror);

  return {
    group, camera: { z: 7.7, y: 0.2 }, center: [0, 0], dust: 0.3,
    update: (f, L, _w, aspect) => {
      hall.light(L, aspect);
      // Each string takes the strength of its own speed from the person's rhythm
      const spec = f.spectrum ?? [];
      let top = 1e-9;
      for (const b of spec) if (b.f >= SLOWEST && b.f <= FASTEST && b.p > top) top = b.p;
      const ease = L.reset ? 1 : 1 - Math.exp(-L.dt * 0.9);
      let at = 0;
      for (let i = 0; i < STRINGS; i++) {
        const hz = SLOWEST * Math.pow(FASTEST / SLOWEST, i / (STRINGS - 1));
        while (at < spec.length - 2 && spec[at + 1].f < hz) at++;
        const a = spec[at], b = spec[at + 1];
        const p = a && b ? a.p + (b.p - a.p) * Math.max(0, Math.min(1, (hz - a.f) / Math.max(1e-6, b.f - a.f))) : 0;
        swing[i] += (Math.sqrt(Math.max(0, p) / top) - swing[i]) * ease;
      }
      uniforms.uT.value = L.t;
      uniforms.uGold.value = L.gold;
      uniforms.uPulse.value = L.pulse;
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
      lightGrains(sound.uniforms, L);
      lightGrains(frame.uniforms, L);
      // It stands: the foot stays on the boards and nothing sways but the strings
      const size = 0.98;
      for (const [h, up] of [[harp, 1], [mirror, -1]] as const) {
        h.rotation.y = -0.42;
        h.scale.set(size, size * up, size);
        h.position.set(0.12, STAGE_Y - FOOT_Y * size * up, 0);
      }
      hall.uniforms.uFoot.value.set(0.12 - 1.21 * size * Math.cos(0.42), STAGE_Y, -1.21 * size * Math.sin(0.42));
    }
  };
}
