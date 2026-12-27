import type * as THREE from 'three';
import type { AlienRenderFrame } from '../alienTypes.ts';
import type { Living } from '../livingGlassKit.ts';

export interface GlassScene {
  group: THREE.Group;
  camera: { z: number; y?: number; lookY?: number; fov?: number };
  /** Where the heart sits, for the light that leaves it */
  center: [number, number];
  /** How far a beat's ring of light travels; 0 when the scene shows its beats another way */
  beatReach: number;
  update: (f: AlienRenderFrame, L: Living, visHalfW: number) => void;
}
