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
        float turnGold = smoothstep(r * 0.75 - 0.10, r * 0.75 + 0.16, gold * 1.05) * (0.10 + 0.90 * step(0.26, b));
        return mix(cool, warm, turnGold) * lamp;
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
          c = glass(s.y * 3.0 + 1.0 + floor(mod(s.z, 2.0)) * 0.0, r / 0.86, uGold, lamp);
          edge = min(edge, abs(r - 0.60));
        } else {
          // Twelve petals, then the outer ring that carries the heart rate
          float k = fract(ang * 12.0 + 0.5 - uTurn * 12.0) - 0.5;
          float n = floor(ang * 12.0 + 0.5 - uTurn * 12.0);
          vec2 cell = vec2(k * PI2 / 12.0 * r, r - 0.705);
          // Pointed lights, each split by a mullion
          float petal = length(vec2(abs(cell.x) + 0.030, cell.y)) - 0.104;
          float u = fract(ang + 0.25);
          float ringR = 0.835 + wave(u) * 0.018 * smoothstep(1.0, 0.94, u);
          if (r < 0.812) {
            c = petal < 0.0 ? glass(40.0 + mod(n + 12.0, 3.0) * 7.0 + step(0.0, cell.x) * 3.0, r / 0.86, uGold, lamp * 1.1) : glass(70.0 + step(0.0, cell.y) * 5.0, r / 0.86, uGold, lamp * 0.6);
            edge = min(petal < 0.0 ? min(-petal, abs(cell.x)) : petal, min(abs(r - 0.60), abs(r - 0.812)));
          } else {
            float seg = fract(ang * 48.0) - 0.5;
            c = glass(120.0 + mod(floor(ang * 48.0) + 48.0, 4.0), r / 0.86, uGold, lamp * (0.8 + 0.8 * exp(-pow((r - ringR) / 0.010, 2.0))));
            edge = min(min(abs(r - 0.812), abs(r - 0.872)), (0.5 - abs(seg)) * PI2 / 48.0 * r);
          }
        }
        float pane = mix(smoothstep(0.0036, 0.0088, edge), 0.7, soft);
        c *= grain * pane * mix(0.40, 1.0, smoothstep(0.04, 0.24, r));
        c += c * exp(-edge * 60.0) * 0.35 * pane;
        c *= smoothstep(0.878, 0.868 - soft * 0.1, r);
        // The heart sits at the centre
        vec3 hot = mix(vec3(0.6, 0.9, 1.35), vec3(1.7, 1.1, 0.42), uGold);
        c += hot * (exp(-r * r * 1100.0) * (0.55 + uPulse * 0.5) + exp(-r * r * 90.0) * 0.07);
        return c;
      }
    `,
    /* glsl */ `
      q /= min(1.0, uAspect * 1.10);
      vec2 c = vec2(0.0, 0.17);
      float size = 0.90;
      vec2 p = (q - c) / size;
      float floorY = -0.70;
      vec3 stone = vec3(0.0035, 0.0045, 0.0075);
      if (q.y > floorY) {
        float r = length(p);
        float carve = exp(-abs(r - 0.905) * 90.0) * 0.5 + exp(-abs(r - 0.955) * 120.0) * 0.3;
        vec3 spill = mix(vec3(0.05, 0.18, 0.46), vec3(0.62, 0.24, 0.045), uGold);
        col = stone * (0.7 + 0.5 * noise(vec3(q * 9.0, 0.0))) + spill * (carve * 0.16 + exp(-max(0.0, r - 0.88) * 5.0) * 0.055 * step(0.88, r));
        // Piers rising either side
        float pier = smoothstep(0.30, 0.0, abs(abs(q.x) - 1.42)) ;
        col += spill * pier * 0.018 * (0.6 + 0.4 * cos(q.x * 90.0));
        if (r < 0.88) col = window(p, 0.0);
      } else {
        // The window falls across the floor
        float z = 1.0 / (floorY - q.y + 0.055);
        vec2 f = vec2(q.x * z * 0.105, (z - 3.2) * 0.075);
        float along = (z - 8.0) / 11.0;
        vec2 fp = vec2(q.x * z / 9.5, along * 1.25);
        // Light through old glass lands soft
        vec3 pool = vec3(0.0);
        for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + h21(q * 91.0) * 1.05; vec2 o = fp + vec2(cos(a), sin(a)) * (0.05 + 0.07 * h21(q * 53.0 + float(i))); pool += window(o, 1.0) * smoothstep(0.90, 0.60, length(o)); }
        pool *= 0.045;
        float slab = smoothstep(0.02, 0.0, abs(fract(q.x * z * 0.35) - 0.5) - 0.485) ;
        col = stone * 0.7 + pool * (0.35 + 0.65 * noise(vec3(q.x * z * 1.3, z * 1.3, 0.0)));
        col *= 0.9 + 0.1 * slab;
      }
      // Dust hanging in the shafts of light
      vec2 from = q - vec2(0.0, 0.25);
      float shaft = noise(vec3(atan(from.x, -from.y + 1.9) * 26.0, uT * 0.04, 1.0));
      vec3 beam = mix(vec3(0.05, 0.20, 0.50), vec3(0.70, 0.30, 0.06), uGold);
      col += beam * pow(shaft, 2.5) * smoothstep(0.75, -0.55, q.y) * smoothstep(1.25, 0.2, abs(q.x)) * 0.10 * (0.6 + uBreath * 0.7);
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
      vec3 tone = mix(cool, warm, total);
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
      col += tone * corona * seen * step(R * 0.98, max(r, m)) * 0.95;
      col += tone * exp(-r * r * 2.6) * (0.10 + total * 0.12);
      // The face of the sun, and the moon crossing it
      float face = smoothstep(R + 0.003, R - 0.003, r);
      float shade = smoothstep(R * 1.012 - 0.003, R * 1.012 + 0.003, m);
      float limb = sqrt(max(0.0, 1.0 - r * r / (R * R)));
      vec3 sun = mix(vec3(0.42, 0.80, 1.45), vec3(1.15, 0.62, 0.18), total) * (0.55 + 0.75 * limb) * (0.86 + 0.24 * fbm(vec3(p * 9.0, uT * 0.03)));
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
      // Land below, with a line of dawn all the way round
      float hill = -0.72 + 0.045 * fbm(vec3(q.x * 2.1, 0.0, 4.0)) + 0.035 * wave(clamp(q.x / (2.0 * uAspect) + 0.5, 0.0, 1.0));
      vec3 dawn = mix(vec3(0.03, 0.11, 0.28), vec3(0.95, 0.34, 0.07), total);
      col += dawn * exp(-max(0.0, q.y - hill) * 8.5) * 0.36;
      col = mix(col, vec3(0.0012, 0.0018, 0.0035), smoothstep(hill + 0.003, hill - 0.003, q.y));
      // Clouds while you count, so nothing on the sky can tell you the time
      float cloud = fbm(vec3(q * 1.5 + vec2(uT * 0.03, 0.0), uT * 0.03));
      vec3 mist = mix(vec3(0.0025, 0.0065, 0.017), vec3(0.018, 0.046, 0.098), pow(cloud, 1.8)) * (0.75 + uBreath * 0.45);
      mist += cool * exp(-r * r * 5.0) * 0.07 * (0.8 + uBreath * 0.5);
      col = mix(col, mist, uVeil * smoothstep(hill - 0.02, hill + 0.10, q.y));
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

