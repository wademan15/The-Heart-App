/**
 * What makes the five Horizon sculptures breathe: the shared living air stirred by every beat, and a
 * place for each of them to stand in.
 */

import * as THREE from 'three';
import type { AlienLookIndex, AlienRenderFrame } from './alienTypes.ts';
import { createGlassTextures, createLivingAir, createLivingTracker, disposeScene } from './livingGlassKit.ts';
import { createLandscape } from './scenes/landscape.ts';
import { createMist, createCloudSea, createWood } from './scenes/places.ts';

export function createHorizonLivingLayer() {
  const group = new THREE.Group();
  const tex = createGlassTextures();
  const air = createLivingAir(tex);
  group.add(air.group);
  const track = createLivingTracker();

  // The river in the canyon runs toward the sunrise
  const valley = createLandscape({ water: false, horizon: 0.035, hills: 0.55, sun: true });
  const places = [createMist(), null, createWood(), valley, createCloudSea()];
  for (const p of places) if (p) group.add(p.mesh);

  return {
    group,
    update: (look: AlienLookIndex, f: AlienRenderFrame) => {
      const L = track(f);
      const aspect = f.width / Math.max(1, f.height);
      places.forEach((p, i) => {
        if (!p) return;
        p.mesh.visible = i === look;
        if (i === look) p.light(L, aspect);
      });
      // The canyon has its own depth, so its air stays at the horizon line
      air.group.visible = true;
      air.group.position.set(0, look === 3 ? 1.2 : 0, look === 3 ? -6 : 0);
      air.update(L, 0, 0, look === 1 ? 1 : 0);
    },
    dispose: () => { disposeScene(group); tex.star.dispose(); tex.glow.dispose(); tex.cyan.dispose(); }
  };
}
