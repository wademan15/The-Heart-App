/** Chamber II, The Cymatic Loom: the living pattern in the time between beats, neither rigid nor scattered. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCrystalBeadMaterial, createSmokedGlassTubeMaterial } from '../horizonGlassShaders.ts';
import {
  TAU, clamp, glassPearl, glassRing, glassTube, goldTint, grains, hairline, hash, lightGrains, mix, smoothstep,
  type GlassTextures, type Living
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

/** II-A: sand on a black glass plate. It gathers into a figure only when the rhythm holds together. */
export function buildSandPlate(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const plate = new THREE.Group();
  plate.rotation.x = -0.86;
  group.add(plate);
  const R = 2.55;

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
        vec3 glow = mix(vec3(0.02, 0.10, 0.26), vec3(0.30, 0.11, 0.006), uGold);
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
    15000, { uR: { value: R }, uMorph: { value: 0 } },
    /* glsl */ `
      uniform float uR, uMorph;
      float field(vec2 q) {
        float r = length(q) / uR;
        float a = atan(q.y, q.x);
        float one = cos(6.0 * a) * sin(r * 7.4) * r + cos(r * 13.2) * 0.72;
        float two = cos(8.0 * a) * sin(r * 9.6 + 0.6) * r + cos(12.0 * a) * r * r * 0.32 + cos(r * 10.4 + 0.8) * 0.70;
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
      size = 0.26 + aRnd.w * 0.42 + hop * 0.5;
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
    group, camera: { z: 9.4, y: 0.35 }, center: [0, 0], beatReach: 0,
    update: (_f, L) => {
      lightGrains(sand.uniforms, L);
      sand.uniforms.uMorph.value = 0.5 + 0.5 * Math.sin(L.t * 0.05);
      turn += L.dt * 0.02;
      sand.points.rotation.z = turn;
      discMat.uniforms.uGold.value = L.gold;
      discMat.uniforms.uPulse.value = L.pulse;
      rim.shape(
        (u, o) => { const a = u * TAU; const r = R + 0.16; o.set(Math.cos(a) * r, Math.sin(a) * r, 0.05 + L.loopWave(u) * 0.26); },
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
      grow(p, kd.normalize(), len * (tier === 0 ? 0.74 : 0.75 + next() * 0.10), r * 0.70, walked, tier + 1);
    }
  };
  grow(new THREE.Vector3(0, -2.25, 0), new THREE.Vector3(0, 1, 0), 1.35, 0.17, 0, 0);
  return { limbs, tips };
}

/** II-B: a glass tree. Each beat sends light from the root to the leaves; each scale of the rhythm wakes a tier. */
export function buildTree(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const { limbs, tips } = growTree();
  const RAD = 7;
  const pos: number[] = [], nor: number[] = [], path: number[] = [], tier: number[] = [], idx: number[] = [];
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  for (const l of limbs) {
    t.subVectors(l.b, l.a).normalize();
    n.set(0, 0, 1).cross(t);
    if (n.lengthSq() < 0.01) n.set(1, 0, 0);
    n.normalize();
    b.crossVectors(t, n);
    const base = pos.length / 3;
    for (let e = 0; e < 2; e++) {
      const c = e ? l.b : l.a, r = e ? l.rb : l.ra;
      for (let j = 0; j <= RAD; j++) {
        const a = (j / RAD) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const nx = n.x * ca + b.x * sa, ny = n.y * ca + b.y * sa, nz = n.z * ca + b.z * sa;
        pos.push(c.x + nx * r, c.y + ny * r, c.z + nz * r);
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
      varying vec3 vN, vV; varying float vPath, vTier;
      ${SWAY}
      void main() {
        vPath = aPath; vTier = aTier;
        vec4 mv = modelViewMatrix * vec4(sway(position, aPath), 1.0);
        vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGold, uLit, uFade; uniform float uAges[5];
      varying vec3 vN, vV; varying float vPath, vTier;
      void main() {
        float nv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
        float rim = pow(1.0 - nv, 2.4);
        float spine = pow(nv, 5.0);
        vec3 R = reflect(-normalize(vV), normalize(vN));
        float strip = smoothstep(0.10, 0.0, abs(abs(R.x) - 0.72)) * smoothstep(-0.2, 0.3, R.z);
        float awake = smoothstep(vTier - 0.12, vTier + 0.10, uLit);
        float surge = 0.0;
        for (int k = 0; k < 5; k++) { float d = vPath - uAges[k] * 0.62; surge += exp(-d * d * 90.0) * exp(-uAges[k] * 0.35); }
        float g = clamp(uGold * (1.25 - vTier * 0.35), 0.0, 1.0);
        vec3 deep = mix(vec3(0.004, 0.05, 0.17), vec3(0.26, 0.05, 0.001), g);
        vec3 body = mix(vec3(0.05, 0.34, 0.92), vec3(1.10, 0.34, 0.012), g);
        vec3 hot = mix(vec3(0.70, 0.96, 1.45), vec3(1.75, 1.12, 0.36), g);
        vec3 col = vec3(0.002, 0.004, 0.008) + vec3(0.30, 0.44, 0.66) * (rim * 0.40 + strip * 0.42);
        col += deep * nv * (0.35 + awake * 0.6) + body * spine * awake * 0.60 + hot * spine * surge * (0.35 + awake * 1.0) + body * rim * surge * 0.6;
        gl_FragColor = vec4(col * uFade, 1.0);
      }
    `,
    transparent: false
  });
  const tree = new THREE.Mesh(geo, barkMat);
  const crown = new THREE.Group();
  crown.add(tree);
  const leafCount = tips.length * 9;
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
      size = (0.35 + aRnd.w * 0.75) * (0.55 + open * 0.75) + surge * 0.55;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.y), mix(MOLTEN, CHAMPAGNE, aRnd.y), smoothstep(aRnd.z * 0.6, aRnd.z * 0.6 + 0.4, uGold));
      vAlpha = 0.12 + open * 0.52 + surge * 0.6;
    `,
    (i, out) => out.copy(tips[Math.floor(i / 9)])
  );
  crown.add(leaves.points);
  group.add(crown);

  const rings = [0.5, 0.9, 1.4, 2.0, 2.7].map((r, i) => {
    const h = hairline(r, 0.3 - i * 0.05);
    h.rotation.x = -Math.PI / 2;
    h.position.y = -2.27;
    group.add(h);
    return h;
  });
  const root = glassPearl(0.13, tex, 11);
  root.group.position.set(0, -2.2, 0.1);
  group.add(root.group);

  return {
    group, camera: { z: 8.6, y: 0.5 }, center: [0, 0.2], beatReach: 0,
    update: (_f, L) => {
      uniforms.uT.value = L.t;
      uniforms.uBreath.value = L.breath;
      uniforms.uGold.value = L.gold;
      uniforms.uLit.value = mix(0.24, 1.15, smoothstep(0.05, 0.85, L.goal));
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
      lightGrains(leaves.uniforms, L);
      leaves.uniforms.uLit = uniforms.uLit;
      crown.rotation.y = L.t * 0.05;
      root.light(L, Math.max(0.35, L.gold));
      rings.forEach((r, i) => {
        goldTint(r.material.color, L.gold);
        const d = [0.5, 0.9, 1.4, 2.0, 2.7][i] - L.beatAges[0] * 2.2;
        r.material.opacity = 0.05 + Math.exp(-d * d * 7) * 0.4;
      });
      group.position.y = 0.25;
    }
  };
}

/** II-C: the path the heart itself draws, each moment plotted against the moments before it. */
export function buildHeartOrbit(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);
  const path = glassTube(230, false, { fadeEnds: true, radial: 22 });
  spin.add(path.group);
  const LINES = 7, PTS = 150;
  const ghosts = Array.from({ length: LINES }, (_, g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30);
    const mat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(geo, mat);
    spin.add(line);
    return { geo, mat, scale: 1 + (g - 3) * 0.11 || 1.02 };
  });
  const now = glassPearl(0.15, tex, 9);
  spin.add(now.group);
  const LAG = 0.25 / 2.6;
  const S = 1.95;
  const at = (L: Living, u: number, o: THREE.Vector3) => {
    const s = mix(LAG * 2, 1, u);
    o.set(L.wave(s) * S, L.wave(s - LAG) * S * 0.92, L.wave(s - LAG * 2) * S * 0.8);
  };
  const v = new THREE.Vector3();
  return {
    group, camera: { z: 9.6 }, center: [0, 0], beatReach: 3.0,
    update: (_f, L) => {
      spin.rotation.y = -0.55 + Math.sin(L.t * 0.09) * 0.7;
      spin.rotation.x = 0.22 + Math.sin(L.t * 0.07) * 0.12;
      const r = 0.15 + L.breath * 0.035;
      path.shape((u, o) => at(L, u, o), (u) => r * (0.18 + 0.82 * smoothstep(0, 0.7, u)), (u) => r * 0.46 * (0.2 + 0.8 * smoothstep(0, 0.7, u)));
      path.light(L, { hdr: 1.35 });
      ghosts.forEach((g, gi) => {
        const attr = g.geo.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < PTS; i++) {
          at(L, i / (PTS - 1), v);
          arr[i * 3] = v.x * g.scale;
          arr[i * 3 + 1] = v.y * g.scale;
          arr[i * 3 + 2] = v.z * g.scale;
        }
        attr.needsUpdate = true;
        goldTint(g.mat.color, gi % 2 ? L.gold : L.gold * 0.4);
        g.mat.opacity = 0.05 + L.gold * 0.12;
      });
      at(L, 1, v);
      now.group.position.copy(v);
      now.light(L);
      group.position.y = 0.2;
    }
  };
}

/** II-D: an eye of five glass rings, each one the same heartbeat seen at a slower scale. */
export function buildIris(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const radii = [0.98, 1.36, 1.75, 2.15, 2.56];
  const spread = [0.006, 0.02, 0.045, 0.085, 0.14];
  const rings = radii.map(() => {
    const t = glassTube(170, true, { comet: true, floor: 0.34, sharpness: 1.3, radial: 18 });
    group.add(t.group);
    return t;
  });
  const fibres = grains(
    5200, {}, '',
    /* glsl */ `
      float a = aRnd.x * 6.28318;
      float pupil = 0.40 + (1.0 - uBreath) * 0.13;
      float k = pow(aRnd.y, 0.8);
      float strand = floor(aRnd.x * 96.0);
      a = strand / 96.0 * 6.28318 + (aRnd.z - 0.5) * 0.028 + sin(k * 6.0 + strand) * 0.035 + uT * 0.015;
      float r = mix(pupil, 0.84, k);
      p = vec3(cos(a) * r, sin(a) * r, 0.10 - k * 0.12);
      float surge = 0.0;
      for (int j = 0; j < 5; j++) { float d = k - uAges[j] * 1.4; surge += exp(-d * d * 22.0); }
      size = 0.20 + aRnd.w * 0.24;
      vColor = mix(mix(SAPPHIRE, ICE, k * 0.6), mix(CHAMPAGNE, MOLTEN, k), uGold);
      vAlpha = 0.34 + 0.4 * fract(strand * 0.618) + surge * 0.55;
    `
  );
  group.add(fibres.points);
  const pupilMat = createCrystalBeadMaterial(0x38bdf8, 0.5);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.42, 48, 32), pupilMat);
  pupil.renderOrder = 2;
  group.add(pupil);
  const spark = glassPearl(0.055, tex, 16);
  spark.group.position.z = 0.44;
  group.add(spark.group);
  return {
    group, camera: { z: 9.0 }, center: [0, 0.15], beatReach: 0,
    update: (f, L) => {
      lightGrains(fibres.uniforms, L);
      const loose = 1 - smoothstep(0.2, 0.9, L.goal);
      rings.forEach((t, k) => {
        const w = spread[k];
        const coarse = (u: number) => (L.loopWave(u - w) + L.loopWave(u - w * 0.5) + L.loopWave(u) + L.loopWave(u + w * 0.5) + L.loopWave(u + w)) / 5;
        const lit = smoothstep(0.25, 0.95, f.mdeScales?.[k] ?? 0.6) * (0.35 + 0.65 * smoothstep(k * 0.13, k * 0.13 + 0.3, L.goal));
        const wob = loose * (0.16 + k * 0.03);
        t.group.rotation.x = Math.sin(L.t * 0.31 + k * 1.3) * wob;
        t.group.rotation.y = Math.cos(L.t * 0.27 + k * 1.9) * wob;
        const br = 1 + (L.breath - 0.5) * 0.045 * (k + 1) * 0.5;
        t.shape(
          (u, o) => { const a = u * TAU + k * 0.5; const r = radii[k] * br + coarse(u) * 0.13; o.set(Math.cos(a) * r, Math.sin(a) * r, 0); },
          () => 0.125, () => 0.052
        );
        t.light(L, { hdr: 0.26 + lit * 0.85, head: L.t * 0.03 * (k % 2 ? 1 : -1) + k * 0.21, gold: L.gold * (k % 2 ? 0.95 : 1) });
      });
      pupil.scale.setScalar(0.94 + (1 - L.breath) * 0.26);
      goldTint(pupilMat.uniforms.uAccent.value, L.gold);
      spark.light(L);
      group.position.y = 0.2;
    }
  };
}

/** II-E: a bead on a glass thread between ice and storm. It rests in the golden gate when the heart is neither. */
export function buildEdge(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  // Too rigid: every beat the same distance from the last, a crystal that cannot move
  const beads: THREE.BufferGeometry[] = [], rods: THREE.BufferGeometry[] = [];
  const PITCH = 0.62;
  const ball = new THREE.SphereGeometry(0.075, 18, 14);
  const rod = (axis: 0 | 1 | 2) => {
    const g = new THREE.CylinderGeometry(0.012, 0.012, PITCH, 6, 1, true);
    if (axis === 0) g.rotateZ(Math.PI / 2);
    if (axis === 2) g.rotateX(Math.PI / 2);
    return g;
  };
  const NX = 5, NY = 5, NZ = 3;
  for (let ix = 0; ix < NX; ix++) for (let iy = 0; iy < NY; iy++) for (let iz = 0; iz < NZ; iz++) {
    const at = [-ix * PITCH, (iy - (NY - 1) / 2) * PITCH, (iz - (NZ - 1) / 2) * PITCH];
    beads.push(ball.clone().translate(at[0], at[1], at[2]));
    if (ix < NX - 1) rods.push(rod(0).translate(at[0] - PITCH / 2, at[1], at[2]));
    if (iy < NY - 1) rods.push(rod(1).translate(at[0], at[1] + PITCH / 2, at[2]));
    if (iz < NZ - 1) rods.push(rod(2).translate(at[0], at[1], at[2] + PITCH / 2));
  }
  const ice = new THREE.Group();
  const beadMesh = new THREE.Mesh(mergeGeometries(beads), createCrystalBeadMaterial(0x38bdf8, 0.9));
  beadMesh.renderOrder = 2;
  const rodMesh = new THREE.Mesh(mergeGeometries(rods), createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x4aa8ff), causticStrength: 0.7, baseAlpha: 0.10, rimBoost: 1.2, stripBoost: 1.0
  }));
  rodMesh.renderOrder = 1;
  ice.add(beadMesh, rodMesh);
  ice.position.set(-2.75, 0, -0.4);
  ice.rotation.set(0.12, 0.42, 0);
  group.add(ice);
  const storm = Array.from({ length: 9 }, () => {
    const t = glassTube(64, false, { radial: 9, fadeEnds: true });
    group.add(t.group);
    return t;
  });
  const thread = glassTube(150, false, { fadeEnds: true });
  group.add(thread.group);
  const gate = glassRing(1.42, 0.24, { bands: true, floor: 0.22, sharpness: 1.4 });
  const inner = glassRing(1.02, 0.07, { floor: 0.5, sharpness: 1 });
  group.add(gate.group, inner.group);
  const bead = glassPearl(0.2, tex, 9);
  group.add(bead.group);
  let x = 0;
  return {
    group, camera: { z: 9.8 }, center: [0, 0.2], beatReach: 0,
    update: (f, L) => {
      const lean = clamp((1 - f.alphaT) / 0.5, -1, 1);
      const off = (Math.abs(lean) < 0.12 ? (f.pip > 50 ? 0.6 : -0.35) : Math.sign(lean) * (0.3 + Math.abs(lean) * 0.7));
      const target = off * (1 - smoothstep(0.1, 0.8, L.goal)) * 3.1;
      x = L.reset ? target : x + (target - x) * (1 - Math.exp(-L.dt * 0.8));
      const yAt = (px: number) => {
        const wild = smoothstep(0.8, 4.4, px);
        return L.wave(clamp((px + 5.4) / 10.8, 0, 1)) * (0.10 + smoothstep(-4.5, 0, px) * 0.34) + wild * Math.sin(px * 5 + L.t * 0.9) * 0.22;
      };
      thread.shape((u, o) => { const px = -5.4 + u * 10.8; o.set(px, yAt(px), 0); }, () => 0.085, () => 0.036);
      thread.light(L, { hdr: 1.3 });
      storm.forEach((t, i) => {
        const base = (i - 4) * 0.42;
        t.shape(
          (u, o) => {
            const px = 2.4 + u * 3.6;
            const amp = smoothstep(0, 0.6, u) * (0.5 + L.breath * 0.14);
            o.set(px, base * smoothstep(0, 0.5, u) + amp * (Math.sin(px * 2.7 + i * 2.1 + L.t * 0.5) * 0.5 + Math.sin(px * 6.1 - i + L.t * 0.7) * 0.28), Math.cos(px * 3.1 + i * 1.7 + L.t * 0.4) * amp * 0.8);
          },
          (u) => 0.012 + 0.055 * Math.sin(Math.PI * u), (u) => 0.006 + 0.022 * Math.sin(Math.PI * u)
        );
        t.light(L, { gold: 0, hdr: 0.75, reward: 0 });
      });
      const br = 1 + (L.breath - 0.5) * 0.08;
      gate.group.scale.setScalar(br);
      inner.group.scale.setScalar(br * (1 + L.pulse * 0.03));
      gate.light(L, { head: L.t * 0.03 });
      inner.light(L, { head: -L.t * 0.05, hdr: 0.8 });
      bead.group.position.set(x, yAt(x), 0.12);
      bead.light(L);
      group.position.y = 0.2;
    }
  };
}
