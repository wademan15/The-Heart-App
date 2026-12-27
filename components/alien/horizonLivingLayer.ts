/**
 * What makes the five Horizon sculptures breathe: the shared living air stirred by every beat, and a
 * sunrise for the river to run toward.
 */

import * as THREE from 'three';
import type { AlienLookIndex, AlienRenderFrame } from './alienTypes.ts';
import { createGlassTextures, createLivingAir, createLivingTracker, disposeScene } from './livingGlassKit.ts';
import { createLandscape } from './scenes/landscape.ts';

export function createHorizonLivingLayer() {
  const group = new THREE.Group();
  const tex = createGlassTextures();
  const air = createLivingAir(tex);
  group.add(air.group);
  const track = createLivingTracker();

  // The river in the canyon runs toward the sunrise
  const valley = createLandscape({ water: false, horizon: 0.035, hills: 0.55, sun: true });
  group.add(valley.mesh);

  return {
    group,
    update: (look: AlienLookIndex, f: AlienRenderFrame) => {
      const L = track(f);
      const aspect = f.width / Math.max(1, f.height);
      valley.mesh.visible = look === 3;
      if (look === 3) valley.light(L, aspect);
      // The canyon has its own depth, so its air stays at the horizon line
      air.group.visible = true;
      air.group.position.set(0, look === 3 ? 1.2 : 0, look === 3 ? -6 : 0);
      air.update(L, 0, 0);
    },
    dispose: () => { disposeScene(group); tex.star.dispose(); tex.glow.dispose(); tex.cyan.dispose(); }
  };
}
