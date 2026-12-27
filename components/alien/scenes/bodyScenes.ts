/** Chamber III's figures: a body made of light, standing with its blood lit up, and sitting still as dust. */

import * as THREE from 'three';
import {
  TAU, clamp, fullView, glassPearl, grains, hash, lightGrains, reflectGrains, smoothstep, type GlassTextures
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

/** A limb: from, to, thickness at each end, and how flat it is front to back. */
type Limb = readonly [number, number, number, number, number, number, number, number, number?];

const mirror = (l: Limb): Limb => [-l[0], l[1], l[2], -l[3], l[4], l[5], l[6], l[7], l[8]];
const both = (ls: Limb[]): Limb[] => ls.flatMap((l) => [l, mirror(l)]);

const HEAD: Limb[] = [[0, 2.34, 0.02, 0, 2.20, 0.05, 0.255, 0.215, 1], [0, 1.98, 0, 0, 1.70, -0.02, 0.105, 0.125, 1]];
const TORSO: Limb[] = [
  [-0.24, 1.44, 0, 0.24, 1.44, 0, 0.215, 0.215, 1.15], [0, 1.36, 0.02, 0, 0.92, 0.02, 0.345, 0.285, 1.45],
  [0, 0.92, 0.02, 0, 0.42, 0, 0.265, 0.275, 1.35], [-0.13, 0.20, 0, 0.13, 0.20, 0, 0.255, 0.255, 1.2],
  ...both([[0.10, 1.64, -0.03, 0.42, 1.54, -0.02, 0.105, 0.115, 1.0]])
];
const STANDING: Limb[] = [
  ...HEAD, ...TORSO,
  ...both([
    [0.46, 1.50, 0, 0.74, 0.78, -0.04, 0.128, 0.085], [0.74, 0.78, -0.04, 1.00, 0.10, 0.12, 0.088, 0.052],
    [1.00, 0.10, 0.12, 1.07, -0.09, 0.17, 0.062, 0.050, 1.7], [1.07, -0.09, 0.17, 1.13, -0.27, 0.21, 0.036, 0.020],
    [1.05, -0.09, 0.18, 1.06, -0.27, 0.23, 0.032, 0.018], [1.02, 0.02, 0.17, 0.97, -0.11, 0.25, 0.028, 0.018],
    [0.17, 0.10, 0, 0.23, -1.02, 0.02, 0.200, 0.112], [0.23, -1.02, 0.02, 0.25, -1.45, -0.03, 0.112, 0.118],
    [0.25, -1.45, -0.03, 0.26, -2.20, -0.02, 0.112, 0.056], [0.26, -2.26, -0.03, 0.31, -2.36, 0.24, 0.066, 0.040]
  ])
];
const SEATED: Limb[] = [
  ...HEAD, ...TORSO,
  ...both([
    [0.46, 1.50, 0, 0.74, 0.86, 0.02, 0.128, 0.088], [0.74, 0.86, 0.02, 0.98, 0.26, 0.52, 0.088, 0.055],
    [0.98, 0.26, 0.52, 1.00, 0.20, 0.72, 0.060, 0.035, 1.3],
    [0.20, 0.10, 0.05, 1.16, 0.02, 0.62, 0.215, 0.130], [1.16, 0.02, 0.62, 0.10, -0.06, 0.92, 0.128, 0.078],
    [0.10, -0.06, 0.92, -0.16, 0.00, 0.90, 0.070, 0.045]
  ])
];

function limbDistance(l: Limb, x: number, y: number, z: number): number {
  const flat = l[8] ?? 1;
  const bx = l[3] - l[0], by = l[4] - l[1], bz = (l[5] - l[2]) * flat;
  const px = x - l[0], py = y - l[1], pz = (z - l[2]) * flat;
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (l[6] + (l[7] - l[6]) * h);
}

function bodyDistance(limbs: Limb[], x: number, y: number, z: number): number {
  const K = 14;
  let sum = 0;
  for (const l of limbs) sum += Math.exp(-K * Math.min(3, limbDistance(l, x, y, z)));
  return -Math.log(sum) / K;
}

/** Points lying on the skin of the figure, each with the direction the skin faces. */
function skin(limbs: Limb[], count: number) {
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  const area = limbs.map((l) => (l[6] + l[7]) * (Math.hypot(l[3] - l[0], l[4] - l[1], l[5] - l[2]) + (l[6] + l[7]) * 0.8));
  const total = area.reduce((a, b) => a + b, 0);
  let made = 0;
  for (let i = 0; made < count && i < count * 4; i++) {
    let pick = hash(i * 1.7) * total, k = 0;
    while (k < limbs.length - 1 && pick > area[k]) pick -= area[k++];
    const l = limbs[k], h = hash(i + 0.31) * 1.3 - 0.15;
    const a = hash(i + 0.57) * TAU, c = hash(i + 0.83) * 2 - 1, s = Math.sqrt(1 - c * c), r = (l[6] + l[7]) * 0.6;
    let x = l[0] + (l[3] - l[0]) * h + Math.cos(a) * s * r, y = l[1] + (l[4] - l[1]) * h + c * r, z = l[2] + (l[5] - l[2]) * h + Math.sin(a) * s * r;
    let nx = 0, ny = 0, nz = 0, d = 0;
    for (let it = 0; it < 4; it++) {
      d = bodyDistance(limbs, x, y, z);
      const E = 0.004;
      nx = bodyDistance(limbs, x + E, y, z) - d; ny = bodyDistance(limbs, x, y + E, z) - d; nz = bodyDistance(limbs, x, y, z + E) - d;
      const m = Math.hypot(nx, ny, nz) || 1;
      nx /= m; ny /= m; nz /= m;
      x -= nx * d; y -= ny * d; z -= nz * d;
    }
    if (Math.abs(d) > 0.02) continue;
    pos.set([x, y, z], made * 3);
    nor.set([nx, ny, nz], made * 3);
    made++;
  }
  return { pos, nor, made };
}

const HEART = new THREE.Vector3(0.07, 1.30, 0.10);

/** The vessels: main lines down each limb, with finer ones branching off into the flesh. */
function vessels(limbs: Limb[], count: number) {
  const lines: { pts: THREE.Vector3[]; start: number; thin: number }[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const mains: THREE.Vector3[][] = [
    [HEART, v(0.02, 1.52, 0.02), v(0, 1.84, 0.02), v(0.05, 2.12, 0.06), v(0.04, 2.42, 0.03)],
    [HEART, v(-0.02, 1.52, 0.0), v(-0.03, 1.84, 0.02), v(-0.07, 2.14, 0.06), v(-0.05, 2.40, 0.03)],
    [HEART, v(0.01, 1.0, -0.02), v(0, 0.55, 0), v(0, 0.36, 0)]
  ];
  for (const sx of [1, -1]) {
    mains.push([HEART, v(0.16 * sx, 1.52, 0), v(0.44 * sx, 1.50, 0), v(0.74 * sx, 0.78, -0.03), v(1.00 * sx, 0.10, 0.12), v(1.07 * sx, -0.09, 0.17), v(1.12 * sx, -0.25, 0.21)]);
    mains.push([v(0, 0.36, 0), v(0.12 * sx, 0.18, 0.02), v(0.19 * sx, -0.10, 0.04), v(0.23 * sx, -1.02, 0.02), v(0.255 * sx, -1.45, -0.02), v(0.26 * sx, -2.20, -0.02), v(0.31 * sx, -2.34, 0.20)]);
  }
  const trunk = 0.95;
  mains.forEach((m, i) => {
    const curve = new THREE.CatmullRomCurve3(m, false, 'centripetal');
    const pts = curve.getSpacedPoints(80);
    const start = i === 4 || i === 6 ? trunk : 0;
    const len = curve.getLength();
    lines.push({ pts, start, thin: 0 });
    const twigs = Math.round(len * 26);
    for (let k = 0; k < twigs; k++) {
      const at = 0.06 + hash(i * 97 + k) * 0.92;
      const p = pts[Math.round(at * 80)].clone();
      const a = hash(i * 31 + k + 0.5) * TAU, b = hash(i * 57 + k + 0.2) * 2 - 1;
      const dir = v(Math.cos(a), b * 0.8 - 0.35, Math.sin(a)).normalize();
      const twig = [p.clone()];
      for (let s = 0; s < 14; s++) {
        dir.add(v(hash(k * 7 + s + i) - 0.5, hash(k * 9 + s + i * 3) - 0.62, hash(k * 11 + s + i * 5) - 0.5).multiplyScalar(0.7)).normalize();
        const n = p.clone().addScaledVector(dir, 0.045);
        if (bodyDistance(limbs, n.x, n.y, n.z) > -0.022) { dir.negate().add(v(0, -0.4, 0)).normalize(); continue; }
        p.copy(n);
        twig.push(p.clone());
      }
      if (twig.length > 3) lines.push({ pts: twig, start: start + at * len, thin: 1 });
    }
  });
  const length = (pts: THREE.Vector3[]) => pts.reduce((a, p, i) => (i ? a + p.distanceTo(pts[i - 1]) : 0), 0);
  const lens = lines.map((l) => length(l.pts));
  const weight = lines.map((l, i) => lens[i] * (l.thin ? 1 : 3.4));
  const total = weight.reduce((a, b) => a + b, 0);
  const pos = new Float32Array(count * 3), info = new Float32Array(count * 2);
  let n = 0;
  lines.forEach((l, i) => {
    const take = Math.floor((weight[i] / total) * count);
    for (let k = 0; k < take; k++) {
      const x = ((k + 0.5) / take) * (l.pts.length - 1), j = Math.min(l.pts.length - 2, Math.floor(x));
      const p = l.pts[j].clone().lerp(l.pts[j + 1], x - j);
      pos.set([p.x, p.y, p.z], n * 3);
      info.set([l.start + ((k + 0.5) / take) * lens[i], l.thin], n * 2);
      n++;
    }
  });
  return { pos, info, made: n };
}

function fill(points: THREE.Points, made: number, pos: Float32Array, extra: Record<string, [Float32Array, number]>) {
  const geo = points.geometry;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const k in extra) geo.setAttribute(k, new THREE.BufferAttribute(extra[k][0], extra[k][1]));
  geo.setDrawRange(0, made);
}

/** III-C: a body of light. Each beat leaves the heart and can be followed to the fingertips and the feet. */
export function buildBodyOfLight(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const figure = new THREE.Group();
  group.add(figure);
  const SKIN = 15000, VESSEL = 26000;
  const s = skin(STANDING, SKIN);
  const outline = grains(
    SKIN, {}, 'attribute vec3 aNor;',
    /* glsl */ `
      vec3 vn = normalize(normalMatrix * aNor);
      vec3 ve = normalize(-(modelViewMatrix * vec4(position, 1.0)).xyz);
      float edge = pow(1.0 - abs(dot(vn, ve)), 2.2);
      p += aNor * (0.008 + 0.022 * uBreath * smoothstep(0.5, 1.4, p.y) + aRnd.x * 0.014);
      size = 0.20 + aRnd.y * 0.20;
      vColor = mix(mix(SAPPHIRE, ICE, edge * 0.6), mix(MOLTEN, CHAMPAGNE, edge * 0.7), uGold * 0.8);
      vAlpha = 0.035 + edge * 0.62;
    `
  );
  fill(outline.points, s.made, s.pos, { aNor: [s.nor, 3] });
  const b = vessels(STANDING, VESSEL);
  const blood = grains(
    VESSEL, { uSpeed: { value: 2.4 } }, 'attribute vec2 aInfo; uniform float uSpeed;',
    /* glsl */ `
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = aInfo.x - uAges[i] * uSpeed; surge += exp(-d * d * (d > 0.0 ? 60.0 : 5.0)) * exp(-uAges[i] * 0.22); }
      float fine = aInfo.y;
      p += (aRnd.xyz - 0.5) * mix(0.040, 0.010, fine) * (1.0 + surge * 0.4);
      size = mix(0.25, 0.15, fine) + surge * 0.16;
      vColor = mix(mix(SAPPHIRE, ICE, 0.15 + surge * 0.8), mix(MOLTEN, CHAMPAGNE, 0.10 + surge * 0.8), uGold);
      vAlpha = mix(0.24, 0.13, fine) * (0.55 + uGoal * 0.6) + surge * mix(0.75, 0.42, fine);
    `
  );
  fill(blood.points, b.made, b.pos, { aInfo: [b.info, 2] });
  const glow = glassPearl(0.055, tex, 20);
  glow.group.position.copy(HEART);
  figure.add(outline.points, blood.points, glow.group);
  // They stand on black water, alone in the dark, and the only light is their own
  const land = fullView(
    {}, '', /* glsl */ `
      float foot = -0.725;
      vec3 light = kindle(vec3(0.05, 0.22, 0.62), vec3(0.95, 0.40, 0.09), smoothstep(0.1, 0.9, uGold));
      float mist = fbm(vec3(q.x * 1.3 + uT * 0.012, q.y * 1.5 - uT * 0.010, uT * 0.02));
      if (q.y > foot) {
        // Their warmth in the air around them, swelling with the breath
        float d = length(vec2(q.x * 1.05, (q.y - 0.05) * 0.62));
        col = vec3(0.0010, 0.0022, 0.0060) + light * exp(-d * 2.7) * (0.35 + mist * 1.1) * (0.12 + uBreath * 0.07 + uPulse * 0.03);
        col *= smoothstep(-0.02, 0.35, q.y - foot) * 0.75 + 0.25;
      } else {
        float y = foot - q.y, far = 1.0 / (0.10 + y);
        float a = noise(vec3(q.x * far * 1.3, far * 2.6, uT * 0.18)) - 0.5, b = noise(vec3(q.x * far * 4.0, far * 7.0, uT * 0.30)) - 0.5;
        float d = length(vec2(q.x * 1.05 + a * 0.10, y * 1.1 + 0.42));
        col = vec3(0.0008, 0.0018, 0.0050) + light * exp(-d * 2.9) * (0.11 + 0.26 * smoothstep(-0.05, 0.30, a + b * 0.7));
      }
    `
  );
  group.add(land.mesh);
  const mirror = new THREE.Group();
  mirror.add(reflectGrains(outline.points, outline.uniforms, 0.34), reflectGrains(blood.points, blood.uniforms, 0.30));
  mirror.position.y = -4.84;
  mirror.scale.y = -1;
  group.add(mirror);
  return {
    group, camera: { z: 9.9, y: 0.1, lookY: -0.12 }, center: [0, 1.2], dust: 0.4,
    update: (f, L, _w, aspect) => {
      land.light(L, aspect, true);
      figure.rotation.y = mirror.rotation.y = Math.sin(L.t * 0.10) * 0.55;
      lightGrains(outline.uniforms, L);
      lightGrains(blood.uniforms, L);
      // The real delay from heart to pulse sets how fast the light runs, slowed so the eye can follow
      blood.uniforms.uSpeed.value = 2.6 * clamp(215 / Math.max(120, f.pttMs || 215), 0.6, 1.5);
      glow.light(L);
    }
  };
}

/** III-D: a figure of dust. It only holds together while the body is still. */
export function buildDustFigure(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const figure = new THREE.Group();
  figure.position.y = -1.28;
  group.add(figure);
  const N = 26000;
  const s = skin(SEATED, N);
  const dust = grains(
    N, { uLoose: { value: 1 } }, 'attribute vec3 aNor; uniform float uLoose;',
    /* glsl */ `
      vec3 vn = normalize(normalMatrix * aNor);
      vec3 ve = normalize(-(modelViewMatrix * vec4(position, 1.0)).xyz);
      float edge = pow(1.0 - abs(dot(vn, ve)), 1.7);
      float away = distance(p, vec3(0.07, 1.30, 0.10));
      // The outer grains blow off first and the ones by the heart hold longest
      float go = smoothstep(0.0, 1.0, uLoose * 1.55 - 0.55 + away * 0.16 * uLoose + (aRnd.w - 0.5) * 0.7 * uLoose);
      vec3 wind = vec3(sin(p.y * 2.1 + uT * 0.31 + aRnd.x * 5.0), 0.35 + cos(p.x * 2.3 - uT * 0.23 + aRnd.y * 5.0) * 0.8, sin(p.z * 2.7 + uT * 0.27 + aRnd.z * 6.0));
      p += (wind * (0.35 + aRnd.x * 1.35) + aNor * (0.2 + aRnd.z * 0.9)) * go;
      p += aNor * (0.030 * uBreath * smoothstep(0.4, 1.4, position.y) + aRnd.x * 0.012);
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = away - uAges[i] * 1.5; surge += exp(-d * d * 16.0) * exp(-uAges[i] * 0.5); }
      size = 0.21 + aRnd.y * aRnd.y * 0.36 + surge * 0.12;
      vColor = mix(mix(SAPPHIRE, ICE, edge * 0.6 + surge * 0.3), mix(MOLTEN, CHAMPAGNE, edge * 0.6 + surge * 0.3), uGold * (1.0 - go * 0.6));
      vAlpha = (0.10 + edge * 0.55 + surge * 0.34) * (1.0 - go * 0.45);
    `
  );
  fill(dust.points, s.made, s.pos, { aNor: [s.nor, 3] });
  const glow = glassPearl(0.06, tex, 22);
  glow.group.position.copy(HEART);
  figure.add(dust.points, glow.group);
  // One shaft of daylight falling into a dark room. Dust only shows where the light is
  const room = fullView(
    {}, '', /* glsl */ `
      float g = smoothstep(0.0, 0.7, uGold * 1.6 - (0.9 - q.y) * 0.55);
      vec3 light = kindle(vec3(0.10, 0.36, 0.92), vec3(1.25, 0.62, 0.20), g);
      float slant = q.x - (q.y + 0.30) * 0.30;
      float wide = 0.98 - (q.y + 0.62) * 0.26;
      float shaft = pow(smoothstep(wide, 0.0, abs(slant)), 1.5);
      float mote = 0.62 + 0.75 * fbm(vec3(q.x * 2.4 - uT * 0.02, q.y * 2.0 + uT * 0.015, uT * 0.03));
      float floorY = -0.50;
      if (q.y > floorY) {
        col = vec3(0.0016, 0.0026, 0.0052) * (0.7 + 0.6 * noise(vec3(q * 5.0, 1.0)));
        col += light * shaft * mote * (0.050 + 0.150 * smoothstep(-0.6, 1.0, q.y)) * (0.80 + uBreath * 0.35);
      } else {
        float far = 1.0 / (0.16 + floorY - q.y);
        float stone = 0.55 + 0.75 * fbm(vec3(q.x * far * 0.9, far * 1.6, 2.0)) * (0.8 + 0.4 * noise(vec3(q.x * far * 9.0, far * 9.0, 0.0)));
        float r = length(vec2(q.x * 1.05, (q.y + 0.70) * 3.6));
        col = vec3(0.0014, 0.0022, 0.0045) * stone + light * smoothstep(1.05, 0.15, r) * stone * 0.105 * (0.85 + uBreath * 0.25);
        // Their own shadow, soft under them
        col *= 1.0 - 0.62 * uGoal * exp(-pow(length(vec2(q.x * 1.5, (q.y + 0.60) * 6.5)), 2.0) * 1.6);
        col += light * shaft * mote * 0.030;
      }
    `
  );
  group.add(room.mesh);
  let tilt = 0;
  return {
    group, camera: { z: 8.4, y: 0.5, lookY: 0.02 }, center: [0, 0], dust: 0.3,
    update: (f, L, _w, aspect) => {
      room.light(L, aspect, true);
      const lean = clamp((f.postureAngleDeg * Math.PI) / 180, -0.4, 0.4);
      tilt += (lean - tilt) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 1.2));
      figure.rotation.set(0, Math.sin(L.t * 0.09) * 0.4, tilt * 0.6);
      lightGrains(dust.uniforms, L);
      dust.uniforms.uLoose.value = 1 - smoothstep(0.12, 0.88, L.goal);
      glow.light(L);
    }
  };
}
