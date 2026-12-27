/** Chamber II, The Cymatic Loom: the living pattern in the time between beats, neither rigid nor scattered. */

import * as THREE from 'three';
import {
  TAU, glassPearl, glassTube, grains, hash, lightGrains, mix, smoothstep,
  type GlassTextures
} from '../livingGlassKit.ts';
import { createDunes } from './places.ts';
import { createLandscape, horizonOf, viewY } from './landscape.ts';
import type { GlassScene } from './sceneTypes.ts';

/** II-A: sand on a black glass plate. It gathers into a figure only when the rhythm holds together. */
export function buildSandPlate(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const plate = new THREE.Group();
  plate.rotation.x = -0.86;
  group.add(plate);
  const R = 2.55;
  const dunes = createDunes();
  group.add(dunes.mesh);

  const discMat = new THREE.ShaderMaterial({
    uniforms: { uGold: { value: 0 }, uWave: { value: 0 }, uPulse: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP; varying vec3 vV;
      void main() { vP = position.xy; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGold, uWave, uPulse; varying vec2 vP; varying vec3 vV;
      void main() {
        float r = length(vP) / ${R.toFixed(2)};
        float streak = exp(-pow((vP.y - 1.15 + vP.x * 0.16) / 0.62, 2.0)) * 0.055 + exp(-pow((vP.y + 1.5) / 0.30, 2.0)) * 0.018;
        float lip = smoothstep(0.80, 1.0, r);
        vec3 glow = uGold < 0.5 ? mix(vec3(0.02, 0.10, 0.26), vec3(0.12, 0.10, 0.08), uGold * 2.0) : mix(vec3(0.12, 0.10, 0.08), vec3(0.30, 0.11, 0.006), uGold * 2.0 - 1.0);
        vec3 col = vec3(0.002, 0.004, 0.009) + vec3(0.42, 0.62, 0.95) * streak + glow * (lip * 0.34 + exp(-r * r * 9.0) * (0.35 + uPulse * 0.35));
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 96), discMat);
  disc.position.z = -0.03;
  plate.add(disc);

  // Each grain walks to the nearest still line of the plate, the way real sand does
  const sand = grains(
    40000, { uR: { value: R }, uMorph: { value: 0 } },
    /* glsl */ `
      uniform float uR, uMorph;
      float field(vec2 q) {
        // The still lines of a free plate: two crossed waves, traded against each other
        vec2 s = q / uR * 5.0;
        float one = cos(s.x) * cos(3.0 * s.y) - cos(3.0 * s.x) * cos(s.y);
        float two = cos(2.0 * s.x) * cos(3.0 * s.y) - cos(3.0 * s.x) * cos(2.0 * s.y);
        return mix(one, two, uMorph);
      }
    `,
    /* glsl */ `
      vec2 q = position.xy;
      float hold = smoothstep(0.05, 0.85, uGoal);
      for (int i = 0; i < 6; i++) {
        float e = 0.012;
        float f0 = field(q);
        vec2 g = vec2(field(q + vec2(e, 0.0)) - f0, field(q + vec2(0.0, e)) - f0) / e;
        vec2 stepv = f0 * g / (dot(g, g) + 0.35);
        float len = length(stepv);
        q -= stepv * min(1.0, 0.20 / max(len, 1e-4)) * 0.8;
      }
      float still = mix(0.18, 1.0, hold) ;
      vec2 wander = vec2(sin(uT * (0.5 + aRnd.x) + aRnd.y * 40.0), cos(uT * (0.4 + aRnd.z) + aRnd.w * 40.0));
      q = mix(position.xy, q, still) + wander * (0.012 + (1.0 - hold) * 0.11);
      q += (aRnd.xy - 0.5) * 0.045;
      float rad = length(q) / uR;
      float hop = 0.0;
      for (int k = 0; k < 5; k++) { float d = rad * 2.0 - uAges[k] * 1.5; hop += exp(-d * d * 26.0) * exp(-uAges[k] * 0.8); }
      p = vec3(q, 0.02 + hop * (0.10 + aRnd.z * 0.26) + (1.0 - hold) * aRnd.w * 0.05);
      size = 0.34 + aRnd.w * 0.46 + hop * 0.4;
      vec3 warm = mix(MOLTEN, CHAMPAGNE, aRnd.x * aRnd.x);
      vec3 cool = mix(SAPPHIRE, ICE, aRnd.x * 0.8);
      vColor = mix(cool, warm, smoothstep(aRnd.y * 0.5, aRnd.y * 0.5 + 0.5, uGold));
      vAlpha = (0.30 + aRnd.z * 0.42 + hop * 0.8) * (1.0 - smoothstep(0.96, 1.0, rad));
    `,
    (i, out) => {
      const a = hash(i) * TAU;
      const r = Math.sqrt(hash(i + 20000)) * R * 0.97;
      out.set(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
  );
  plate.add(sand.points);

  // The rim is the person's own rhythm: the last breaths of heart rate, wrapped around the plate
  const rim = glassTube(180, true, { comet: true, floor: 0.28, sharpness: 1.5 });
  plate.add(rim.group);
  const heart = glassPearl(0.1, tex, 9);
  heart.group.position.z = 0.16;
  plate.add(heart.group);
  let turn = 0;

  return {
    group, camera: { z: 7.3, y: 0.5 }, center: [0, 0], dust: 0,
    update: (_f, L, _w, aspect) => {
      dunes.light(L, aspect);
      lightGrains(sand.uniforms, L);
      sand.uniforms.uMorph.value = 0.5 + 0.5 * Math.sin(L.t * 0.05);
      turn += L.dt * 0.02;
      sand.points.rotation.z = turn;
      discMat.uniforms.uGold.value = L.gold;
      discMat.uniforms.uPulse.value = L.pulse;
      rim.shape(
        (u, o) => { const a = u * TAU; const r = R + 0.05; o.set(Math.cos(a) * r, Math.sin(a) * r, 0.04 + L.loopWave(u) * 0.20); },
        () => 0.13, () => 0.05
      );
      rim.light(L, { head: 0.9 });
      heart.light(L);
      group.position.y = 0.15 + (L.breath - 0.5) * 0.08;
    }
  };
}

interface Limb { a: THREE.Vector3; b: THREE.Vector3; ra: number; rb: number; pa: number; pb: number; tier: number }

function growTree(): { limbs: Limb[]; tips: THREE.Vector3[] } {
  const limbs: Limb[] = [];
  const tips: THREE.Vector3[] = [];
  let seed = 7;
  const next = () => hash(seed++);
  const reach = 5.6;
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, path: number, tier: number) => {
    let p = from.clone();
    let d = dir.clone();
    const parts = tier === 0 ? 5 : 3;
    let r = rad;
    let walked = path;
    for (let i = 0; i < parts; i++) {
      d.add(new THREE.Vector3((next() - 0.5) * 0.34, 0.10, (next() - 0.5) * 0.34)).normalize();
      const q = p.clone().addScaledVector(d, len / parts);
      const nr = r * (tier === 0 ? 0.92 : 0.86);
      limbs.push({ a: p, b: q, ra: r, rb: nr, pa: walked / reach, pb: (walked + len / parts) / reach, tier });
      walked += len / parts;
      p = q;
      r = nr;
    }
    if (tier >= 5) {
      tips.push(p);
      return;
    }
    const kids = tier === 0 ? 5 : tier < 3 ? 3 : 2;
    const spin = next() * TAU;
    const side = new THREE.Vector3(0, 0, 1).cross(d).normalize();
    if (side.lengthSq() < 0.1) side.set(1, 0, 0);
    for (let k = 0; k < kids; k++) {
      const out = side.clone().applyAxisAngle(d, spin + (k / kids) * TAU + next() * 0.5);
      const kd = d.clone().multiplyScalar(0.78).addScaledVector(out, tier === 0 ? 0.92 : 0.66 + next() * 0.24);
      kd.y = kd.y * 0.86 + 0.06;
      if (kd.y < 0.12) kd.y = 0.12;
      grow(p, kd.normalize(), len * (tier === 0 ? 1.03 : 0.75 + next() * 0.10), r * 0.70, walked, tier + 1);
    }
  };
  // The foot of the trunk widens into the ground, folded like an old tree's
  const FOOT = [[-2.34, 0.50], [-2.28, 0.39], [-2.18, 0.295], [-2.05, 0.235], [-1.88, 0.200], [-1.66, 0.182]];
  for (let i = 1; i < FOOT.length; i++) {
    limbs.push({ a: new THREE.Vector3(0, FOOT[i - 1][0], 0), b: new THREE.Vector3(0, FOOT[i][0], 0), ra: FOOT[i - 1][1], rb: FOOT[i][1], pa: 0, pb: 0, tier: 0 });
  }
  grow(new THREE.Vector3(0, -1.70, 0), new THREE.Vector3(0, 1, 0), 0.90, 0.18, 0, 0);
  return { limbs, tips };
}

/** II-B: a glass tree. Each beat sends light from the root to the leaves; each scale of the rhythm wakes a tier. */
export function buildTree(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const { limbs, tips } = growTree();
  const RAD = 14;
  const pos: number[] = [], nor: number[] = [], path: number[] = [], tier: number[] = [], idx: number[] = [];
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  for (const l of limbs) {
    t.subVectors(l.b, l.a).normalize();
    // Each piece starts a little inside the last one, so no joint shows
    if (l.b.y > -1.65) l.a = l.a.clone().addScaledVector(t, -l.ra * 0.45);
    n.set(0, 0, 1).cross(t);
    if (n.lengthSq() < 0.01) n.set(1, 0, 0);
    n.normalize();
    b.crossVectors(t, n);
    const base = pos.length / 3;
    for (let e = 0; e < 2; e++) {
      const c = e ? l.b : l.a, r = e ? l.rb : l.ra;
      const fold = c.y < -1.6 ? Math.max(0, r - 0.18) * 1.5 : 0;
      for (let j = 0; j <= RAD; j++) {
        const a = (j / RAD) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const nx = n.x * ca + b.x * sa, ny = n.y * ca + b.y * sa, nz = n.z * ca + b.z * sa;
        const rr = r + fold * (Math.cos(a * 5 + 0.7) * 0.5 + Math.cos(a * 3) * 0.22);
        pos.push(c.x + nx * rr, c.y + ny * rr, c.z + nz * rr);
        nor.push(nx, ny, nz);
        path.push(e ? l.pb : l.pa);
        tier.push(l.tier / 5);
      }
    }
    for (let j = 0; j < RAD; j++) idx.push(base + j, base + j + 1, base + j + RAD + 1, base + j + 1, base + j + RAD + 2, base + j + RAD + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aPath', new THREE.Float32BufferAttribute(path, 1));
  geo.setAttribute('aTier', new THREE.Float32BufferAttribute(tier, 1));
  geo.setIndex(idx);
  const SWAY = /* glsl */ `
    vec3 sway(vec3 q, float path) {
      float s = path * path;
      q.xz *= 1.0 + (uBreath - 0.5) * 0.16 * path;
      q.y += (uBreath - 0.5) * 0.16 * path;
      q.x += sin(uT * 0.42 + q.y * 0.8) * 0.07 * s;
      q.z += cos(uT * 0.36 + q.x * 0.7) * 0.06 * s;
      return q;
    }
  `;
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uBreath: { value: 0.5 }, uGold: { value: 0 }, uLit: { value: 0 }, uFade: { value: 1 },
    uAges: { value: [99, 99, 99, 99, 99] }
  };
  const barkMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uT, uBreath; attribute float aPath, aTier;
      varying vec3 vN, vV; varying float vPath, vTier, vY;
      ${SWAY}
      void main() {
        vY = position.y; vPath = aPath; vTier = aTier;
        vec4 mv = modelViewMatrix * vec4(sway(position, aPath), 1.0);
        vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGold, uLit, uFade; uniform float uAges[5];
      varying vec3 vN, vV; varying float vPath, vTier, vY;
      void main() {
        float nv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
        float rim = pow(1.0 - nv, 2.4);
        float spine = pow(nv, 5.0);
        vec3 R = reflect(-normalize(vV), normalize(vN));
        float strip = smoothstep(0.10, 0.0, abs(abs(R.x) - 0.72)) * smoothstep(-0.2, 0.3, R.z);
        float awake = smoothstep(vTier - 0.12, vTier + 0.10, uLit);
        float surge = 0.0;
        for (int k = 0; k < 5; k++) { float d = vPath - uAges[k] * 0.62; surge += exp(-d * d * 90.0) * exp(-uAges[k] * 0.35); }
        float g = smoothstep(0.0, 0.35, uGold * 1.4 - vPath * 0.95);
        vec3 deep = mix(vec3(0.004, 0.05, 0.17), vec3(0.26, 0.05, 0.001), g);
        vec3 body = mix(vec3(0.05, 0.34, 0.92), vec3(1.10, 0.34, 0.012), g);
        vec3 hot = mix(vec3(0.70, 0.96, 1.45), vec3(1.75, 1.12, 0.36), g);
        vec3 col = vec3(0.002, 0.004, 0.008) + vec3(0.30, 0.44, 0.66) * (rim * 0.40 + strip * 0.42);
        col += deep * nv * (0.35 + awake * 0.6) + body * spine * awake * 0.60 + hot * spine * surge * (0.25 + awake * 0.65) + body * rim * surge * 0.6;
        // The roots go down into the ground instead of stopping at it
        float buried = smoothstep(-2.14, -1.90, vY);
        if (buried < 0.02) discard;
        gl_FragColor = vec4(col * uFade * mix(0.30, 1.0, smoothstep(-2.36, -1.75, vY)), buried);
      }
    `,
    transparent: true
  });
  const tree = new THREE.Mesh(geo, barkMat);
  const crown = new THREE.Group();
  crown.add(tree);
  const leafCount = tips.length * 16;
  const leaves = grains(
    leafCount, { uLit: uniforms.uLit },
    `uniform float uLit;\n${SWAY}`,
    /* glsl */ `
      float path = clamp(length(position - vec3(0.0, -2.25, 0.0)) / 5.2, 0.0, 1.0);
      p = sway(position, path);
      float open = smoothstep(0.45, 1.0, uLit + aRnd.x * 0.12);
      p += (aRnd.xyz - 0.5) * (0.16 + open * 0.20 + uBreath * 0.08);
      float surge = 0.0;
      for (int k = 0; k < 5; k++) { float d = 0.92 - uAges[k] * 0.62 + aRnd.w * 0.12; surge += exp(-d * d * 60.0); }
      size = (0.50 + aRnd.w * 0.95) * (0.60 + open * 0.75) + surge * 0.55;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.y), mix(MOLTEN, CHAMPAGNE, aRnd.y), smoothstep(aRnd.z * 0.6, aRnd.z * 0.6 + 0.4, uGold));
      vAlpha = 0.12 + open * 0.52 + surge * 0.6;
    `,
    (i, out) => out.copy(tips[Math.floor(i / 16)])
  );
  crown.add(leaves.points);
  group.add(crown);

  const land = createLandscape({ water: false, horizon: horizonOf(-1.35, 0.32, 8.4), hills: 0.8, sun: true, lamp: { y: viewY(-2.05, -1.35, 0.32, 8.4), power: 0.8, wide: 0.5 } });
  group.add(land.mesh);
  const root = glassPearl(0.06, tex, 16);
  root.group.position.set(0, -1.82, -0.02);
  group.add(root.group);

  return {
    group, camera: { z: 8.4, y: -1.35, lookY: 0.32 }, center: [0, 0.2], dust: 0,
    update: (_f, L, _w, aspect) => {
      land.light(L, aspect, true);
      uniforms.uT.value = L.t;
      uniforms.uBreath.value = L.breath;
      uniforms.uGold.value = L.gold;
      uniforms.uLit.value = mix(0.24, 1.15, smoothstep(0.05, 0.85, L.goal));
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
      lightGrains(leaves.uniforms, L);
      leaves.uniforms.uLit = uniforms.uLit;
      crown.rotation.y = L.t * 0.05;
      root.light(L, Math.max(0.35, L.gold));
      group.position.y = 0.25;
    }
  };
}

