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
  // Each orbit carries its own disc of dust. Out of step the two discs cut through each other; in step they lie down as one
  const disc = (holder: THREE.Group, inner: number) => {
    const dust = grains(
      26000, { uInner: { value: inner }, uOne: { value: 0 } }, 'uniform float uInner, uOne;',
      /* glsl */ `
        float k = pow(aRnd.x, 0.75);
        // Bands and gaps, as a real ring has, kept by the pull of what circles in it
        float r = mix(uInner, 2.16, k);
        float band = 0.35 + 0.65 * smoothstep(0.25, 0.75, 0.5 + 0.28 * sin(r * 23.0) + 0.22 * sin(r * 51.0 + 1.0));
        float a = aRnd.y * 6.28318 + uT * 0.34 / pow(r, 1.5);
        r *= 0.96 + uBreath * 0.08;
        float surge = 0.0;
        for (int i = 0; i < 5; i++) { float d = r - 0.2 - uAges[i] * 1.5; surge += exp(-d * d * 9.0) * exp(-uAges[i] * 0.8); }
        p = vec3(cos(a) * r, sin(a) * r, (aRnd.z - 0.5) * mix(0.34, 0.05, uOne) + surge * 0.10 * sin(a * 3.0));
        size = 0.17 + pow(aRnd.w, 4.0) * 0.42;
        vColor = mix(mix(ICE, SAPPHIRE, k), mix(CHAMPAGNE, MOLTEN, k), uGold);
        vAlpha = band * (0.20 + surge * 0.42) * (1.15 - k * 0.6);
      `
    );
    holder.add(dust.points);
    return dust;
  };
  const discs = [disc(breath.holder, 0.62), disc(heart.holder, 0.50)];
  let apart = 1;
  return {
    group, camera: { z: 7.7, y: 0.7 }, center: [0, 0],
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
      for (const d of discs) { lightGrains(d.uniforms, L); d.uniforms.uOne.value = 1 - apart; }
    }
  };
}
