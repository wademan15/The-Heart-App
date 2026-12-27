/**
 * The living light inside every glass heart: thousands of grains riding the heart's own muscle spiral
 * and leaving through the aorta. They move only when the heart does, one push for each beat.
 */

import * as THREE from 'three';
import type { AlienRenderFrame } from './alienTypes.ts';
import { sampleConceptCHelix } from './glassHeartAnatomy.ts';
import { clamp, grains, lightGrains, type Living } from './livingGlassKit.ts';
import { CONCEPT_C_AORTA_BRANCHES, CONCEPT_C_AORTA_NODES } from './smokedHeartSdf.ts';

const COLS = 96;
const ROWS = 5;

function pathTexture(): THREE.DataTexture {
  const data = new Float32Array(COLS * ROWS * 4);
  const v = new THREE.Vector3();
  const put = (row: number, i: number) => data.set([v.x, v.y, v.z, 1], (row * COLS + i) * 4);
  for (let i = 0; i < COLS; i++) { sampleConceptCHelix(i / (COLS - 1), 0, 0, 0, v); put(0, i); }
  const curves = [CONCEPT_C_AORTA_NODES.slice(0, 6), ...CONCEPT_C_AORTA_BRANCHES].map(
    (nodes) => new THREE.CatmullRomCurve3(nodes.map((n) => new THREE.Vector3(n[0], n[1], n[2])))
  );
  curves.slice(0, ROWS - 1).forEach((c, k) => {
    for (let i = 0; i < COLS; i++) { c.getPoint((i / (COLS - 1)) * (k ? 0.86 : 1), v); put(k + 1, i); }
  });
  const tex = new THREE.DataTexture(data, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

/** `scale` is the size the heart is shown at, so the grains stay in proportion to it. */
export function createHeartLight(count = 9000, scale = 1) {
  const g = grains(
    count,
    { uPath: { value: pathTexture() }, uFlow: { value: 0 }, uTwist: { value: 0 }, uEnv: { value: 0 }, uSize: { value: scale } },
    /* glsl */ `
      uniform sampler2D uPath; uniform float uFlow, uTwist, uEnv, uSize;
      vec3 along(float u, float row) {
        float x = clamp(u, 0.0, 1.0) * ${(COLS - 1).toFixed(1)};
        int i = int(min(x, ${(COLS - 2).toFixed(1)}));
        return mix(texelFetch(uPath, ivec2(i, int(row)), 0).xyz, texelFetch(uPath, ivec2(i + 1, int(row)), 0).xyz, x - float(i));
      }
    `,
    /* glsl */ `
      float kind = aRnd.w;
      float row = kind < 0.70 ? 0.0 : kind < 0.88 ? 1.0 : 2.0 + floor((kind - 0.88) / 0.0401);
      float strand = floor(aRnd.y * 9.0);
      float u = fract(aRnd.x + uFlow * (row > 0.5 ? 3.0 : 1.0));
      vec3 c = along(u, row);
      vec3 T = normalize(along(u + 0.012, row) - along(u - 0.012, row) + 1e-5);
      vec3 N = normalize(cross(T, vec3(0.13, 0.31, 0.94)));
      vec3 B = cross(T, N);
      float a = strand / 9.0 * 6.28318 + u * 17.0 + (aRnd.z - 0.5) * 0.55;
      float wide = row < 0.5 ? 0.135 * (1.0 - 0.42 * exp(-pow((u - 0.66) / 0.08, 2.0))) : row < 1.5 ? 0.115 : 0.045;
      float r = wide * (0.55 + 0.45 * aRnd.z) * (1.0 - uEnv * 0.22);
      p = c + (N * cos(a) + B * sin(a)) * r;
      float deep = clamp((0.48 - p.y) / 2.02, 0.0, 1.0);
      float tw = uTwist * (deep - 0.24);
      p.xz = mat2(cos(tw), sin(tw), -sin(tw), cos(tw)) * (p.xz - vec2(0.08, 0.02)) * (1.0 - uEnv * 0.068) + vec2(0.08, 0.02);
      float where = row < 0.5 ? u * 0.62 : 0.55 + u * 0.55;
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = where - uAges[i] * 1.5; surge += exp(-d * d * 22.0) * exp(-uAges[i] * 0.8); }
      float ends = smoothstep(0.0, 0.07, u) * smoothstep(1.0, 0.90, u);
      size = (0.20 + aRnd.z * 0.26 + surge * 0.14) * mix(1.0, uSize, 0.75);
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.z * 0.55 + surge * 0.6), mix(MOLTEN, CHAMPAGNE, aRnd.z * 0.40 + surge * 0.6), uGold);
      vAlpha = ends * (0.34 + surge * 0.80);
    `
  );
  g.points.renderOrder = 3;
  return {
    points: g.points,
    update: (f: AlienRenderFrame, L: Living, env: number, twist: number, gold = L.gold, presence = 1) => {
      lightGrains(g.uniforms, L, gold);
      const push = clamp(f.beatPhase / 0.5, 0, 1);
      g.uniforms.uFlow.value = ((f.beatCount % 4000) + push * push * (3 - 2 * push)) * 0.045;
      g.uniforms.uTwist.value = twist;
      g.uniforms.uEnv.value = env;
      g.points.visible = presence > 0.05;
    }
  };
}
