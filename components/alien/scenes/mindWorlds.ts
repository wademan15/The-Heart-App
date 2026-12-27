/** Chamber IV as places: a cathedral window, an eclipse, and water that two songs meet in. */

import * as THREE from 'three';
import { clamp, fullView, smoothstep } from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

/** IV-B: a rose window. Its tracery is the ratio between this beat and the last, tied around twelve points. */
export function buildRoseWindow(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uStep: { value: 7 }, uTurn: { value: 0 } },
    /* glsl */ `
      uniform float uStep, uTurn;
      const float PI2 = 6.2831853;
      // Every strand of the star, counted: which side of each one we are on names the pane
      vec3 star(vec2 p, float R, float step, float turn) {
        float near = 1e3, count = 0.0, id = 0.0;
        for (int i = 0; i < 12; i++) {
          float a = (float(i) / 12.0 + turn) * PI2, b = (float(i) + step) / 12.0 * PI2 + turn * PI2;
          float m = 0.5 * (a + b), c = R * cos(0.5 * (b - a));
          float d = dot(p, vec2(cos(m), sin(m))) - c;
          near = min(near, abs(d));
          float side = step < 6.0 ? smoothstep(-0.0005, 0.0005, d) : smoothstep(-0.0005, 0.0005, -d);
          count += side; id += side * (float(i) + 1.0);
        }
        return vec3(near, count, id);
      }
      vec3 glass(float key, float r, float gold, float lamp) {
        float a = fract(sin(key * 12.9898) * 43758.5453), b = fract(a * 57.31);
        vec3 cool = mix(vec3(0.010, 0.060, 0.330), vec3(0.030, 0.330, 0.780), a);
        cool = mix(cool, vec3(0.42, 0.74, 1.05), step(0.80, b) * 0.75);
        vec3 warm = mix(vec3(0.420, 0.055, 0.010), vec3(1.050, 0.400, 0.030), a);
        warm = mix(warm, vec3(1.35, 0.95, 0.42), step(0.76, b) * 0.8);
        // Some sapphire always stays, so the gold has something to shine against
        // Each pane turns whole, one kind after another
        float turn_ = fract(a * 7.13) * 0.62 + 0.14;
        float turnGold = smoothstep(turn_, turn_ + 0.10, gold) * (0.06 + 0.94 * step(0.26, b));
        return kindle(cool, warm, turnGold) * lamp;
      }
      vec3 window(vec2 p, float soft) {
        float r = length(p), ang = atan(p.y, p.x) / PI2;
        vec3 c = vec3(0.0);
        float lamp = (0.55 + 0.30 * uBreath) * (0.70 + 0.55 * fbm(vec3(p * 2.2, uT * 0.05)));
        for (int i = 0; i < 5; i++) { float d = r - uAges[i] * 0.55; lamp += exp(-d * d * 60.0) * exp(-uAges[i] * 0.7) * 0.75; }
        float grain = 0.78 + 0.34 * noise(vec3(p * 46.0, 2.0)) + 0.10 * noise(vec3(p * 120.0, 5.0));
        float edge;
        if (r < 0.60) {
          vec3 s = star(p, 0.60, uStep, uTurn);
          edge = s.x;
          c = glass(s.y * 3.0 + 1.0 + floor(mod(s.z, 2.0)) * 0.0, r / 1.0, uGold, lamp);
          edge = min(edge, abs(r - 0.60));
        } else {
          // Twelve tall lights with pointed heads, then the rim, which is cut to the heart rate
          float k = fract(ang * 12.0 + 0.5 - uTurn * 12.0) - 0.5;
          float n = floor(ang * 12.0 + 0.5 - uTurn * 12.0);
          float side = k * PI2 / 12.0 * r, half_ = PI2 / 24.0 * r;
          float u = fract(ang + 0.25);
          float ringR = 0.905 + wave(u) * 0.022 * smoothstep(1.0, 0.94, u);
          float head = r - (0.845 - pow(abs(k) * 2.0, 1.8) * 0.135);
          float bar = abs(fract((r - 0.60) / 0.082) - 0.5) * 0.082;
          if (head < 0.0) {
            float mid = abs(side) - 0.012 - 0.03 * smoothstep(0.60, 0.80, r);
            float row = floor((r - 0.60) / 0.082);
            c = mid < 0.0 ? glass(91.0 + mod(row + n, 2.0) * 3.0, r / 1.0, uGold, lamp * 1.15) : glass(40.0 + mod(row + step(0.0, k), 3.0) * 7.0, r / 1.0, uGold, lamp);
            edge = min(min(-head, half_ - abs(side)), min(abs(mid), min(r - 0.60, 0.041 - bar + 0.0)));
          } else {
            c = glass(r < ringR ? 70.0 : 77.0, r / 1.0, uGold, lamp * (0.75 + 0.9 * exp(-pow((r - ringR) / 0.012, 2.0))));
            edge = min(min(head, abs(r - ringR)), abs(r - 0.955));
          }
        }
        float pane = mix(smoothstep(0.0030, 0.0072, edge), 0.7, soft);
        c *= grain * pane * mix(0.40, 1.0, smoothstep(0.04, 0.24, r));
        c += c * exp(-edge * 60.0) * 0.35 * pane;
        c *= smoothstep(0.962, 0.955, r);
        // The heart sits at the centre
        vec3 hot = mix(vec3(0.6, 0.9, 1.35), vec3(1.7, 1.1, 0.42), uGold);
        c += hot * (exp(-r * r * 1100.0) * (0.55 + uPulse * 0.5) + exp(-r * r * 90.0) * 0.07);
        return c;
      }
    `,
    /* glsl */ `
      // Standing on the floor of a dark nave, a little to one side, with the window above
      q /= min(1.0, uAspect * 0.72);
      vec3 eye = vec3(-1.75 + 0.10 * sin(uT * 0.05), 0.10, 3.75);
      vec3 ahead = normalize(vec3(0.42, -0.30, 0.0) - eye), right = normalize(cross(ahead, vec3(0.0, 1.0, 0.0))), up = cross(right, ahead);
      vec3 ray = normalize(ahead + (right * q.x + up * q.y) * 0.425);
      const vec3 HUB = vec3(0.0, 0.26, 0.0);
      const float FLOOR = -1.02, SIZE = 1.02;
      // Which way daylight falls in: down and toward us
      const vec3 FALL = vec3(0.22, -1.05, 1.0);
      vec3 cool = vec3(0.05, 0.21, 0.56), warm = vec3(0.90, 0.40, 0.08);
      vec3 spill = kindle(cool, warm, smoothstep(0.35, 0.9, uGold));
      float toWall = -eye.z / ray.z, toFloor = (FLOOR - eye.y) / ray.y;
      bool onFloor = ray.y < 0.0 && (toFloor < toWall || ray.z >= 0.0);
      vec3 at = eye + ray * (onFloor ? toFloor : toWall);
      if (onFloor) {
        // The whole window lies on the stones, stretched long by the slant of the light
        vec2 back = (at - FALL * at.z).xy - HUB.xy;
        vec2 p = back / SIZE;
        float slab = min(abs(fract(at.x * 1.7) - 0.5), abs(fract(at.z * 1.7 + 0.5 * floor(at.x * 1.7 + 0.5)) - 0.5));
        float stone = 0.62 + 0.45 * fbm(vec3(at.xz * 3.0, 1.0)) + 0.15 * noise(vec3(at.xz * 40.0, 2.0));
        stone *= 0.55 + 0.45 * smoothstep(0.004, 0.016, slab);
        vec3 thrown = length(p) < 0.97 ? window(p, 0.8) : vec3(0.0);
        col = vec3(0.0044, 0.0062, 0.0105) * stone + spill * stone * exp(-max(0.0, length(p) - 0.9) * 1.6) * 0.020 + thrown * stone * 0.62;
      } else {
        vec2 p = (at - HUB).xy / SIZE;
        float r = length(p);
        // The stone is as thick as an arm: the tracery's far edge shows beside its near one
        vec2 through = (at + ray * 0.075 / abs(ray.z) - HUB).xy / SIZE;
        float block = min(abs(fract(at.y * 2.6) - 0.5), abs(fract(at.x * 1.3 + 0.5 * floor(at.y * 2.6 + 0.5)) - 0.5));
        float stone = (0.55 + 0.6 * fbm(vec3(at.xy * 4.0, 3.0))) * mix(0.62, 1.0, smoothstep(0.0, 0.03, block));
        col = vec3(0.0050, 0.0072, 0.0125) * stone;
        // Light catches the thickness of the round opening
        float cut = smoothstep(1.05, 0.965, r);
        if (length(through) < 0.962) { col = window(through, 0.0) * smoothstep(1.02, 0.99, r); }
        else if (r < 1.02) col += spill * (0.10 + 0.25 * cut) * stone;
        // Ribs of the arch around it
        float rib = exp(-pow((r - 1.10) / 0.022, 2.0)) + 0.6 * exp(-pow((r - 1.20) / 0.016, 2.0));
        col += spill * rib * 0.035 * (0.6 + 0.4 * dot(normalize(p), vec2(0.6, 0.8))) + spill * stone * exp(-max(0.0, r - 1.0) * 2.2) * 0.050;
      }
      // Dust in the long beams between the glass and the floor
      float reach = min(onFloor ? toFloor : toWall, 6.0), beam = 0.0;
      for (int i = 0; i < 9; i++) {
        vec3 s = eye + ray * reach * (float(i) + 0.5) / 9.0;
        vec2 b = ((s - FALL * s.z).xy - HUB.xy) / SIZE;
        float n = noise(vec3(b * 5.5, 4.0)) * noise(vec3(b * 13.0, 9.0));
        beam += smoothstep(1.0, 0.75, length(b)) * step(0.0, s.z) * n;
      }
      col += spill * beam / 9.0 * reach * 0.17 * (0.70 + uBreath * 0.55);
    `
  );
  group.add(view.mesh);
  let step = 7;
  return {
    group, camera: { z: 9 }, center: [0, 0.5], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      const target = clamp(12 * Math.log2(clamp(f.harmonicRatio || 1.5, 1.05, 2)), 1.5, 8.5);
      step = L.reset ? target : step + (target - step) * (1 - Math.exp(-L.dt * 0.35));
      view.uniforms.uStep.value = step;
      view.uniforms.uTurn.value = L.t * 0.0016;
    }
  };
}

