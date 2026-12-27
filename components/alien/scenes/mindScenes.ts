/** Chamber IV, The Harmonic Mind Sphere: feeling the heart from the inside. */

import * as THREE from 'three';
import {
  TAU, clamp, fullView, glassPearl, grains, hash, lightGrains, mix, smoothstep, type GlassTextures
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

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
  const TIERS = [5, 5, 8, 8, 13];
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
          float mid = exp(-s * s * 90.0) * (1.0 - vUv.x * 0.7);
          float surge = 0.0;
          float along = vUv.x * 0.5 + ${(k * 0.24).toFixed(2)};
          for (int i = 0; i < 5; i++) { float d = along - uAges[i] * 0.95; surge += exp(-d * d * 26.0) * exp(-uAges[i] * 0.4); }
          vec3 body = mix(vec3(0.03, 0.24, 0.78), vec3(1.00, 0.30, 0.010), uGold);
          vec3 hot = mix(vec3(0.62, 0.95, 1.45), vec3(1.75, 1.10, 0.34), uGold);
          float root = exp(-vUv.x * 3.4);
          vec3 col = vec3(0.002, 0.005, 0.011) + vec3(0.40, 0.58, 0.86) * (rim * 0.20 + strip * 0.30);
          col += body * (root * 0.70 + mid * 0.22 + (1.0 - vUv.x) * 0.16 + edge * 0.26) * (0.10 + uLit * 0.80) + hot * (edge * 0.30 + mid * 0.5) * (uLit * 0.45 + surge * 0.6 * uLit) + body * surge * 0.10 * uLit;
          gl_FragColor = vec4(col * (1.0 + uLit * 0.35), clamp(0.20 + rim * 0.4 + strip * 0.3 + edge * 0.26 + (root + mid) * 0.3 * uLit, 0.0, 0.96));
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide
    });
    const geo = petalGeometry(1.15 + k * 0.40, 0.46 + k * 0.060, 0.75);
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
  const seed = glassPearl(0.24, tex, 14);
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
  // Black water seen from above, with the plant's own leaves lying on it
  const pond = fullView(
    {}, /* glsl */ `
      const vec2 FOOT = vec2(0.0, -0.20);
      // One leaf: how far inside it we are, the way round it, and how far out from its middle
      vec3 leaf(vec2 w, vec2 at, float size, float turn) {
        vec2 d = w - at - 0.012 * vec2(sin(uT * 0.21 + turn), cos(uT * 0.17 + turn * 2.0));
        float r = length(d) / size, a = atan(d.y, d.x) - turn;
        a = mod(a + 3.14159, 6.28318) - 3.14159;
        float cut = smoothstep(0.0, 0.03, abs(a) - 0.20 * smoothstep(0.02, 0.5, r));
        return vec3(smoothstep(1.0, 0.985, r * (1.0 + 0.025 * sin(a * 2.0 + turn) + 0.012 * sin(a * 5.0 + turn * 3.0))) * cut, a, r);
      }
    `,
    /* glsl */ `
      vec2 w = (q - FOOT) * vec2(1.0, 1.55);
      float d = length(w);
      vec3 light = kindle(vec3(0.05, 0.25, 0.72), vec3(1.10, 0.48, 0.10), smoothstep(0.25, 0.75, uGold));
      float open = 0.25 + uGoal * 0.75;
      float a = noise(vec3(w * vec2(3.0, 4.5), uT * 0.12)) - 0.5, b = noise(vec3(w * vec2(9.0, 15.0), uT * 0.22)) - 0.5;
      float beat = 0.0;
      for (int i = 0; i < 5; i++) { float k = d + a * 0.16 - uAges[i] * 0.42; beat += exp(-k * k * 60.0) * exp(-uAges[i] * 0.8); }
      col = vec3(0.0006, 0.0024, 0.0060) + light * exp(-d * 2.6) * (0.04 + 0.34 * smoothstep(0.0, 0.42, a + b * 0.8 + beat * 0.16)) * open * (0.85 + uBreath * 0.3);
      vec2 at[9];
      at[0] = vec2(-0.86, 0.42); at[1] = vec2(-1.36, -0.12); at[2] = vec2(-0.72, -0.62); at[3] = vec2(0.80, -0.70); at[4] = vec2(1.24, -0.16);
      at[5] = vec2(0.92, 0.62); at[6] = vec2(-1.52, 0.98); at[7] = vec2(1.62, 1.18); at[8] = vec2(-0.30, 1.32);
      for (int i = 0; i < 9; i++) {
        float fi = float(i);
        float size = 0.30 + 0.15 * h21(vec2(fi, 3.0));
        vec3 l = leaf(w, at[i], size, fi * 2.4);
        // A little of the water's edge climbs the rim, and the shadow of the leaf lies under it
        col *= 1.0 - 0.6 * smoothstep(1.16, 0.96, length(w - at[i] - vec2(0.02, -0.03)) / size) * (1.0 - l.x);
        float vein = pow(0.5 + 0.5 * cos(l.y * 15.0), 24.0) * smoothstep(0.05, 0.3, l.z) * smoothstep(1.0, 0.8, l.z);
        float near = exp(-length(w - at[i] * 0.86) * 1.0) * exp(-length(at[i]) * 0.55);
        float facing = 0.5 + 0.5 * dot(normalize(w - at[i] + 1e-4), -normalize(at[i]));
        // Nearly black, waxy, with the flower's light sliding across the side that faces it
        vec3 c = vec3(0.0012, 0.0070, 0.0105) * (0.6 + 0.8 * fbm(vec3(w * 7.0, fi)) + vein * 0.8);
        c += light * near * facing * (0.030 + 0.085 * smoothstep(0.35, 1.0, l.z) + vein * 0.075) * open * 1.6;
        c += light * smoothstep(0.93, 0.99, l.z) * facing * near * 0.85 * open;
        col = mix(col, c, l.x);
      }
      col *= smoothstep(2.3, 0.5, length(q * vec2(0.85, 1.1)));
    `
  );
  group.add(pond.mesh);
  return {
    group, camera: { z: 9.2 }, center: [0, 0.1], dust: 0.4,
    update: (f, L, _w, aspect) => {
      pond.light(L, aspect, true);
      const reserve = clamp(f.neuroCap, 0, 1);
      flower.rotation.z = L.t * 0.03;
      tiers.forEach((t, k) => {
        const open = smoothstep(k * 0.15, k * 0.15 + 0.42, mix(L.goal, reserve, 0.4) * 1.05);
        // 0 lies flat and open, 1.45 stands closed around the seed
        const tilt = mix(1.42 - k * 0.05, 1.02 - k * 0.235, open) - (L.breath - 0.5) * 0.13;
        t.petals.forEach((h, i) => { h.rotation.x = tilt + Math.sin(L.t * 0.35 + i * 1.9 + t.sway) * 0.02; });
        t.mat.uniforms.uGold.value = smoothstep(k * 0.14, k * 0.14 + 0.36, L.gold);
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
