/** Places for the glass sculptures to stand in, so none of them hangs in nothing. Each is used once. */

import { fullView } from '../livingGlassKit.ts';

/** For the ribbon: drifting mist that takes its light. */
export const createMist = () => fullView(
  {}, '', /* glsl */ `
    vec3 light = kindle(vec3(0.030, 0.120, 0.360), vec3(0.460, 0.190, 0.040), smoothstep(0.1, 0.9, uGold));
    vec2 w = vec2(q.x * 0.75 - uT * 0.035, q.y * 1.7);
    float a = fbm(vec3(w, uT * 0.02)), b = fbm(vec3(w * 2.3 + a * 1.8, uT * 0.03 + 4.0));
    float lane = exp(-q.y * q.y * mix(1.9, 3.2, uGoal));
    float swell = 0.0;
    for (int i = 0; i < 5; i++) { float d = q.x - 0.45 + uAges[i] * 1.1; swell += exp(-d * d * 5.0) * exp(-uAges[i] * 0.6); }
    float bank = smoothstep(0.36, 0.80, a * 0.6 + b * 0.5);
    col = vec3(0.0010, 0.0026, 0.0070) + light * bank * lane * (0.55 + uBreath * 0.25 + swell * 0.55) * smoothstep(1.9, 0.0, abs(q.x - 0.1));
    col += light * lane * 0.05;
  `
);

/** For the harp: a tall wood in fog, its trunks lit from between the strings. */
export const createWood = () => fullView(
  {}, '', /* glsl */ `
    vec3 cool = vec3(0.035, 0.150, 0.400), warm = vec3(0.620, 0.260, 0.055);
    float middle = exp(-q.x * q.x * 1.4);
    vec3 light = kindle(cool, warm, smoothstep(0.0, 0.8, uGold * 2.6 - abs(q.x) * 0.8));
    float drift = fbm(vec3(q.x * 0.9 + uT * 0.015, q.y * 1.3, uT * 0.02));
    col = light * (0.10 + 0.34 * middle) * (0.45 + 0.9 * drift) * (0.85 + uBreath * 0.25 + uPulse * 0.10);
    // Five ranks of trunks, far to near. Fog lies between the ranks and thickens with distance
    for (int k = 0; k < 5; k++) {
      float fk = float(k), many = 5.6 - fk * 1.02, floor_ = -0.30 - fk * 0.15 + 0.05 * noise(vec3(q.x * (1.6 - fk * 0.15), fk * 4.0, 1.0));
      float x = q.x * many + fk * 3.71 + sin(uT * 0.03) * 0.03 * fk, cell = floor(x);
      float at = 0.5 + (h21(vec2(cell, fk + 2.0)) - 0.5) * (0.40 - fk * 0.08), wide = (0.060 + 0.085 * h21(vec2(cell, fk + 9.0))) * (1.0 + fk * 0.16);
      wide = min(wide, 0.19); wide *= 1.0 + 0.7 * exp(-max(0.0, q.y - floor_) * 9.0) - 0.22 * q.y;
      float lean = (h21(vec2(cell, fk + 5.0)) - 0.5) * (0.32 - fk * 0.05);
      float d = (fract(x) - at - lean * q.y - 0.035 * sin(q.y * 2.6 + cell * 2.0)) / wide;
      float trunk = smoothstep(1.0, 0.90 - fk * 0.02, abs(d)) * step(0.28, h21(vec2(cell, fk + 15.0)));
      // A few bare limbs leave each trunk and climb
      float off = fract(x) - at - lean * q.y;
      for (int b = 0; b < 3; b++) {
        float fb = float(b), side = h21(vec2(cell + fb * 7.0, fk)) > 0.5 ? 1.0 : -1.0, from = 0.05 + fb * 0.28 + 0.22 * h21(vec2(cell, fb + fk * 3.0)), run = off * side;
        float climb = from + run * (0.55 + 0.5 * h21(vec2(cell, fb + 31.0))) + 0.05 * sin(run * 14.0 + cell);
        trunk = max(trunk, smoothstep(0.020, 0.009, abs(q.y - climb) + run * 0.018) * step(0.0, run) * smoothstep(0.52, 0.30, run) * step(0.28, h21(vec2(cell, fk + 15.0))));
      }
      trunk *= smoothstep(floor_ - 0.03, floor_ + 0.01, q.y);
      // The ground each rank stands on, lit from between the trees
      float soil = smoothstep(floor_ + 0.02, floor_ - 0.05, q.y);
      col = mix(col, light * (0.030 + 0.16 * middle * exp(-abs(q.y - floor_) * 6.0)) * (0.5 + 0.9 * fbm(vec3(q.x * 7.0, q.y * 26.0, fk))), soil * 0.75);
      float toward = sign(-q.x) * d;
      float bark = 0.6 + 0.7 * noise(vec3(x * 26.0, q.y * 5.0, fk));
      vec3 wood = light * (0.055 - fk * 0.009) + light * pow(clamp(toward, 0.0, 1.0), 3.0) * bark * middle * (0.10 + fk * 0.06);
      col = mix(col, wood, trunk);
      float low = fbm(vec3(q.x * 1.5 - uT * 0.02 * (fk + 1.0), q.y * 3.0, fk * 5.0 + uT * 0.02));
      col += light * smoothstep(0.35, 0.8, low) * (0.10 - fk * 0.016) * smoothstep(0.7, -0.9, q.y);
    }
  `
);

