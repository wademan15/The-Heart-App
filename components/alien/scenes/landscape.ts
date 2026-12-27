/**
 * The world outside: a night sky, hills whose skyline is the person's own heart rate, and either
 * still water or open ground in front. Dawn comes up along the skyline as the goal comes near.
 * What stands in front is the only lamp, and the water or the ground gives its light back.
 */

import { fullView } from '../livingGlassKit.ts';

export interface LandscapeOptions {
  /** Still water in front instead of dark ground */
  water: boolean;
  /** Where the camera's horizon falls: -1 bottom of the view, 1 top */
  horizon: number;
  hills?: number;
  /** Where the glow of dawn is centred, left to right in view heights */
  dawnX?: number;
  /** A sun that rises at the end, for the few places that are about it */
  sun?: boolean;
  /** The light of what stands here: where it touches the water or ground, and how strong it is */
  lamp?: { y: number; power: number; wide?: number };
}

export function createLandscape(o: LandscapeOptions) {
  const lamp = o.lamp ?? { y: 0, power: 0 };
  return fullView(
    {}, /* glsl */ `
      const float DAWNX = ${(o.dawnX ?? 0).toFixed(3)};
      const float HILLS = ${(o.hills ?? 1).toFixed(3)};
      const vec3 BLUE = vec3(0.20, 0.50, 1.10);
      const vec3 AMBER = vec3(1.50, 0.66, 0.14);
      // Everything above the horizon, where y is height over it
      vec3 above(vec2 p, float blur) {
        float x = p.x, y = max(0.0, p.y);
        float off = abs(x - DAWNX);
        // Gold starts as one low place on the skyline and spreads along it; the sky above stays night
        float dawn = smoothstep(0.0, 1.0, uGold * 2.1 - length(vec2(off * 0.62, y * 1.15)));
        vec3 band = kindle(BLUE, AMBER, dawn);
        float bright = mix(0.115, 0.30, dawn) * (0.75 + 0.25 * exp(-off * off * 0.9));
        vec3 c = vec3(0.0022, 0.0060, 0.0170) + BLUE * 0.030 * exp(-y * 1.5) + band * bright * exp(-y * mix(3.6, 4.4, dawn));
        float cloud = fbm(vec3(x * 0.8 + uT * 0.006, y * 6.5, 3.0));
        c *= 1.0 - smoothstep(0.46, 0.80, cloud) * smoothstep(0.02, 0.22, y) * 0.55;
        ${o.sun ? /* glsl */ `
          vec2 s = vec2(x - DAWNX, (y - 0.005 - uGold * 0.105) * mix(1.0, 0.45, blur));
          float d = length(s);
          c += band * (exp(-d * 6.0) * (0.10 + uGold * 0.55) + smoothstep(0.095, 0.088 - blur * 0.06, d) * (0.15 + uGold * 1.5));
        ` : ''}
        if (blur < 0.5) c += vec3(0.75, 0.86, 1.05) * stars(p) * smoothstep(0.08, 0.5, y) * (0.85 - uGold * 0.35) * (1.0 - smoothstep(0.45, 0.7, cloud));
        // Three lines of hills. The middle one is the heart rate, oldest on the left, now on the right
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float rate = k == 1 ? wave(clamp(x / (2.0 * uAspect * uBack) + 0.5, 0.0, 1.0)) * 0.040 : 0.0;
          float h = (0.150 - fk * 0.046 + rate + (0.110 - fk * 0.028) * (fbm(vec3(x * (1.3 + fk * 0.9) + fk * 11.0, fk * 3.0, 0.0)) - 0.42)) * HILLS;
          vec3 hill = band * bright * (0.30 - fk * 0.11) + vec3(0.0010, 0.0022, 0.0050);
          hill += band * bright * exp(-max(0.0, y) * 30.0) * (0.34 - fk * 0.08) * (0.7 + uBreath * 0.5);
          c = mix(hill, c, smoothstep(-0.002 - blur * 0.02, 0.002 + blur * 0.02, p.y - h));
        }
        return c;
      }
    `,
    /* glsl */ `
      float y = q.y - (${o.horizon.toFixed(3)});
      float own = smoothstep(0.05, 0.75, uGold);
      vec3 lampCol = kindle(BLUE, AMBER, own) * ${lamp.power.toFixed(3)} * (0.80 + uPulse * 0.35 + uBreath * 0.15);
      float ly = q.y - (${lamp.y.toFixed(3)});
      if (y > 0.0) {
        col = above(vec2(q.x, y), 0.0);
      } else {
        float far = 1.0 / (0.05 - y);
        ${o.water ? /* glsl */ `
          vec2 w = vec2(q.x * far, far * 1.6);
          float a = noise(vec3(w * vec2(1.1, 1.0), uT * 0.16)) - 0.5, b = noise(vec3(w * vec2(3.1, 2.4) + 9.0, uT * 0.22)) - 0.5;
          float calm = mix(1.0, 0.35, uGoal);
          vec2 bend = vec2((a * 0.030 + b * 0.014) * calm, (a * 0.090 + b * 0.040) * calm) * (0.35 - y * 1.5);
          col = above(vec2(q.x, -y) + bend, 1.0) * mix(0.72, 0.22, smoothstep(0.0, -1.1, y)) + vec3(0.0008, 0.0024, 0.0060);
          // The lamp's own light, drawn down the water toward you and broken by every small wave
          float x = q.x + bend.x * 5.0 + b * 0.05;
          float path = exp(-pow(x / (${(lamp.wide ?? 0.2).toFixed(3)} + max(0.0, -ly) * 0.10), 2.0));
          float down = smoothstep(0.10, -0.05, ly) * exp(min(0.0, ly) * 1.7);
          float glitter = 0.35 + 1.1 * smoothstep(-0.05, 0.30, b + a * 0.5);
          col += lampCol * path * down * glitter * 0.30;
        ` : /* glsl */ `
          vec2 w = vec2(q.x * far, far);
          float soil = fbm(vec3(w * vec2(1.6, 0.8), 1.0)), grit = noise(vec3(w * vec2(9.0, 4.0), 2.0));
          col = vec3(0.0010, 0.0019, 0.0042) + BLUE * (0.006 + 0.012 * soil) * exp(y * 2.2);
          col += kindle(BLUE, AMBER, smoothstep(0.0, 0.55, uGold * 1.75 - abs(q.x - DAWNX) * 0.62)) * exp(y * 9.0) * 0.045 * (0.5 + uGold);
          // A pool of light on the ground around the lamp
          float r2 = pow(q.x / ${(lamp.wide ?? 0.2).toFixed(3)}, 2.0) * 0.16 + pow(ly / 0.16, 2.0);
          col += lampCol * (exp(-r2) * 0.24 + 0.05 * exp(-r2 * 0.16)) * (0.35 + 0.9 * soil + 0.25 * grit);
        `}
      }
      col *= 0.95 + uBreath * 0.10;
    `
  );
}

/** Where the horizon falls in the view for a camera at height y looking at lookY from distance z. */
export const horizonOf = (y: number, lookY: number, z: number, fov = 36) =>
  (y - lookY) / z / Math.tan(((fov / 2) * Math.PI) / 180);

/** Where a point at height `at`, standing at the centre, falls in that same view. */
export const viewY = (at: number, y: number, lookY: number, z: number, fov = 36) =>
  horizonOf(y, lookY, z, fov) + (at - y) / z / Math.tan(((fov / 2) * Math.PI) / 180);
