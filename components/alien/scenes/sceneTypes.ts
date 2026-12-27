import type * as THREE from 'three';
import type { AlienRenderFrame } from '../alienTypes.ts';
import type { Living } from '../livingGlassKit.ts';

export interface GlassScene {
  group: THREE.Group;
  camera: { z: number; y?: number; lookY?: number; fov?: number; /** A place that fills any view: never step back on a narrow screen */ hold?: boolean };
  /** Where the heart sits, for the light that leaves it */
  center: [number, number];
  /** How much dust hangs in the air, 0 to 1. Places with a sky of their own have none. */
  dust?: number;
  update: (f: AlienRenderFrame, L: Living, visHalfW: number, aspect: number) => void;
}