/** For the knot: above the weather, over a floor of cloud that its light falls on. */
export const createCloudSea = () => fullView(
  {}, /* glsl */ `
    float billow(vec2 w) {
      float n = 0.0, a = 0.5; vec3 p = vec3(w, uT * 0.02);
      for (int i = 0; i < 5; i++) { float v = 1.0 - abs(noise(p) * 2.0 - 1.0); n += a * (1.0 - v * v); a *= 0.52; p = p * 2.07 + 3.3; }
      return n;
    }
  `, /* glsl */ `
    vec3 light = kindle(vec3(0.040, 0.180, 0.520), vec3(0.900, 0.380, 0.080), smoothstep(0.0, 0.8, uGold * 1.9 - length(q) * 0.5));
    float edge = -0.10, y = q.y - edge;
    vec3 far_ = vec3(0.0060, 0.0210, 0.0620) + light * 0.045 * exp(-abs(q.x) * 0.8);
    col = mix(far_, vec3(0.0010, 0.0028, 0.0095), smoothstep(0.0, 0.75, y)) + vec3(0.75, 0.86, 1.05) * stars(q) * smoothstep(0.03, 0.4, y) * 0.65;
    col += light * exp(-dot(q, q) * 1.8) * 0.030;
    if (y < 0.04) {
      // Look down from above: enter at the cloud tops and step until the eye meets one
      float hit = 0.0, high = 0.0, fall = max(0.012, 0.02 - y) * 1.35, near = 0.95 / fall, was = near, over = 0.0; vec2 at = vec2(0.0);
      for (int i = 0; i <= 20; i++) {
        float t = near * (1.0 + float(i) / 20.0), ray = 1.9 - fall * t;
        float h = billow(vec2(q.x * t, t) * 0.62 + vec2(uT * 0.02, 0.0)) * 0.95;
        if (ray <= h) { hit = mix(was, t, over / max(1e-4, over + h - ray)); at = vec2(q.x * hit, hit); high = 1.9 - fall * hit; break; }
        over = ray - h; was = t;
      }
      if (hit > 0.0) {
        vec2 s = at * 0.62 + vec2(uT * 0.02, 0.0);
        vec2 lamp = normalize(vec2(0.0, 3.2) - at + 1e-3);
        float toward = clamp(0.5 + (high / 0.95 - billow(s + lamp * 0.10)) * 3.2, 0.0, 1.0);
        float reach = exp(-length(at - vec2(0.0, 3.2)) * 0.34);
        float deep = smoothstep(0.15, 0.75, high);
        vec3 c = vec3(0.0045, 0.0125, 0.0340) * (0.4 + deep) + light * reach * (0.06 + 0.62 * toward * deep) * (0.85 + uBreath * 0.20 + uPulse * 0.16);
        col = mix(c, far_, smoothstep(5.0, 27.0, hit));
      } else col = mix(col, far_, smoothstep(0.04, 0.0, y));
    }
  `
);