/** IV-D: dark water seen from above. The heart rings it from the middle, the voice from the edge, and in tune they weave one figure. */
export function buildWaterSong(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uVoice: { value: 0 }, uTone: { value: 0.5 }, uJoin: { value: 0 } },
    /* glsl */ `
      uniform float uVoice, uTone, uJoin;
      vec3 sky(float x, float y) {
        vec3 light = mix(vec3(0.16, 0.42, 0.95), vec3(1.45, 0.66, 0.14), uGold);
        float d = length(vec2(x * 0.75, y - 0.10));
        float cloud = fbm(vec3(x * 1.1 + uT * 0.006, y * 4.5, 2.0));
        return vec3(0.0015, 0.004, 0.012) + light * (exp(-d * 3.0) * 0.42 + exp(-y * 3.4) * 0.07) * (0.45 + 1.1 * cloud);
      }
      // Height of the water at a place on the pond. Far water is smoother, so nothing shimmers.
      float water(vec2 w, float fine) {
        float loose = 1.0 - uJoin;
        vec2 at = w + vec2(3.37, 1.91);
        float k = mix(9.0, 14.0, uTone), song = 0.0;
        // Six waves of one voice crossing: scattered while they disagree, a lattice when they agree
        for (int i = 0; i < 6; i++) {
          float fi = float(i);
          float a = fi * 0.5235988 + 0.2 + loose * 0.5 * sin(fi * 2.7 + 0.6);
          float kk = k * (1.0 + loose * 0.32 * sin(fi * 4.1 + 1.0));
          float ph = dot(at, vec2(cos(a), sin(a))) * kk + loose * (fi * 1.7 + uT * 0.35);
          song += cos(ph) + 0.22 * cos(ph * 2.0 + 0.7) + 0.10 * cos(ph * 3.0 + uT * 0.2);
        }
        float slow = 0.80 + 0.20 * cos(uT * 0.5);
        float h = song * 0.030 * uVoice * slow * fine;
        h += (noise(vec3(w * 1.1, uT * 0.16)) - 0.5) * 0.30 * (0.5 + loose * 0.6) + (noise(vec3(w * 3.3, uT * 0.24)) - 0.5) * 0.10 * fine * loose;
        // A beat lifts the whole pond from the far side toward you, one soft swell
        for (int i = 0; i < 5; i++) { float d = w.y - 11.0 + uAges[i] * 3.6 + 0.5 * sin(w.x * 0.4); h += exp(-d * d * 0.8) * exp(-uAges[i] * 0.35) * 0.24; }
        return h;
      }
    `,
    /* glsl */ `
      float y = q.y - 0.50;
      if (y > 0.0) {
        col = sky(q.x, y);
        col += vec3(0.8, 0.9, 1.1) * stars(q) * smoothstep(0.05, 0.4, y) * 0.8;
        float hill = 0.035 + wave(clamp(q.x / (2.0 * uAspect) + 0.5, 0.0, 1.0)) * 0.030 + 0.05 * fbm(vec3(q.x * 2.0, 4.0, 0.0));
        col = mix(sky(q.x, 0.05) * 0.10, col, smoothstep(-0.002, 0.002, y - hill));
      } else {
        float far = 1.7 / (0.085 - y);
        vec2 w = vec2(q.x * far, far);
        float fine = smoothstep(9.0, 2.6, far);
        float e = 0.012 * far;
        float h = water(w, fine), hx = water(w + vec2(e, 0.0), fine), hy = water(w + vec2(0.0, e), fine);
        float lx = water(w - vec2(e, 0.0), fine), ly = water(w - vec2(0.0, e), fine);
        vec2 slope = vec2(hx - lx, hy - ly) / (2.0 * e);
        float focus = clamp((4.0 * h - hx - hy - lx - ly) / (e * e) * 0.055, -0.6, 2.6);
        vec3 body = mix(vec3(0.016, 0.190, 0.560), vec3(0.900, 0.330, 0.030), uGold);
        vec3 hot = mix(vec3(0.500, 0.860, 1.300), vec3(1.650, 1.020, 0.340), uGold);
        vec3 back = sky(q.x + slope.x * 0.20, max(0.0, -y * 0.8 + slope.y * 0.30));
        float fres = mix(0.30, 1.0, smoothstep(-1.2, 0.0, y));
        col = back * fres + body * 0.030;
        // Light from under the water, gathered by its own crests
        float under = uVoice * (0.35 + uJoin * 0.65) * smoothstep(9.0, 2.0, far);
        col += body * pow(max(focus, 0.0), 1.5) * 0.34 * under + hot * pow(max(focus - 0.8, 0.0), 2.0) * 0.38 * under;
        col += hot * pow(clamp(slope.y * 1.4 + 0.1, 0.0, 1.0), 3.0) * exp(-abs(q.x) * 1.5) * 0.35;
      }
      col *= 0.92 + uBreath * 0.14;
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
