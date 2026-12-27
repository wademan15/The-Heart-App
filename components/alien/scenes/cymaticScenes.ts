/** Chamber II, The Cymatic Loom: the living pattern in the time between beats, neither rigid nor scattered. */

import * as THREE from 'three';
import {
  TAU, glassPearl, glassTube, grains, hash, lightGrains,
  type GlassTextures
} from '../livingGlassKit.ts';
import { createDunes } from './places.ts';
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
