/** Chamber III, The Living Vessel: the body around the heart, and how still it can become. */

import * as THREE from 'three';

import {
  createSmokedBackWallMaterial,
  createSmokedObsidianShaderMaterial
} from '../glassHeartAnatomy.ts';
import type { AlienRenderFrame } from '../alienTypes.ts';
import { createHeartLight } from '../heartLight.ts';
import { buildSeamlessConceptCHeartMesh } from '../smokedHeartSdf.ts';
import { clamp, type Living } from '../livingGlassKit.ts';
import { createLandscape, horizonOf } from './landscape.ts';
import type { GlassScene } from './sceneTypes.ts';

let heartGeo: THREE.BufferGeometry | null = null;

/** How hard the heart is squeezing at this point of the beat, 0..1. */
export function squeeze(phase: number): number {
  if (phase < 0.16) return 0.25 * (phase / 0.16);
  if (phase < 0.44) return 0.25 + 0.75 * Math.sin(((phase - 0.16) / 0.28) * Math.PI * 0.68);
  if (phase < 0.56) return (1 - (phase - 0.44) / 0.12) * 0.84;
  return 0;
}

/** The glass heart with its living light, small enough to sit inside another scene. */
export function glassHeart(scale: number, count = 7000) {
  // Cloned so each scene can free its own copy
  heartGeo ??= buildSeamlessConceptCHeartMesh(44).geometry;
  const geo = heartGeo.clone();
  const front = createSmokedObsidianShaderMaterial();
  const back = createSmokedBackWallMaterial();
  const light = createHeartLight(count, scale);
  const group = new THREE.Group();
  const backMesh = new THREE.Mesh(geo, back);
  backMesh.renderOrder = 1;
  const frontMesh = new THREE.Mesh(geo, front);
  frontMesh.renderOrder = 5;
  group.add(backMesh, light.points, frontMesh);
  group.scale.setScalar(scale);
  return {
    group,
    update: (f: AlienRenderFrame, L: Living, presence = 1) => {
      const env = squeeze(f.beatPhase);
      const twist = ((clamp(f.hvmbTwistDeg || 15, 6, 26) * Math.PI) / 180) * env;
      light.update(f, L, env, twist, L.gold, presence);
      for (const m of [front, back]) {
        m.uniforms.uPulse.value = L.pulse * presence;
        m.uniforms.uNetTwistRad.value = twist;
        m.uniforms.uSystolicEnv.value = env;
        m.uniforms.uOpacity.value = 0.3 + presence * 0.7;
      }
    }
  };
}

/** III-B: your heart above black water. Each beat ripples it; when the body is still, the water shows the heart whole. */
export function buildStillPool(): GlassScene {
  const group = new THREE.Group();
  const WATER = -0.95;
  const HEART_Y = 0.78;
  const heart = glassHeart(0.72);
  heart.group.position.y = HEART_Y;
  const mirrored = glassHeart(0.72, 4000);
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
            s -= d * exp(-d * d * 1.1) * 0.55 * exp(-uAges[i] * 0.42) / (0.6 + r * 0.35);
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
          vec3 col = ember * exp(-miss * miss * 2.2) * (0.42 + uPulse * 0.30);
          // The sky behind, and the low light off to one side
          float side = d.x / max(0.05, -d.z);
          col += mix(vec3(0.010, 0.050, 0.135), vec3(0.42, 0.15, 0.03), uGold) * exp(-abs(d.y) * 3.4) * (0.35 + 0.65 * exp(-pow(side + 0.36, 2.0) * 9.0));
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
          gl_FragColor = vec4(col, (1.0 - clear * 0.72) * smoothstep(9.5, 3.5, dist));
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

  const land = createLandscape({ water: true, horizon: horizonOf(1.15, -0.05, 9.6), sunX: -1.05, hills: 0.8 });
  group.add(land.mesh);
  // The water is drawn after what it mirrors and before what stands above it
  heart.group.traverse((o) => { o.renderOrder += 10; });
  return {
    group, camera: { z: 9.6, y: 1.15, lookY: -0.05 }, center: [0, HEART_Y], dust: 0.5,
    update: (f, L, _w, aspect) => {
      land.light(L, aspect);
      const still = clamp(f.stillness, 0, 1);
      heart.group.rotation.y = mirrored.group.rotation.y = Math.sin(L.t * 0.12) * 0.4;
      heart.update(f, L);
      mirrored.update(f, L);
      uniforms.uT.value = L.t;
      uniforms.uStill.value = still;
      uniforms.uGold.value = L.gold;
      uniforms.uBreath.value = L.breath;
      uniforms.uPulse.value = L.pulse;
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = L.beatAges[i];
    }
  };
}