/** IV-C: an eclipse. While you hold, clouds hide it. Let go, and the moon stands where your five seconds landed. */
export function buildEclipse(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uSlide: { value: 0.6 }, uVeil: { value: 0 }, uNext: { value: 0 } }, 'uniform float uSlide, uVeil, uNext;',
    /* glsl */ `
      q /= min(1.0, uAspect * 1.25);
      vec2 c = vec2(0.0, 0.10);
      vec2 p = q - c;
      float R = 0.36;
      vec2 moon = vec2(0.80, 0.42) * -uSlide;
      float off = length(moon);
      float total = smoothstep(0.075, 0.0, off);
      float r = length(p), m = length(p - moon);
      float ang = atan(p.y, p.x);
      vec2 dir = p / max(r, 1e-4);
      vec3 cool = vec3(0.34, 0.62, 1.10), warm = vec3(1.60, 0.82, 0.24);
      vec3 tone = kindle(cool, warm, total);
      col = mix(vec3(0.004, 0.012, 0.034), vec3(0.010, 0.006, 0.008), total) * (1.2 - q.y * 0.5);
      // Stars come out as the day goes dark
      col += vec3(0.8, 0.9, 1.1) * stars(q) * (0.10 + total * 0.55) * step(R, r);
      // Corona: silk drawn out along the sun's field, breathing
      float h = max(0.0, r - R);
      float poles = 0.55 + 0.45 * abs(cos(ang * 1.0 + 0.35));
      float silk = fbm(vec3(dir * 3.4, h * 0.9 - uT * 0.02));
      float thread = pow(noise(vec3(dir * 21.0 + silk * 1.6, h * 1.3 - uT * 0.03)), 2.0) * 0.8 + pow(noise(vec3(dir * 52.0 + silk * 2.0, h * 2.0)), 2.6) * 0.7;
      float reach = (0.16 + 0.26 * silk * poles) * (0.85 + uBreath * 0.40);
      float corona = exp(-h / reach) * (0.30 + thread * 1.25);
      for (int i = 0; i < 5; i++) { float d = h - uAges[i] * 0.42; corona += exp(-d * d * 22.0) * exp(-uAges[i] * 1.4) * thread * 0.16; }
      float seen = mix(0.10, 1.0, total);
      col += tone * corona * seen * step(R * 0.98, max(r, m)) * mix(0.95, 0.68, total);
      col += tone * exp(-r * r * 2.6) * (0.10 + total * 0.03);
      // The face of the sun, and the moon crossing it
      float face = smoothstep(R + 0.003, R - 0.003, r);
      float shade = smoothstep(R * 1.012 - 0.003, R * 1.012 + 0.003, m);
      float limb = sqrt(max(0.0, 1.0 - r * r / (R * R)));
      vec3 sun = mix(vec3(0.62, 1.05, 1.75), vec3(1.15, 0.62, 0.18), total) * (0.55 + 0.75 * limb) * (0.86 + 0.24 * fbm(vec3(p * 9.0, uT * 0.03)));
      col = mix(col, sun, face * shade);
      float disc = 1.0 - shade;
      // Off the sun the moon is only sky; you see it by what it hides
      vec3 rock = mix(col * 0.55, vec3(0.0015, 0.0020, 0.0035), max(total, face));
      col = mix(col, rock, disc * max(face, total));
      col += tone * exp(-abs(m - R * 1.012) * 95.0) * total * (0.55 + uPulse * 0.25) * step(R, m);
      // The diamond: last light through a lunar valley, just off perfect
      vec2 gem = normalize(vec2(0.80, 0.42)) * R * sign(uSlide + 1e-5);
      float g = length(p - gem);
      float diamond = smoothstep(0.012, 0.045, off) * smoothstep(0.16, 0.06, off);
      col += vec3(1.2, 1.1, 0.95) * diamond * (exp(-g * g * 900.0) * 1.8 + exp(-g * 14.0) * 0.35);
      // Prominences, small and red, only at totality
      float flare = pow(noise(vec3(dir * 6.0, 8.0)), 5.0) * exp(-h * 38.0) * step(R * 1.012, m);
      col += vec3(1.5, 0.28, 0.12) * flare * total * 3.0;
      // Clouds while you count, so nothing on the sky can tell you the time
      float cloud = fbm(vec3(q * 1.5 + vec2(uT * 0.03, 0.0), uT * 0.03));
      vec3 mist = mix(vec3(0.0025, 0.0065, 0.017), vec3(0.018, 0.046, 0.098), pow(cloud, 1.8)) * (0.75 + uBreath * 0.45);
      mist += cool * exp(-r * r * 5.0) * 0.07 * (0.8 + uBreath * 0.5);
      col = mix(col, mist, uVeil);
    `
  );
  group.add(view.mesh);
  let slide = 0.6;
  let veil = 0;
  return {
    group, camera: { z: 9 }, center: [0, 0.3], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      const holding = f.holdDurationSec > 0;
      veil += ((holding ? 1 : 0) - veil) * (L.reset ? 1 : 1 - Math.exp(-L.dt * (holding ? 3.2 : 2.6)));
      const miss = clamp(1 - f.lastHoldRatio, -1, 1);
      // Within a quarter second of five, the moon covers the sun
      const target = Math.sign(miss) * Math.max(0, Math.abs(miss) - 0.05) * 1.9;
      if (!holding) slide += (target - slide) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 0.9));
      view.uniforms.uSlide.value = slide;
      view.uniforms.uVeil.value = veil * 0.97;
    }
  };
}

