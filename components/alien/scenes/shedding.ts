/**
 * Things that grow on a tree and fall from it. They are kept in groups, each with its own turn: when the
 * tree can no longer hold a group it lets go, drifts down and lies on the ground; when the tree recovers,
 * the fallen ones sink away as light and new ones grow in their place. Nothing jumps from one to the other.
 */

import * as THREE from 'three';
import { clamp } from '../livingGlassKit.ts';

/** Groups that let go together. Small enough to look like one leaf after another. */
export const TURNS = 48;
const LANDED = 90;

export interface Shedding {
  uniform: THREE.IUniform<THREE.Vector4[]>;
  /** `life` 0 is bare, 1 is full */
  update: (life: number, dt: number, reset: boolean) => void;
}

export function createShedding(growSec: number, keep = 0): Shedding {
  // x: grown 0..1, y: seconds since letting go (-1 while held), z: sinking away 0..1
  const turns = Array.from({ length: TURNS }, () => new THREE.Vector4(0, LANDED, 1, 0));
  return {
    uniform: { value: turns },
    update: (life, dt, reset) => {
      turns.forEach((s, i) => {
        const need = ((i + 0.5) / TURNS) * (1 + keep) - keep;
        if (reset) {
          // Opened on a bare tree, some of what fell is still lying there
          if (life >= need) s.set(1, -1, 0, 0); else s.set(1, LANDED, i % 3 ? 1 : 0, 0);
          return;
        }
        if (s.y < 0) {
          s.x = Math.min(1, s.x + dt / growSec);
          if (life < need - 0.03 || (need > 0 && life < 0.01)) { s.y = 0; s.z = s.x < 0.15 ? 1 : 0; }
          return;
        }
        s.y = Math.min(LANDED, s.y + dt);
        // New growth waits until the old has reached the ground and gone into it
        if (life > Math.min(0.99, need + 0.03) && s.y > 9) {
          s.z = clamp(s.z + dt / 2.2, 0, 1);
          if (s.z >= 1) s.set(0, -1, 0, 0);
        }
      });
    }
  };
}

/** `shed(turn, own)` gives grown, seconds in the air (0 while held) and how much is left; `falling` carries it down. */
export const SHED_GLSL = /* glsl */ `
  uniform vec4 uShed[${TURNS}];
  vec3 shed(float turn, float own) {
    vec4 s = uShed[int(turn + 0.5)];
    return vec3(smoothstep(own * 0.45, own * 0.45 + 0.55, s.x), max(0.0, s.y - own * 2.4), 1.0 - s.z);
  }
  // Where a falling thing is, and in w how far it has come to rest. Air holds it back from the first moment
  vec4 falling(vec3 q, float soil, float t, float speed, float flutter, vec4 rnd) {
    float need = max(0.05, q.y - soil) / speed, down = min(1.0, (t * t / (t + 0.9)) / need), air = min(t, need + 0.9);
    q.y = mix(q.y, soil, down);
    float loose = smoothstep(0.0, 1.2, air);
    q.x += loose * (sin(air * (1.3 + rnd.x) + rnd.y * 30.0) * 0.17 * flutter + air * 0.055 * flutter + (rnd.z - 0.5) * 0.5 * down);
    q.z += loose * (cos(air * (1.1 + rnd.y) + rnd.x * 30.0) * 0.14 * flutter + (rnd.w - 0.30) * 1.5 * down);
    return vec4(q, smoothstep(0.93, 1.0, down));
  }
`;
