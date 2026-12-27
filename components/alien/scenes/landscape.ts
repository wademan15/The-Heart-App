/**
 * The world outside: a night sky, hills whose skyline is the person's own heart rate, and either
 * still water or open ground in front. As the goal comes near, the sun rises behind it all.
 */

import { fullView } from '../livingGlassKit.ts';

export interface LandscapeOptions {
  /** Still water in front instead of dark ground */
  water: boolean;
  /** Where the camera's horizon falls: -1 bottom of the view, 1 top */
  horizon: number;
  /** Where the sun comes up, left to right in view heights */
  sunX?: number;
  hills?: number;
}

export function createLandscape(o: LandscapeOptions) {
  return fullView(
    {}, /* glsl */ `
      const float SUNX = ${(o.sunX ?? 0).toFixed(3)};
      const float HILLS = ${(o.hills ?? 1).toFixed(3)};
      // Everything above the horizon, where y is height over it
      vec3 above(vec2 p, float blur) {
        float x = p.x, y = p.y;
        vec3 dusk = mix(vec3(0.010, 0.050, 0.135), vec3(0.330, 0.115, 0.022), uGold);
        vec3 night = mix(vec3(0.002, 0.005, 0.014), vec3(0.010, 0.007, 0.014), uGold);
        vec3 c = mix(dusk, night, smoothstep(0.0, 0.85, y));
        float rise = uGold * 0.30;
        vec2 s = vec2(x - SUNX, (y - 0.02 - rise) * mix(1.0, 0.45, blur));
        float d = length(s);
        vec3 light = mix(vec3(0.24, 0.50, 0.95), vec3(1.55, 0.80, 0.22), uGold);
        c += light * (exp(-d * 4.6) * (0.14 + uGold * 0.34) + smoothstep(0.150 + blur * 0.03, 0.146 - blur * 0.11, d) * (0.10 + uGold * 0.95) * (1.0 - blur * 0.35));
        float cloud = fbm(vec3(x * 0.9 + uT * 0.006, y * 5.5, 3.0));
        c = mix(c, c * 0.45 + light * 0.050, smoothstep(0.48, 0.78, cloud) * smoothstep(0.03, 0.25, y) * 0.7);
        if (blur < 0.5) {
          c += vec3(0.75, 0.86, 1.05) * stars(p) * smoothstep(0.10, 0.5, y) * (0.75 - uGold * 0.45) * (1.0 - smoothstep(0.45, 0.7, cloud));
        }
        // Three lines of hills. The middle one is the heart rate, oldest on the left, now on the right
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float rate = k == 1 ? wave(clamp(x / (2.0 * uAspect) + 0.5, 0.0, 1.0)) * 0.040 : 0.0;
          float h = (0.150 - fk * 0.046 + rate + (0.110 - fk * 0.028) * (fbm(vec3(x * (1.3 + fk * 0.9) + fk * 11.0, fk * 3.0, 0.0)) - 0.42)) * HILLS;
          vec3 hill = mix(dusk * 0.34, vec3(0.0012, 0.0022, 0.0045), 0.45 + fk * 0.26) + light * exp(-abs(x - SUNX) * 2.2) * 0.030 * (1.0 - fk * 0.3);
          hill = mix(hill, dusk * 0.75, exp(-max(0.0, y) * 26.0) * (0.55 - fk * 0.15) * (0.7 + uBreath * 0.5));
          c = mix(hill, c, smoothstep(-0.002 - blur * 0.02, 0.002 + blur * 0.02, y - h));
        }
        return c;
      }
    `,
    /* glsl */ `
      float y = q.y - (${o.horizon.toFixed(3)});
      if (y > 0.0) {
        col = above(vec2(q.x, y), 0.0);
      } else {
        float far = 1.0 / (0.05 - y);
        ${o.water ? /* glsl */ `
          vec2 w = vec2(q.x * far, far * 1.6);
          float a = noise(vec3(w * vec2(1.1, 1.0), uT * 0.16)) - 0.5, b = noise(vec3(w * vec2(3.1, 2.4) + 9.0, uT * 0.22)) - 0.5;
          float calm = mix(1.0, 0.28, uGoal);
          vec2 bend = vec2((a * 0.030 + b * 0.014) * calm, (a * 0.090 + b * 0.040) * calm) * (0.35 - y * 1.5);
          // Each beat crosses the water as one soft swell
          float reach = length(vec2(q.x * far, far - 2.6) * vec2(0.55, 1.0));
          for (int i = 0; i < 5; i++) { float dd = reach - uAges[i] * 3.0; bend.y += exp(-dd * dd * 2.2) * exp(-uAges[i] * 0.6) * 0.050 * (0.3 - y); }
          col = above(vec2(q.x, -y) + bend, 1.0) * mix(0.72, 0.30, smoothstep(0.0, -1.1, y));
          col += vec3(0.0010, 0.0028, 0.0065);
        ` : /* glsl */ `
          vec3 light = mix(vec3(0.24, 0.50, 0.95), vec3(1.40, 0.62, 0.14), uGold);
          vec2 w = vec2(q.x * far, far);
          float grass = fbm(vec3(w * vec2(2.2, 1.1), 1.0));
          col = vec3(0.0012, 0.0020, 0.0040) + light * (0.018 + 0.030 * grass) * exp(y * 3.5) * (0.35 + exp(-pow((q.x - SUNX) * 1.6, 2.0)));
        `}
      }
      col *= 0.95 + uBreath * 0.10;
    `
  );
}

/** Where the horizon falls in the view for a camera at height y looking at lookY from distance z. */
export const horizonOf = (y: number, lookY: number, z: number, fov = 36) =>
  (y - lookY) / z / Math.tan(((fov / 2) * Math.PI) / 180);
