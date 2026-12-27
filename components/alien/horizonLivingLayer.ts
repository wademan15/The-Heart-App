/**
 * What makes the five Horizon sculptures breathe: the shared living air, a faint wake of the last
 * breaths behind each one, and light that leaves on every beat.
 */

import * as THREE from 'three';
import type { AlienLookIndex, AlienRenderFrame } from './alienTypes.ts';
import { clamp, createGlassTextures, createLivingAir, createLivingTracker, disposeScene, goldTint } from './livingGlassKit.ts';

const VEILS = 11;
const SEGS = 180;

export function createHorizonLivingLayer() {
  const group = new THREE.Group();
  const tex = createGlassTextures();
  const air = createLivingAir(tex);
  group.add(air.group);
  const track = createLivingTracker();

  // The person's own rhythm, repeating into the distance like hills at night. Each line back is older.
  const veils = Array.from({ length: VEILS }, (_, k) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGS + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);
    const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(geo, mat);
    line.position.z = -1.4 - k * 0.95;
    group.add(line);
    return { line, geo, mat };
  });

  return {
    group,
    update: (look: AlienLookIndex, f: AlienRenderFrame) => {
      const L = track(f);
      const hills = look === 0 || look === 4;
      veils.forEach((v, k) => {
        v.line.visible = hills;
        if (!hills) return;
        const arr = v.geo.getAttribute('position').array as Float32Array;
        const back = (k + 1) / VEILS;
        const swell = 1.05 + L.breath * 0.5;
        const width = 9 + k * 1.1;
        const base = look === 4 ? -2.5 + k * 0.13 : -2.2 + k * 0.16;
        for (let i = 0; i <= SEGS; i++) {
          const u = i / SEGS;
          const s = clamp(u * 0.82 + 0.18 - back * 0.18, 0, 1);
          const edge = Math.sin(Math.PI * u);
          arr[i * 3] = (u - 0.5) * 2 * width;
          arr[i * 3 + 1] = base + L.wave(s) * 0.62 * swell * (0.4 + edge * 0.6);
          arr[i * 3 + 2] = 0;
        }
        v.geo.getAttribute('position').needsUpdate = true;
        let surge = 0;
        for (const age of L.beatAges) { const d = back * 3.2 - age * 1.1; surge += Math.exp(-d * d * 3) * Math.exp(-age * 0.4); }
        v.mat.opacity = (0.30 - back * 0.20) * (0.55 + L.breath * 0.35) + surge * 0.22;
        goldTint(v.mat.color, clamp(L.gold * 1.2 - back * 0.5, 0, 1));
      });
      // The canyon has its own depth, so its air stays at the horizon line
      air.group.visible = true;
      air.group.position.set(0, look === 3 ? 1.2 : 0, look === 3 ? -6 : 0);
      air.update(L, 0, 0, look === 1 ? 3.6 : look === 2 ? 4.4 : 0);
    },
    dispose: () => { disposeScene(group); tex.star.dispose(); tex.gold.dispose(); tex.cyan.dispose(); }
  };
}