/** For the sand plate: the desert its sand came from, at night, with only the plate for light. */
export const createDunes = () => fullView(
  {}, '', /* glsl */ `
    vec3 light = kindle(vec3(0.035, 0.150, 0.420), vec3(0.760, 0.310, 0.060), smoothstep(0.0, 0.8, uGold * 1.7 - length(q) * 0.45));
    float sky = 0.60;
    col = mix(vec3(0.0045, 0.0150, 0.0430), vec3(0.0010, 0.0030, 0.0100), smoothstep(sky, 1.1, q.y)) + vec3(0.75, 0.86, 1.05) * stars(q) * 0.7 * smoothstep(sky, sky + 0.15, q.y);
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float crest = sky + 0.10 - fk * 0.17 - fk * fk * 0.035 + (0.05 + fk * 0.035) * sin(q.x * (2.6 - fk * 0.32) + fk * 2.3) + 0.03 * sin(q.x * 5.1 + fk * 4.0);
      float slope = (0.05 + fk * 0.035) * (2.6 - fk * 0.32) * cos(q.x * (2.6 - fk * 0.32) + fk * 2.3);
      float down = crest - q.y;
      if (down > 0.0) {
        float scale = 1.0 / (0.25 + fk * 0.22);
        // Wind has combed the near sand into ripples that follow each dune
        float comb = sin((down * 46.0 + q.x * 7.0 + 2.4 * noise(vec3(q * 3.0, fk))) * scale + fk);
        float grit = 0.75 + 0.5 * noise(vec3(q * 190.0, fk));
        float lee = clamp(0.5 + slope * sign(-q.x) * 1.6, 0.05, 1.0);
        float near = exp(-length((q - vec2(0.0, -0.05)) * vec2(0.75, 1.0)) * 1.1);
        col = vec3(0.0018, 0.0045, 0.0125) * (0.7 + lee) + light * near * (0.10 + 0.26 * lee) * (0.72 + 0.28 * comb * smoothstep(0.0, 0.12, down)) * grit * (0.85 + uBreath * 0.15 + uPulse * 0.18);
        col += light * exp(-down * 60.0) * near * 0.16;
      }
    }
  `
);

/** For the two suns: the cloud of dust and gas they were born from. */
export const createNursery = () => fullView(
  {}, '', /* glsl */ `
    vec2 w = q * 0.85 + vec2(uT * 0.003, 0.0);
    float a = fbm(vec3(w * 1.2, 1.0)), b = fbm(vec3(w * 2.6 + a * 2.2, 3.0)), c = fbm(vec3(w * 6.0 + b * 2.0, 7.0));
    float veil = smoothstep(0.34, 0.80, a * 0.45 + b * 0.45 + c * 0.18);
    float rift = smoothstep(0.50, 0.72, fbm(vec3(w * 1.9 + 9.0 - b, 5.0)));
    vec3 cool = mix(vec3(0.014, 0.075, 0.210), vec3(0.030, 0.150, 0.190), a), warm = mix(vec3(0.330, 0.110, 0.030), vec3(0.420, 0.220, 0.070), a);
    vec3 light = kindle(cool, warm, smoothstep(0.0, 0.9, uGold * 2.5 - length(q) * 0.6 - (a - 0.5)));
    col = vec3(0.0010, 0.0022, 0.0060) + light * (veil * 0.60 + 0.05) * (1.0 - rift * 0.85) * (0.85 + uBreath * 0.25);
    col += light * pow(veil, 4.0) * c * 0.8;
    col += vec3(0.75, 0.86, 1.05) * stars(q) * (0.5 + 0.5 * (1.0 - veil)) * 0.8;
  `
);