/** IV-D: light on the floor of a clear pool. The heart rings it from the middle, the voice from the edge, and in tune they weave one figure. */
export function buildWaterSong(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uVoice: { value: 0 }, uTone: { value: 0.5 }, uJoin: { value: 0 } },
    /* glsl */ `
      uniform float uVoice, uTone, uJoin;
      // How the surface gathers light over a place on the bottom: many waves of one voice crossing
      float weave(vec2 w, float k, float seed) {
        float loose = 1.0 - uJoin * 0.74;
        w += 0.050 * (0.35 + loose) * (vec2(noise(vec3(w * 2.1, uT * 0.17 + seed)), noise(vec3(w * 2.1 + 7.0, uT * 0.17 + seed))) - 0.5) * 2.0;
        w += 0.16 * loose * (vec2(noise(vec3(w * 0.9 + 3.0, uT * 0.10)), noise(vec3(w * 0.9 + 13.0, uT * 0.10))) - 0.5) * 2.0;
        float s = 0.0;
        for (int i = 0; i < 6; i++) {
          float fi = float(i), a = fi * 0.5235988 + 0.2 + seed + loose * 0.4 * sin(fi * 2.7 + 0.6);
          s += cos(dot(w, vec2(cos(a), sin(a))) * k * (1.0 + loose * 0.22 * sin(fi * 4.1 + 1.0)) + loose * fi * 1.7 + 0.25 * sin(uT * 0.21 + fi));
        }
        return abs(s) * 0.408;
      }
    `,
    /* glsl */ `
      // Looking down through clear water at a floor of sand. All the light there is has come through the surface
      float swell = 0.0;
      // A beat passes under it all as one soft swell from corner to corner
      for (int i = 0; i < 5; i++) { float d = dot(q, vec2(0.80, 0.60)) + 2.0 - uAges[i] * 1.5; swell += exp(-d * d * 5.0) * exp(-uAges[i] * 0.35); }
      vec2 w = q * (1.0 - swell * 0.012) + vec2(2.37, 1.31);
      float k = mix(15.0, 22.0, uTone);
      float a = weave(w, k, 0.0), b = weave(w * 1.07 + 0.31, k * 0.5, 1.1);
      // Bright threads where the waves cancel, soft light around them
      float thin = mix(4.2, 8.5, uJoin);
      float net = exp(-a * thin) + 0.45 * exp(-b * thin * 0.9), haze = exp(-a * 1.7) * 0.6 + exp(-b * 1.6) * 0.4;
      float middle = length(q * vec2(0.62, 0.9));
      float g = smoothstep(0.0, 0.30, uGold * 1.55 - middle - (b - 0.5) * 0.16);
      vec2 slope = vec2(b - 0.4);
      vec2 bed = q * 1.4 + slope * 0.05;
      float rib = 0.5 + 0.5 * sin(dot(bed, vec2(4.0, 19.0)) + fbm(vec3(bed * 1.7, 2.0)) * 9.0);
      float grit = 0.72 + 0.34 * noise(vec3(bed * 90.0, 1.0)) + 0.20 * rib;
      vec3 deep = kindle(vec3(0.002, 0.026, 0.080), vec3(0.075, 0.026, 0.005), g);
      vec3 body = kindle(vec3(0.012, 0.150, 0.420), vec3(0.620, 0.230, 0.030), g);
      vec3 hot = kindle(vec3(0.360, 0.780, 1.150), vec3(1.450, 0.900, 0.310), g);
      float sung = (0.30 + uVoice * 0.70) * (0.55 + uJoin * 0.45);
      col = (deep * 0.55 + body * 0.26 * haze * sung) * grit;
      col += (body * 0.55 * net + hot * 0.62 * net * net) * mix(grit, 1.0, 0.4) * sung * (1.0 + swell * 0.7);
      col *= mix(1.0, 0.22, smoothstep(0.35, 1.25, middle)) * (0.88 + uBreath * 0.20);
    `
  );
  group.add(view.mesh);
  let level = 0;
  let tone = 0.5;
  return {
    group, camera: { z: 9 }, center: [0, 0], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      level += (clamp(f.voiceLevel, 0, 1) - level) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 2));
      tone += (clamp(f.voiceFormant, 0, 1) - tone) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 0.6));
      view.uniforms.uVoice.value = level;
      view.uniforms.uTone.value = tone;
      view.uniforms.uJoin.value = smoothstep(0.2, 0.88, L.goal);
    }
  };
}
