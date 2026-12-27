/** Chamber III, The Living Vessel: the body around the heart, and how still it can become. */

import * as THREE from 'three';

import {
  createMoltenBuckbergHelix,
  createSmokedBackWallMaterial,
  createSmokedObsidianShaderMaterial,
  updateMoltenBuckbergHelix
} from '../glassHeartAnatomy.ts';
import { buildSeamlessConceptCHeartMesh } from '../smokedHeartSdf.ts';
import {
  TAU, clamp, glassPearl, glassRing, glassTube, goldTint, hairline, mix, smoothstep, type GlassTextures
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

let heartGeo: THREE.BufferGeometry | null = null;

/** How hard the heart is squeezing at this point of the beat, 0..1. */
export function squeeze(phase: number): number {
  if (phase < 0.16) return 0.25 * (phase / 0.16);
  if (phase < 0.44) return 0.25 + 0.75 * Math.sin(((phase - 0.16) / 0.28) * Math.PI * 0.68);
  if (phase < 0.56) return (1 - (phase - 0.44) / 0.12) * 0.84;
  return 0;
}

/** The glass heart with its molten helix, small enough to sit inside another scene. */
export function glassHeart() {
  // Cloned so each scene can free its own copy
  heartGeo ??= buildSeamlessConceptCHeartMesh(44).geometry;
  const geo = heartGeo.clone();
  const front = createSmokedObsidianShaderMaterial();
  const back = createSmokedBackWallMaterial();
  const helix = createMoltenBuckbergHelix();
  const group = new THREE.Group();
  const backMesh = new THREE.Mesh(geo, back);
  backMesh.renderOrder = 1;
  const frontMesh = new THREE.Mesh(geo, front);
  frontMesh.renderOrder = 5;
  group.add(backMesh, helix.mesh, helix.auraMesh, frontMesh);
  return {
    group,
    update: (phase: number, pulse: number, t: number, twistDeg: number, gold: number, presence = 1) => {
      const env = squeeze(phase);
      const twist = ((clamp(twistDeg || 15, 6, 26) * Math.PI) / 180) * env;
      updateMoltenBuckbergHelix(helix, 0, twist, env, phase, pulse, t, gold);
      for (const m of [front, back]) {
        m.uniforms.uPulse.value = pulse;
        m.uniforms.uNetTwistRad.value = twist;
        m.uniforms.uSystolicEnv.value = env;
        m.uniforms.uOpacity.value = 0.3 + presence * 0.7;
      }
      helix.mesh.visible = presence > 0.3;
      helix.auraMesh.visible = presence > 0.3;
    }
  };
}

/** III-B: your heart above black water. Each beat ripples it; when the body is still, the water shows the heart whole. */
export function buildStillPool(): GlassScene {
  const group = new THREE.Group();
  const WATER = -0.95;
  const HEART_Y = 0.78;
  const heart = glassHeart();
  heart.group.scale.setScalar(0.72);
  heart.group.position.y = HEART_Y;
  const mirrored = glassHeart();
  mirrored.group.scale.set(0.72, -0.72, 0.72);
  mirrored.group.position.y = 2 * WATER - HEART_Y;
  group.add(heart.group, mirrored.group);

  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uAges: { value: [99, 99, 99, 99, 99] }, uStill: { value: 0 }, uGold: { value: 0 }, uBreath: { value: 0.5 },
    uPulse: { value: 0 }
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 40),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
      `,
      fragmentShader: /* glsl */ `
        uniform float uT, uStill, uGold, uBreath, uPulse; uniform float uAges[5];
        varying vec3 vW;
        vec2 slope(vec2 p) {
          float r = length(p) + 1e-3;
          float s = 0.0;
          for (int i = 0; i < 5; i++) {
            float front = uAges[i] * 1.55;
            float d = r - front;
            s += cos(d * 9.0) * exp(-d * d * 2.4) * exp(-uAges[i] * 0.42) / (0.6 + r * 0.35);
          }
          vec2 ring = p / r * s * 0.16;
          float n = 1.0 - uStill;
          vec2 fuss = vec2(
            sin(p.x * 5.1 + p.y * 2.3 + uT * 1.3) + sin(p.x * 9.7 - p.y * 4.1 - uT * 1.7) * 0.6,
            cos(p.y * 6.3 - p.x * 1.9 + uT * 1.1) + cos(p.y * 11.0 + p.x * 3.7 + uT * 1.5) * 0.6
          ) * 0.075 * n * n;
          return ring + fuss + vec2(sin(p.x * 1.3 + uT * 0.3), cos(p.y * 1.1 + uT * 0.26)) * 0.010;
        }
        // Everything the water can see: the glow of the heart and the ring of breath around it
        vec3 seen(vec3 o, vec3 d) {
          vec3 c = vec3(0.0, ${HEART_Y.toFixed(2)}, 0.0);
          vec3 oc = c - o;
          float along = max(0.0, dot(oc, d));
          float miss = length(oc - d * along);
          vec3 ember = mix(vec3(0.02, 0.26, 0.90), vec3(1.20, 0.46, 0.05), uGold);
          float ringR = 1.42 + uBreath * 0.16;
          vec3 col = ember * (exp(-miss * miss * 2.2) * (0.42 + uPulse * 0.30) + exp(-pow((miss - ringR) / 0.035, 2.0)) * 0.85 + exp(-pow((miss - ringR) / 0.20, 2.0)) * 0.10);
          return col + vec3(0.010, 0.020, 0.042) * exp(-abs(d.y) * 5.0);
        }
        void main() {
          vec2 s = slope(vW.xz);
          vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
          vec3 v = normalize(vW - cameraPosition);
          vec3 r = reflect(v, n);
          float f = pow(1.0 - clamp(dot(-v, n), 0.0, 1.0), 3.0);
          vec3 col = seen(vW, r) * (0.42 + f * 0.6);
          float crest = clamp(dot(n, normalize(vec3(0.0, 0.5, -0.85))) - 0.50, 0.0, 1.0);
          col += mix(vec3(0.20, 0.42, 0.80), vec3(0.95, 0.52, 0.16), uGold * 0.8) * pow(clamp(length(s) * 3.4, 0.0, 1.0), 1.7) * (0.10 + crest * 0.45) * exp(-length(vW.xz) * 0.22);
          float dist = length(vW.xz);
          col *= exp(-max(0.0, dist - 3.0) * 0.16);
          // Clear water lets the mirrored heart through; troubled water hides it
          float clear = smoothstep(0.35, 0.95, uStill) * exp(-dist * dist * 0.10) * (1.0 - clamp(length(s) * 2.2, 0.0, 0.8));
          gl_FragColor = vec4(col, 1.0 - clear * 0.72);
        }
      `,
      transparent: true,
      depthWrite: false
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER;
  water.renderOrder = 8;
  group.add(water);

  const ring = glassRing(1.5, 0.055, { floor: 0.45, sharpness: 1.1 });
  ring.group.position.y = HEART_Y;
  group.add(ring.group);
  // The water is drawn after what it mirrors and before what stands above it
  for (const above of [heart.group, ring.group]) above.traverse((o) => { o.renderOrder += 10; });
  const halo = hairline(1.78, 0.2);
  halo.renderOrder = 12;
  halo.position.y = HEART_Y;
  group.add(halo);
  return {
    group, camera: { z: 9.6, y: 1.15, lookY: -0.05 }, center: [0, HEART_Y], beatReach: 0,
    update: (f, L) => {
      const still = clamp(f.stillness, 0, 1);
      heart.group.rotation.y = mirrored.group.rotation.y = Math.sin(L.t * 0.12) * 0.4;
      heart.update(f.beatPhase, L.pulse, L.t, f.hvmbTwistDeg, L.gold);
      mirrored.update(f.beatPhase, L.pulse, L.t, f.hvmbTwistDeg, L.gold);
      const s = (1.42 + L.breath * 0.16) / 1.5;
      ring.group.scale.setScalar(s);
      ring.light(L, { head: 0.25 + L.t * 0.02 });
      halo.scale.setScalar(s);
      goldTint(halo.material.color, L.gold);
      uniforms.uT.value = L.t;
      uniforms.uStill.value = still;
      uniforms.uGold.value = L.gold;
      uniforms.uBreath.value = L.breath;
      uniforms.uPulse.value = L.pulse;
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
    }
  };
}

/** III-C: one beat falling through four glass rings: the spark, the twist, the valve, the arrival in the vessels. */
export function buildFourWaves(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const HEIGHTS = [1.75, 0.62, -0.52, -1.66];
  const SIZE = [1.08, 1.42, 1.42, 1.86];
  const rings = SIZE.map((_, i) => {
    const t = glassTube(150, true, { comet: false, radial: 18 });
    t.group.position.y = HEIGHTS[i];
    group.add(t.group);
    return t;
  });
  const beamMat = new THREE.SpriteMaterial({ map: tex.gold, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  const beam = new THREE.Sprite(beamMat);
  beam.scale.set(0.34, 7.2, 1);
  group.add(beam);
  const drop = glassPearl(0.15, tex, 9);
  group.add(drop.group);
  const lines = HEIGHTS.flatMap((y, i) => [0.34, 0.62].map((d) => {
    const h = hairline(SIZE[i] + d, 0.1);
    h.rotation.x = -Math.PI / 2;
    h.position.y = y;
    group.add(h);
    return { h, i, d };
  }));
  return {
    group, camera: { z: 10.4, y: 1.7, lookY: 0.0 }, center: [0, 0], beatReach: 0,
    update: (f, L) => {
      const arrive = clamp((f.pttMs || 215) / Math.max(400, f.rrMs), 0.1, 0.5);
      const when = [0.0, arrive * 0.32, arrive * 0.62, arrive];
      const loose = 1 - smoothstep(0.15, 0.9, L.goal);
      const p = f.beatPhase;
      rings.forEach((r, i) => {
        const d = p - when[i];
        const lit = d < 0 ? Math.exp(-(d + 1) * 5.5) : Math.exp(-d * 5.5);
        const amp = [0.20, 0.13, 0.05, 0.16][i];
        r.group.rotation.x = Math.sin(L.t * 0.4 + i * 1.7) * 0.15 * loose;
        r.group.rotation.z = Math.cos(L.t * 0.33 + i * 2.3) * 0.13 * loose;
        const size = SIZE[i] * (1 + (L.breath - 0.5) * 0.05 + (i === 3 ? lit * 0.05 : 0));
        r.shape(
          (u, o) => {
            const a = u * TAU;
            const y = i === 0 ? L.loopWave(u + 0.4) * amp : i === 1 ? Math.sin(a * 2 + squeeze(p) * 1.4) * amp : i === 2 ? 0 : L.loopWave(u + 0.4 + 0.05) * amp;
            o.set(Math.cos(a) * size, y, Math.sin(a) * size);
          },
          (u) => (i === 1 ? 0.11 + Math.sin(u * TAU * 4) * 0.02 : 0.12), () => 0.05
        );
        r.light(L, { hdr: 0.42 + lit * 1.35 });
      });
      // The bead follows the pulse down, then rises again to wait for the next beat
      const fall = clamp(p / Math.max(0.12, arrive), 0, 1);
      const rise = smoothstep(arrive + 0.12, 0.98, p);
      drop.group.position.y = p < arrive + 0.12 ? mix(HEIGHTS[0], HEIGHTS[3], fall) : mix(HEIGHTS[3], HEIGHTS[0], rise);
      drop.light(L, Math.max(0.3, L.gold));
      goldTint(beamMat.color, L.gold);
      beamMat.opacity = 0.14 + L.gold * 0.3 + L.pulse * 0.1;
      for (const { h, i, d } of lines) {
        const q = p - when[i] - d * 0.14;
        h.material.opacity = 0.04 + (q > 0 ? Math.exp(-q * 6) * 0.34 : 0);
        goldTint(h.material.color, L.gold);
      }
      group.position.y = 0.15;
    }
  };
}

/** III-D: the heart hung in three glass rings that tumble with the body and square up when it settles. */
export function buildGyroscope(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const heart = glassHeart();
  heart.group.scale.setScalar(0.52);
  heart.group.position.y = -0.06;
  group.add(heart.group);
  const rings = [
    glassRing(2.32, 0.15, { floor: 0.2, sharpness: 1.6 }),
    glassRing(1.92, 0.12, { floor: 0.2, sharpness: 1.6 }),
    glassRing(1.54, 0.10, { floor: 0.2, sharpness: 1.6 })
  ];
  rings.forEach((r) => group.add(r.group));
  const ticks = [2.62, 2.74, 3.02, 3.4].map((r, i) => {
    const h = hairline(r, 0.26 - i * 0.05);
    h.position.z = -0.4;
    group.add(h);
    return h;
  });
  const pins = [0, 1].map((i) => {
    const b = glassPearl(0.09, tex, 9);
    b.group.position.set(i ? 2.32 : -2.32, 0, 0);
    group.add(b.group);
    return b;
  });
  let tilt = 0;
  return {
    group, camera: { z: 9.3 }, center: [0, 0.15], beatReach: 3.2,
    update: (f, L) => {
      const loose = 1 - smoothstep(0.15, 0.92, L.goal);
      const lean = clamp((f.postureAngleDeg * Math.PI) / 180, -0.6, 0.6);
      tilt += (lean - tilt) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 1.5));
      const sway = (k: number, r: number) => Math.sin(L.t * r + k) * loose;
      rings[0].group.rotation.set(sway(0, 0.41) * 0.5, sway(1, 0.37) * 0.55, tilt);
      rings[1].group.rotation.set(1.18 + sway(2, 0.47) * 0.7, L.t * 0.06 + sway(3, 0.31) * 0.6, tilt * 0.7);
      rings[2].group.rotation.set(sway(4, 0.53) * 0.7, 1.12 + sway(5, 0.43) * 0.7, L.t * 0.05 + tilt * 0.4);
      const br = 1 + (L.breath - 0.5) * 0.05;
      rings.forEach((r, i) => {
        r.group.scale.setScalar(br * (1 - i * 0.004));
        r.light(L, { head: (i % 2 ? -1 : 1) * L.t * 0.04 + i * 0.3 });
      });
      heart.group.rotation.y = Math.sin(L.t * 0.15) * 0.5;
      heart.group.rotation.z = tilt * 0.3;
      heart.update(f.beatPhase, L.pulse, L.t, f.hvmbTwistDeg, L.gold);
      ticks.forEach((h) => goldTint(h.material.color, L.gold));
      pins.forEach((p) => p.light(L));
      group.position.y = 0.2;
    }
  };
}
