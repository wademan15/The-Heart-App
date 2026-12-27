/** Chamber IV, The Harmonic Mind Sphere: feeling the heart from the inside. */

import * as THREE from 'three';
import { createPhasePearlMaterial, createSmokedGlassTubeMaterial } from '../horizonGlassShaders.ts';
import {
  TAU, clamp, glassPearl, goldTint, grains, hash, lightGrains, mix, smoothstep, type GlassTextures
} from '../livingGlassKit.ts';
import { createLandscape } from './landscape.ts';
import type { GlassScene } from './sceneTypes.ts';

const NOISE = /* glsl */ `
  float h31(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float smoke(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.1) * 0.29 + vnoise(p * 4.3 + 7.7) * 0.16; }
`;

/** Liquid light turning slowly inside a sphere of glass. */
function liquidOrb(radius: number) {
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uBreath: { value: 0.5 }, uGoal: { value: 0 }
  };
  const vertexShader = /* glsl */ `
    varying vec3 vN, vV, vP;
    void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }
  `;
  const liquid = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.95, 64, 48),
    new THREE.ShaderMaterial({
      uniforms, vertexShader,
      fragmentShader: /* glsl */ `
        uniform float uT, uGold, uPulse, uBreath, uGoal; varying vec3 vN, vV, vP;
        ${NOISE}
        void main() {
          vec3 d = -normalize(vV); vec3 N = normalize(vN);
          float nv = clamp(dot(N, normalize(vV)), 0.0, 1.0);
          vec3 q = vP / ${radius.toFixed(2)};
          float acc = 0.0, vein = 0.0;
          for (int i = 0; i < 5; i++) {
            vec3 s = q * (1.0 - float(i) * 0.17) * 1.9;
            float w = smoke(s + vec3(0.0, uT * 0.05, uT * 0.03));
            float m = smoke(s * 1.25 + w * 2.3 + vec3(uT * 0.04, 0.0, float(i) * 0.6));
            float ridge = 1.0 - abs(m * 2.0 - 1.0);
            vein += pow(ridge, 11.0 - uGoal * 3.0) * (0.34 - float(i) * 0.05);
            acc += m * 0.2;
          }
          float centre = pow(nv, 3.0);
          vec3 deep = mix(vec3(0.002, 0.016, 0.060), vec3(0.070, 0.016, 0.001), uGold);
          vec3 body = mix(vec3(0.02, 0.22, 0.75), vec3(0.90, 0.27, 0.010), uGold);
          vec3 hot = mix(vec3(0.55, 0.92, 1.45), vec3(1.70, 1.05, 0.32), uGold);
          vec3 col = deep * (0.4 + acc) + body * vein * (0.50 + uBreath * 0.35) + hot * vein * vein * 0.75;
          col += body * centre * (0.05 + uPulse * 0.16);
          // One soft window of light, high on the left, as on a blown glass ball
          vec3 H = normalize(vec3(-0.46, 0.66, 0.60));
          float lamp = pow(clamp(dot(N, H), 0.0, 1.0), 26.0);
          col = col * smoothstep(0.0, 0.35, nv) * (0.72 + 0.28 * nv) + vec3(0.62, 0.78, 1.0) * lamp * 0.34;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    })
  );
  liquid.renderOrder = 0;
  const geo = new THREE.SphereGeometry(radius, 72, 54);
  const front = createSmokedGlassTubeMaterial({ causticTint: new THREE.Color(0x0c6cb8), causticStrength: 0.6, baseAlpha: 0.02, rimBoost: 1.35, stripBoost: 0 });
  const shell = new THREE.Mesh(geo, front);
  shell.renderOrder = 6;
  const group = new THREE.Group();
  group.add(liquid, shell);
  return { group, uniforms, front };
}

/** IV-A: tap when you feel your beat. Every true one leaves a small golden moon. */
export function buildMindSphere(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const orb = liquidOrb(1.62);
  group.add(orb.group);
  const land = createLandscape({ water: true, horizon: -0.42, sunX: 1.05, hills: 0.9 });
  group.add(land.mesh);
  const orbit = new THREE.Group();
  group.add(orbit);
  const beadGeo = new THREE.SphereGeometry(0.085, 24, 18);
  const beads = Array.from({ length: 18 }, () => {
    const mat = createPhasePearlMaterial(true, true);
    const m = new THREE.Mesh(beadGeo, mat);
    m.renderOrder = 7;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(0.72);
    m.add(halo);
    m.visible = false;
    orbit.add(m);
    return { m, mat, halo };
  });
  return {
    group, camera: { z: 8.2, y: 0.1 }, center: [0, 0.2], dust: 0.5,
    update: (f, L, _w, aspect) => {
      land.light(L, aspect);
      // With the eyes-closed trainer on, nothing on screen may give the beat away
      const pulse = f.blindFeelMode ? 0 : L.pulse;
      orb.uniforms.uT.value = L.t;
      orb.uniforms.uGold.value = clamp(L.gold + f.interoArcFlash * 0.45, 0, 1);
      orb.uniforms.uGoal.value = L.goal;
      orb.uniforms.uPulse.value = pulse + f.interoArcFlash * 0.8;
      orb.uniforms.uBreath.value = L.breath;
      orb.front.uniforms.uPulse.value = pulse;
      orb.front.uniforms.uGoldMix.value = 0.05 + L.gold * 0.5 + f.interoArcFlash * 0.3;
      orb.group.scale.setScalar(1 + (L.breath - 0.5) * 0.05 + pulse * 0.012);
      orb.group.rotation.y = L.t * 0.04;
      const now = f.clockSec ?? f.nowSec;
      const stars = f.interoStars;
      beads.forEach((b, i) => {
        const s = stars[stars.length - 1 - i];
        b.m.visible = Boolean(s);
        if (!s) return;
        const born = smoothstep(0, 1.2, now - s.birthTime);
        // Each keeps a tilted path of its own, like small moons
        const own = hash(s.birthTime * 3.7), a = own * TAU + L.t * (0.05 + hash(s.birthTime * 5.1) * 0.06);
        const r = mix(1.4, 2.05 + hash(s.birthTime * 7.3) * 0.75, born);
        const lean = 0.22 + (hash(s.birthTime * 9.9) - 0.5) * 0.9, up = Math.sin(a) * r;
        b.m.position.set(Math.cos(a) * r, up * Math.sin(lean), up * Math.cos(lean));
        b.m.scale.setScalar((0.6 + s.accuracy * 0.6) * (0.4 + born * 0.6));
        b.mat.uniforms.uGoldBlend.value = s.accuracy;
        b.halo.material.opacity = 0.16 + s.accuracy * 0.30;
        goldTint(b.halo.material.color, s.accuracy);
      });
      group.position.y = 0.2;
    }
  };
}

function petalGeometry(length: number, width: number, cup: number): THREE.BufferGeometry {
  const U = 26, V = 14;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= U; i++) {
    const u = i / U;
    const w = width * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.85) * (1 - u * 0.1);
    for (let j = 0; j <= V; j++) {
      const s = (j / V) * 2 - 1;
      pos.push(s * w, u * length, cup * (s * s * w * 1.5) + Math.sin(u * Math.PI * 0.9) * -0.16 * length + u * u * 0.30 * length);
      uv.push(u, j / V);
    }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
    const a = i * (V + 1) + j, b = a + V + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** IV-E: a glass lotus. Each circle of petals opens as the heart's reserve fills. */
export function buildLotus(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const flower = new THREE.Group();
  flower.rotation.x = -0.92;
  group.add(flower);
  const TIERS = [5, 8, 8, 13, 13];
  const tiers = TIERS.map((count, k) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uGold: { value: 0 }, uLit: { value: 0 }, uPulse: { value: 0 }, uAges: { value: [99, 99, 99, 99, 99] } },
      vertexShader: `varying vec3 vN, vV; varying vec2 vUv; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform float uGold, uLit, uPulse; uniform float uAges[5]; varying vec3 vN, vV; varying vec2 vUv;
        void main() {
          vec3 V = normalize(vV); vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float rim = pow(1.0 - nv, 3.0);
          float edge = pow(abs(vUv.y * 2.0 - 1.0), 9.0) + pow(vUv.x, 24.0);
          vec3 R = reflect(-V, N);
          float strip = smoothstep(0.12, 0.0, abs(R.y - 0.62)) * smoothstep(0.9, 0.4, abs(R.x)) + smoothstep(0.10, 0.0, abs(R.x + 0.66)) * smoothstep(0.9, 0.3, abs(R.y));
          float s = abs(vUv.y * 2.0 - 1.0);
          float vein = pow(0.5 + 0.5 * cos((s * 7.0 - vUv.x * 2.6) * 6.28318), 10.0) * (1.0 - vUv.x * 0.5) * (1.0 - s * 0.6);
          float mid = exp(-s * s * 90.0) * (1.0 - vUv.x * 0.7);
          float surge = 0.0;
          float along = vUv.x * 0.5 + ${(k * 0.24).toFixed(2)};
          for (int i = 0; i < 5; i++) { float d = along - uAges[i] * 0.95; surge += exp(-d * d * 26.0) * exp(-uAges[i] * 0.4); }
          vec3 body = mix(vec3(0.03, 0.24, 0.78), vec3(1.00, 0.30, 0.010), uGold);
          vec3 hot = mix(vec3(0.62, 0.95, 1.45), vec3(1.75, 1.10, 0.34), uGold);
          float root = exp(-vUv.x * 3.4);
          vec3 col = vec3(0.002, 0.005, 0.011) + vec3(0.40, 0.58, 0.86) * (rim * 0.20 + strip * 0.30);
          col += body * (root * 0.46 + vein * 0.24 + mid * 0.40 + edge * 0.40) * (0.10 + uLit * 0.80) + hot * (edge * 0.30 + mid * 0.5) * (uLit * 0.45 + surge * 0.6 * uLit) + body * surge * 0.10 * uLit;
          gl_FragColor = vec4(col * (1.0 + uLit * 0.35), clamp(0.26 + rim * 0.4 + strip * 0.3 + edge * 0.5 + (root + mid) * 0.3 * uLit, 0.0, 0.96));
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide
    });
    const geo = petalGeometry(1.15 + k * 0.40, 0.36 + k * 0.045, 0.75);
    const petals = Array.from({ length: count }, (_, i) => {
      const turn = new THREE.Group();
      turn.rotation.z = (i / count) * TAU + k * 0.38;
      const hinge = new THREE.Group();
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 3 + (5 - k);
      hinge.position.y = 0.10 + k * 0.05;
      hinge.add(m);
      turn.add(hinge);
      flower.add(turn);
      return hinge;
    });
    return { mat, petals, sway: hash(k + 3) * TAU };
  });
  const seed = glassPearl(0.24, tex, 9);
  seed.group.position.z = 0.35;
  flower.add(seed.group);
  const pollen = grains(
    420, {}, '',
    /* glsl */ `
      float life = fract(aRnd.x + uT * (0.025 + aRnd.y * 0.02));
      float a = aRnd.z * 6.28318 + life * 1.6;
      float r = 0.15 + life * (0.7 + aRnd.w * 1.6);
      p = vec3(cos(a) * r, sin(a) * r, 0.35 + life * 2.3);
      size = 0.3 + aRnd.w * 0.5;
      vColor = mix(ICE, CHAMPAGNE, uGold);
      vAlpha = sin(life * 3.14159) * (0.10 + uGold * 0.55);
    `
  );
  flower.add(pollen.points);
  const pond = createLandscape({ water: true, horizon: 0.44, sunX: 0 });
  group.add(pond.mesh);
  return {
    group, camera: { z: 9.2 }, center: [0, 0.1], dust: 0.4,
    update: (f, L, _w, aspect) => {
      pond.light(L, aspect);
      const reserve = clamp(f.neuroCap, 0, 1);
      flower.rotation.z = L.t * 0.03;
      tiers.forEach((t, k) => {
        const open = smoothstep(k * 0.15, k * 0.15 + 0.42, mix(L.goal, reserve, 0.4) * 1.05);
        // 0 lies flat and open, 1.45 stands closed around the seed
        const tilt = mix(1.42 - k * 0.05, 1.02 - k * 0.235, open) - (L.breath - 0.5) * 0.13;
        t.petals.forEach((h, i) => { h.rotation.x = tilt + Math.sin(L.t * 0.35 + i * 1.9 + t.sway) * 0.02; });
        t.mat.uniforms.uGold.value = L.gold;
        t.mat.uniforms.uLit.value = 0.16 + open * 0.84;
        t.mat.uniforms.uPulse.value = L.pulse;
        for (let i = 0; i < 5; i++) t.mat.uniforms.uAges.value[i] = L.beatAges[i];
      });
      seed.light(L, Math.max(0.3, L.gold));
      lightGrains(pollen.uniforms, L);
      group.position.y = -0.55;
    }
  };
}
