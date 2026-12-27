/**
 * Where the harp stands: the stage of an old opera house, seen from behind the player. The house is dark
 * and empty while the heart is scattered; lamps come on box by box, from the middle out, as it comes in tune.
 * The room is drawn through the scene's own camera, so the harp and the boards under it share one space.
 */

import * as THREE from 'three';
import { fullView } from '../livingGlassKit.ts';

/** Height of the stage boards in the scene. */
export const STAGE_Y = -2.3;

export function createHall() {
  const hall = fullView(
    { uEye: { value: new THREE.Vector3() }, uRay: { value: new THREE.Matrix3() }, uFoot: { value: new THREE.Vector3() } },
    /* glsl */ `
      uniform vec3 uEye, uFoot; uniform mat3 uRay;
      const float BOARDS = ${STAGE_Y.toFixed(2)}, EDGE = -3.4, PIT = -5.6, DEEP = -12.0, TIER = 3.25, BOXES = 44.0;
      // Distance to the far side of an upright round wall
      float round_(vec3 o, vec3 d, float r) {
        vec2 p = vec2(o.x, o.z - DEEP), v = d.xz; float a = dot(v, v), b = dot(p, v), c = dot(p, p) - r * r, h = b * b - a * c;
        return h < 0.0 ? -1.0 : (-b + sqrt(h)) / a;
      }
      float warmth(float away) { return smoothstep(0.0, 0.7, uGold * 2.0 - away * 1.1); }
      vec3 lamp(float away) { return kindle(vec3(0.10, 0.30, 0.78), vec3(1.25, 0.62, 0.20), warmth(away)); }
      vec3 house(vec3 o, vec3 d, float soft) {
        vec3 dark = vec3(0.0016, 0.0040, 0.0105);
        float t = round_(o, d, 13.0);
        if (t < 0.0) return dark;
        vec3 p = o + d * t;
        float lift = p.y - (PIT + 2.1);
        if (lift < 0.0) {
          float a = atan(p.x, -(p.z - DEEP)), away = abs(a) * 0.72, s = (PIT - o.y) / min(d.y, -1e-3);
          // Under the lowest boxes the wall runs down plain to the stalls
          if (s > t) return dark + lamp(away) * 0.030 * (0.35 + 0.65 * smoothstep(-2.1, 0.0, lift));
          // The stalls: curved rows of empty seats, their backs just catching the light
          p = o + d * s;
          float deep = -p.z, row = deep * 1.15 - p.x * p.x * 0.035, line = fract(row), seat = fract(p.x * 1.25 + 0.5 * floor(row));
          float back = smoothstep(0.10, 0.45, line) * smoothstep(0.95, 0.60, line) * smoothstep(0.02, 0.20, seat) * smoothstep(0.98, 0.80, seat);
          back = mix(back, 0.35, max(soft, smoothstep(10.0, 20.0, deep))) * smoothstep(0.35, 0.50, abs(p.x));
          return dark + lamp(away) * (0.012 + 0.10 * back) * exp(-max(0.0, 12.0 - deep) * 0.10);
        }
        float n = floor(lift / TIER), y = lift - n * TIER, a = atan(p.x, -(p.z - DEEP)), away = abs(a) * 0.72 + n * 0.10;
        vec3 light = lamp(away);
        if (n > 3.5) {
          // The painted ceiling, lost in the dark above the top tier
          return dark + light * 0.045 * exp(-(lift - 4.0 * TIER) * 0.30) * (0.5 + 0.7 * fbm(vec3(a * 5.0, lift * 0.7, 2.0)));
        }
        float cell = a * BOXES / 6.28318, id = floor(cell), at = fract(cell) - 0.5, some = h21(vec2(id, n + 3.0));
        // A lamp on every box front. Each beat runs round the house from the middle
        float ripple = 0.0;
        for (int i = 0; i < 5; i++) { float w = abs(a) - uAges[i] * 0.55; ripple += exp(-w * w * 14.0) * exp(-uAges[i] * 0.8); }
        float on = mix(0.16 + 0.20 * some, 1.0, smoothstep(0.0, 0.5, uGoal * 1.7 - away * 0.8 - some * 0.35)) * (0.86 + uBreath * 0.14 + ripple * 0.45);
        vec2 g = vec2(at * 1.75, y - 1.02);
        float bulb = exp(-dot(g, g) * mix(260.0, 24.0, soft)) * mix(2.6, 0.5, soft), halo = exp(-length(g) * 4.2) * 0.34;
        vec3 c;
        if (y < 1.12) {
          // The curved balcony front: plaster with raised panels and a gilt rail
          float bow = sin(clamp(y / 1.12, 0.0, 1.0) * 3.14159);
          vec2 pan = vec2(abs(at) - 0.36, abs(y - 0.52) - 0.24); float panel = max(pan.x * 1.6, pan.y), bead = smoothstep(0.045, 0.015, abs(panel));
          float swag = smoothstep(0.05, 0.015, abs(y - 0.40 - at * at * 1.5)) * step(abs(at), 0.30);
          float rail = smoothstep(0.07, 0.03, abs(y - 1.06)) + smoothstep(0.05, 0.02, abs(y - 0.06)) * 0.6;
          c = dark + light * on * (0.050 + 0.075 * bow + (bead * 0.10 + swag * 0.09) * (1.0 - soft) + rail * 0.20) * (0.55 + 0.9 * exp(-abs(at) * 2.6));
        } else {
          // Inside the box: a dim room between two pillars, with its curtains tied back
          float q = (y - 1.12) / (TIER - 1.12), arch = 0.40 * sqrt(max(0.0, 1.0 - pow(max(0.0, q - 0.55) / 0.42, 2.0)));
          float inside = smoothstep(-0.012 - soft * 0.05, 0.012 + soft * 0.05, arch - abs(at));
          float drape = smoothstep(0.17 + 0.16 * q * q, 0.40, abs(at) + 0.05 * (1.0 - q));
          float fold = 0.55 + 0.45 * sin(abs(at) * 120.0 + q * 3.0);
          vec3 room = dark * 0.8 + light * on * (0.050 * exp(-q * 1.6) + drape * mix(fold, 0.6, soft) * 0.050);
          vec3 stone = dark + light * on * (0.075 + 0.05 * smoothstep(0.42, 0.5, abs(at))) * (1.0 - 0.55 * q);
          c = mix(stone, room, inside);
        }
        c += light * on * (bulb + halo * 0.42);
        // Air between here and there
        return c * 0.80 * exp(-n * 0.10);
      }
    `,
    /* glsl */ `
      vec3 d = normalize(uRay * vec3(q, -1.0)), o = uEye;
      float down = (BOARDS - o.y) / min(d.y, -1e-4);
      vec3 p = o + d * down;
      if (d.y < 0.0 && p.z > EDGE) {
        // The boards: long planks running out toward the house, worn and waxed
        float plank = p.x / 0.46, id = floor(plank), cut = p.z / 3.4 + h21(vec2(id, 4.0)), len = floor(cut);
        float seam = min(min(fract(plank), 1.0 - fract(plank)) * 0.46, min(fract(cut), 1.0 - fract(cut)) * 3.4), blur = 0.004 + down * 0.0011;
        float gap = smoothstep(0.004, 0.004 + blur * 2.0, seam), tone = 0.72 + 0.5 * h21(vec2(id, len));
        float grain = 0.7 + 0.6 * fbm(vec3(p.x * 16.0, p.z * 1.1 + id * 7.0, len));
        vec2 off = p.xz - uFoot.xz; float r2 = dot(off * vec2(0.85, 1.0), off * vec2(0.85, 1.0));
        vec3 glow = kindle(vec3(0.050, 0.200, 0.560), vec3(0.900, 0.420, 0.110), smoothstep(0.0, 0.8, uGold * 1.9 - sqrt(r2) * 0.16));
        float pool = exp(-r2 * 0.115) * (0.21 + uBreath * 0.05 + uPulse * 0.05) + 0.035;
        // The harp's own foot shades the boards it stands on
        vec2 under = off / vec2(0.78, 0.40); pool *= 1.0 - 0.80 * exp(-dot(under, under) * 1.3);
        col = vec3(0.0014, 0.0030, 0.0075) + glow * pool * tone * grain * gap;
        // And the house shows in the wax
        vec3 up = normalize(vec3(d.x + (noise(p * vec3(9.0, 1.0, 2.0)) - 0.5) * 0.030, -d.y, d.z));
        float shine = 0.10 + 0.60 * pow(1.0 - max(0.0, -d.y), 5.0);
        col += house(vec3(p.x, BOARDS, p.z), up, 1.0) * shine * gap;
        col += glow * smoothstep(0.10, 0.0, p.z - EDGE) * 0.18;
      } else {
        col = house(o, d, 0.0);
        // The front curtain, drawn aside
        float s = (EDGE + 0.5 - o.z) / d.z; vec3 w = o + d * s;
        float hem = 4.9 + 0.16 * sin(w.y * 0.8) + max(0.0, w.y) * -0.08, in_ = smoothstep(0.0, 0.03, abs(w.x) - hem);
        float fold = 0.5 + 0.5 * sin(abs(w.x) * 13.0 + 0.8 * sin(w.y * 0.35) + uT * 0.05);
        vec3 glow = kindle(vec3(0.030, 0.120, 0.360), vec3(0.560, 0.150, 0.045), smoothstep(0.1, 0.9, uGold));
        col = mix(col, vec3(0.0012, 0.0028, 0.0070) + glow * (0.12 + 0.88 * pow(fold, 1.6)) * 0.19 * exp(-max(0.0, w.y - BOARDS) * 0.20), in_);
      }
      // A soft light from above, with dust in it
      float beam = exp(-pow((q.x + 0.02) / (0.30 + (1.0 - q.y) * 0.24), 2.0) * 1.6) * smoothstep(-1.0, 1.1, q.y);
      col += kindle(vec3(0.030, 0.120, 0.340), vec3(0.420, 0.200, 0.060), smoothstep(0.1, 0.9, uGold)) * beam * 0.060 * (0.6 + 0.8 * fbm(vec3(q * 2.2, uT * 0.03)));
    `
  );
  hall.mesh.onBeforeRender = (_r, _s, camera) => {
    const cam = camera as THREE.PerspectiveCamera, tall = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const e = cam.matrixWorld.elements;
    hall.uniforms.uEye.value.setFromMatrixPosition(cam.matrixWorld);
    hall.uniforms.uRay.value.set(e[0] * tall, e[4] * tall, e[8], e[1] * tall, e[5] * tall, e[9], e[2] * tall, e[6] * tall, e[10]);
  };
  return hall;
}
