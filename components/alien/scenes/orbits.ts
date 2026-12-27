/** I-B: breath and heart as two orbits around one light. Out of step they cross; in step they become one. */

import * as THREE from 'three';
import { TAU, glassPearl, glassTube, grains, lightGrains, mix, smoothstep, type GlassTextures } from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

export function buildOrbits(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const path = (r: number) => {
    const holder = new THREE.Group();
    const tube = glassTube(150, true, { comet: true, floor: 0.10, sharpness: 2.0 });
    const bead = glassPearl(0.13, tex, 9);
    holder.add(tube.group, bead.group);
    group.add(holder);
    return { holder, tube, bead, r };
  };
  const breath = path(2.55), heart = path(2.02);
  const core = glassPearl(0.24, tex, 13);
  group.add(core.group);
  // What the two orbits hold between them: loose while they disagree, a small sun when they agree
  const cloud = grains(
    9000, {}, '',
    /* glsl */ `
      float a = aRnd.x * 6.28318 + uT * (0.10 + aRnd.y * 0.12), z = aRnd.z * 2.0 - 1.0, s = sqrt(1.0 - z * z);
      float r = mix(0.9 + aRnd.w * 1.6, 0.26 + pow(aRnd.w, 2.6) * 1.5, smoothstep(0.1, 0.9, uGoal)) * (0.92 + uBreath * 0.16);
      p = vec3(cos(a) * s, z, sin(a) * s) * r;
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = r - 0.2 - uAges[i] * 1.5; surge += exp(-d * d * 9.0) * exp(-uAges[i] * 0.8); }
      size = 0.24 + aRnd.y * aRnd.y * 0.4;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.y), mix(MOLTEN, CHAMPAGNE, aRnd.y), uGold);
      vAlpha = 0.16 + surge * 0.40;
    `
  );
  group.add(cloud.points);
  let apart = 1;
  return {
    group, camera: { z: 8.6, y: 0.7 }, center: [0, 0],
    update: (_f, L) => {
      const want = 1 - smoothstep(0.1, 0.92, L.goal);
      apart += (want - apart) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 1.2));
      const t = L.t * 0.06;
      breath.holder.rotation.set(0.95 + apart * 0.35, t * 0.6, 0.30 + apart * 0.42);
      heart.holder.rotation.set(0.95 - apart * 1.25, t * 0.6, 0.30 - apart * 0.85);
      const turn = L.t * (TAU / 10);
      const set = (o: typeof breath, at: number, swell: number, wob: number) => {
        const r = mix(o.r, 2.30, 1 - apart) + swell;
        o.tube.shape(
          (u, v) => { const a = u * TAU, k = r + L.loopWave(u) * wob; v.set(Math.cos(a) * k, Math.sin(a) * k, 0); },
          () => 0.105, () => 0.040
        );
        o.bead.group.position.set(Math.cos(at) * r, Math.sin(at) * r, 0);
        o.bead.light(L);
        o.tube.light(L, { head: at / TAU });
      };
      const swell = (L.breath - 0.5) * 0.16;
      set(breath, turn, swell, 0);
      set(heart, turn + apart * 1.9 + Math.PI * (1 - apart), swell, 0.10);
      heart.tube.group.visible = apart > 0.06;
      core.light(L);
      lightGrains(cloud.uniforms, L);
    }
  };
}
