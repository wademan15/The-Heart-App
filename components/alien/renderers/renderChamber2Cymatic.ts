/**
 * Chamber II: The Cymatic Loom — Goal: Increase Fractality (1/f Pink Criticality)
 * Photorealistic 60 fps implementations faithful to mockups II-A through II-E:
 *   0 (II-A): Chladni Standing-Wave Plate (nested golden lotus & turquoise quatrefoil + 900 glowing Chladni sand-light particles)
 *   1 (II-B): Living 1/f Dendritic Star-Tree (golden spiral seed core + 8 graceful recursive gold->emerald->cyan->violet branches)
 *   2 (II-C): 3D Strange Attractor Loom (dense luminous dual-wing cyan & golden butterfly attractor + blazing comet)
 *   3 (II-D): Multiscale Entropy Iris (sculptural optical iris eye + 5 nested golden/turquoise calibrated harmonic rings)
 *   4 (II-E): Edge-of-Chaos Criticality Horizon (icy-blue crystalline bars left + violet lightning right -> golden Flower-of-Life lens)
 */

import type { AlienLookIndex, AlienRenderFrame } from '../alienTypes';
import { drawStarFlare } from './alienBloom';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// Precomputed zero-GC particle scatter LUT (512 deterministic organic seeds)
const P_LUT_N = 512;
const P_R1 = new Float32Array(P_LUT_N);
const P_COS = new Float32Array(P_LUT_N);
const P_SIN = new Float32Array(P_LUT_N);
const P_SIGN = new Float32Array(P_LUT_N);
const P_SIZE = new Float32Array(P_LUT_N);
for (let p = 0; p < P_LUT_N; p++) {
  const h1 = Math.sin(p * 12.9898 + 78.233) * 43758.5453;
  const r1 = h1 - Math.floor(h1);
  const h2 = Math.sin(p * 93.989 + 41.123) * 24634.6345;
  const r2 = h2 - Math.floor(h2);
  P_R1[p] = r1 * r1;
  P_COS[p] = Math.cos(r1 * Math.PI * 2);
  P_SIN[p] = Math.sin(r1 * Math.PI * 2);
  P_SIGN[p] = r2 > 0.5 ? 1 : -1;
  P_SIZE[p] = 0.75 + (1 - r1) * 1.45;
}

// Reusable zero-GC Lorenz scratch buffers (II-C)
const LORENZ_N = 1450;
const LORENZ_PX = new Float32Array(LORENZ_N);
const LORENZ_PY = new Float32Array(LORENZ_N);
const LORENZ_SIDE = new Float32Array(LORENZ_N);
const CHLADNI_X = new Float32Array(241);
const CHLADNI_Y = new Float32Array(241);

function drawVoidBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, accentRgba: string) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, w, h);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.46, 10, w * 0.5, h * 0.46, Math.max(w, h) * 0.6);
  bg.addColorStop(0, accentRgba);
  bg.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Calibrates smooth continuous fractality regime from live DDFA alphaT, DistEn, PIP, and CGSA:
 * Healthy Resonance Flow & calm rest blossom cleanly into radiant 1/f golden-turquoise petals;
 * Only severe rigidity (flatline alphaT > 1.55 & low distEn < 0.45) freezes to cold ice ring;
 * Only genuine fragmentation/chaos (PIP > 58 or alphaT < 0.62) scatters into jagged violet sparks!
 */
function computeFractalityRegime(f: AlienRenderFrame) {
  const alpha = f.alphaT || 1.0;
  const distEn = clamp(f.distEn || 0.8, 0, 1);
  const pip = f.pip || 34;

  const rigidness =
    alpha > 1.52 && distEn < 0.52
      ? clamp((alpha - 1.48) / 0.25, 0, 1)
      : alpha > 1.62
        ? clamp((alpha - 1.58) / 0.2, 0, 0.85)
        : 0;
  const chaos =
    pip > 56 || alpha < 0.64
      ? clamp(Math.max((pip - 54) / 26, (0.66 - alpha) / 0.25), 0, 1)
      : 0;
  const pinkPurity = clamp(1 - rigidness * 0.9 - chaos * 0.9, 0.12, 1);
  return { rigidness, chaos, pinkPurity };
}

/**
 * Look II-A: Chladni Standing-Wave Plate (exact match to chamber2_a_chladni_plate mockup!)
 * - Dark obsidian circular Chladni resonance plate with crisp double-beveled glass rim
 * - Nested overlapping 4-fold pointed golden lotus petals + rotated 4-fold rounded turquoise quatrefoil +
 *   inner golden lotus + inner turquoise diamond + innermost 4-petal blossom
 * - 900+ shimmering golden & turquoise Chladni sand-light micro-particles dancing along every nodal curve!
 * - Left cold-blue rigid ring emblem & right violet chaos spark emblem cleanly framing the plate
 */
function drawChladniPlate(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const plateR = Math.min(W, H) * 0.345;
  const { rigidness, chaos, pinkPurity } = computeFractalityRegime(f);
  const rot = nowSec * 0.065;
  const breath = 0.96 + f.breathVal * 0.06 + f.beatPulse * 0.015;

  drawVoidBackdrop(ctx, W, H, `rgba(22, 34, 52, ${(0.12 + pinkPurity * 0.08).toFixed(3)})`);

  ctx.save();

  // 1. Sleek dark obsidian circular Chladni resonance plate & double-beveled glass hairline rim
  const plateGrad = ctx.createRadialGradient(cx, cy, plateR * 0.1, cx, cy, plateR);
  plateGrad.addColorStop(0, 'rgba(14, 24, 38, 0.72)');
  plateGrad.addColorStop(0.84, 'rgba(6, 12, 22, 0.88)');
  plateGrad.addColorStop(1, 'rgba(30, 48, 72, 0.32)');
  ctx.beginPath();
  ctx.arc(cx, cy, plateR, 0, Math.PI * 2);
  ctx.fillStyle = plateGrad;
  ctx.fill();

  for (const [rm, lw, al] of [
    [1.045, 0.9, 0.24],
    [1.0, 1.8, 0.42],
    [0.96, 0.85, 0.22]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, plateR * rm, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(148, 178, 212, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  ctx.globalCompositeOperation = 'lighter';

  // Helper to draw pointed Gothic-lotus Chladni standing-wave petals + zero-GC batched sparkling sand-light!
  const drawChladniCurve = (
    evalR: (th: number) => number,
    angleOffset: number,
    rgb: string,
    particleCount: number,
    alphaMul: number,
    dustSpread = 16
  ) => {
    const segs = 240;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const chaosJit = chaos > 0.15 ? Math.sin(th * 19 + nowSec * 6.5) * chaos * 14 : 0;
      const r = evalR(th) * breath + chaosJit;
      const a = th + angleOffset;
      CHLADNI_X[i] = cx + Math.cos(a) * r;
      CHLADNI_Y[i] = cy + Math.sin(a) * r;
    }

    // Multi-pass luminous Chladni neon curve
    for (const [lw, al] of [
      [9.5, 0.16 * alphaMul],
      [3.5, 0.42 * alphaMul],
      [1.35, 0.94 * alphaMul]
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(CHLADNI_X[0], CHLADNI_Y[0]);
      for (let i = 1; i <= segs; i++) ctx.lineTo(CHLADNI_X[i], CHLADNI_Y[i]);
      ctx.closePath();
      ctx.strokeStyle = `rgba(${rgb}, ${clamp(al, 0, 1).toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    // Batched zero-GC Chladni nodal sand-light cloud (3 twinkle buckets = 3 fillStyle sets total!)
    const spreadScale = dustSpread + chaos * 30;
    const invCount = 1 / Math.max(1, particleCount);
    const driftPos = (nowSec * 0.008) % 1;
    const driftNeg = (1 - driftPos) % 1;
    for (let bucket = 0; bucket < 3; bucket++) {
      const tw = 0.48 + 0.44 * (0.5 + 0.5 * Math.sin(nowSec * 2.2 + bucket * 2.094));
      ctx.fillStyle = `rgba(${rgb}, ${(0.84 * alphaMul * tw).toFixed(3)})`;
      for (let p = bucket; p < particleCount; p += 3) {
        const u = (p * invCount + (p % 2 === 0 ? driftPos : driftNeg)) % 1;
        const idx = (u * segs) | 0;
        const li = p & (P_LUT_N - 1);
        const spread = (1.5 + P_R1[li] * spreadScale) * P_SIGN[li];
        const sx = CHLADNI_X[idx] + P_COS[li] * spread;
        const sy = CHLADNI_Y[idx] + P_SIN[li] * spread;
        const sz = P_SIZE[li];
        ctx.fillRect(sx, sy, sz, sz);
      }
    }
  };

  if (rigidness > 0.72) {
    drawChladniCurve(() => plateR * 0.68, 0, '96, 165, 250', 220, 0.95, 8);
    drawChladniCurve(() => plateR * 0.45, 0, '147, 197, 253', 120, 0.78, 6);
  } else if (chaos > 0.68) {
    drawChladniCurve((th) => plateR * (0.64 + 0.22 * Math.cos(7 * th)), rot * 2, '192, 132, 252', 520, 0.92, 28);
    drawChladniCurve((th) => plateR * (0.42 + 0.24 * Math.sin(5 * th)), -rot * 3, '232, 121, 249', 320, 0.85, 24);
  } else {
    // EXACT MOCKUP II-A GEOMETRY:
    // 1. Outer tall pointed 4-fold Golden Lotus vesica petals (pointing N/E/S/W!)
    drawChladniCurve(
      (th) => plateR * (0.34 + 0.49 * Math.pow(Math.abs(Math.cos(2 * th)), 1.55)),
      rot,
      '251, 191, 36',
      480,
      pinkPurity,
      22
    );
    // 2. Interlocking rounded-square Electric-Turquoise 4-fold harmonic quatrefoil (rotated 45 deg!)
    drawChladniCurve(
      (th) => plateR * (0.56 + 0.16 * Math.cos(4 * th) + 0.05 * Math.cos(8 * th)),
      rot + Math.PI / 4,
      '45, 212, 191',
      380,
      pinkPurity * 0.98,
      18
    );
    // 3. Interlocking bright Electric-Cyan circular petal halo (oriented N/E/S/W)
    drawChladniCurve(
      (th) => plateR * (0.48 + 0.14 * Math.cos(4 * th)),
      rot,
      '103, 232, 249',
      260,
      pinkPurity * 0.9,
      14
    );
    // 4. Inner pointed 4-fold Golden Lotus mandala
    drawChladniCurve(
      (th) => plateR * (0.24 + 0.26 * Math.pow(Math.abs(Math.cos(2 * th)), 1.4)),
      rot,
      '254, 240, 138',
      280,
      pinkPurity,
      12
    );
    // 5. Inner rotated Golden rounded-square rose
    drawChladniCurve(
      (th) => plateR * (0.30 + 0.08 * Math.cos(4 * th)),
      rot + Math.PI / 4,
      '253, 200, 96',
      180,
      pinkPurity * 0.95,
      9
    );
    // 6. Central delicate 4-petal Golden Clover Star Core!
    drawChladniCurve(
      (th) => plateR * (0.09 + 0.12 * Math.pow(Math.abs(Math.sin(2 * th)), 1.2)),
      rot,
      '255, 248, 220',
      120,
      pinkPurity,
      6
    );
  }

  // 2. Left Cold-Blue Rigid Ring Emblem & Right Violet Chaos Spark Emblem (exact mockup flanks!)
  const emblemR = Math.min(W, H) * 0.032;
  const leftX = Math.max(emblemR * 2.2, cx - plateR * 1.56);
  const rightX = Math.min(W - emblemR * 2.2, cx + plateR * 1.56);

  // Left Rigid Emblem
  ctx.beginPath();
  ctx.arc(leftX, cy, emblemR, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(96, 165, 250, ${(0.25 + rigidness * 0.6).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(leftX, cy, emblemR * 0.56, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(56, 189, 248, ${(0.65 + rigidness * 0.35).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Right Chaos Spark Emblem
  ctx.beginPath();
  ctx.arc(rightX, cy, emblemR, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(167, 139, 250, ${(0.25 + chaos * 0.6).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.stroke();
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2 + nowSec * 0.4;
    const len = emblemR * (0.35 + (s % 3) * 0.16);
    ctx.beginPath();
    ctx.moveTo(rightX, cy);
    ctx.lineTo(rightX + Math.cos(a) * len * 0.5, cy + Math.sin(a) * len * 0.5 + (s % 2 ? 2.5 : -2.5));
    ctx.lineTo(rightX + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.strokeStyle = `rgba(192, 132, 252, ${(0.62 + chaos * 0.38).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Look II-B: Living 1/f Dendritic Star-Tree (faithful to chamber2_b_dendritic_tree_v2 mockup)
 */
function drawDendriticTree(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const outerR = Math.min(W, H) * 0.365;
  const { pinkPurity } = computeFractalityRegime(f);
  const depthLevels = 5;

  drawVoidBackdrop(ctx, W, H, `rgba(24, 38, 46, ${(0.12 + pinkPurity * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Crisp hairline circular glass enclosure
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.38)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Recursive graceful branching helper (gold -> emerald -> electric-cyan -> violet star-pollen tips!)
  const sway = Math.sin(nowSec * 0.65) * 0.045;
  const drawBranch = (x: number, y: number, ang: number, len: number, depth: number, isWarm: boolean) => {
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const mx = (x + x2) * 0.5 + Math.cos(ang + Math.PI / 2) * len * 0.1;
    const my = (y + y2) * 0.5 + Math.sin(ang + Math.PI / 2) * len * 0.1;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, x2, y2);

    if (depth === depthLevels) {
      ctx.strokeStyle = isWarm ? 'rgba(251, 191, 36, 0.88)' : 'rgba(45, 212, 191, 0.88)';
      ctx.lineWidth = 3.2;
    } else if (depth === depthLevels - 1) {
      ctx.strokeStyle = isWarm ? 'rgba(253, 224, 71, 0.78)' : 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = 2.0;
    } else if (depth === depthLevels - 2) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
      ctx.lineWidth = 1.25;
    } else {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.44)';
      ctx.lineWidth = 0.8;
    }
    ctx.lineCap = 'round';
    ctx.stroke();

    if (depth <= 1) {
      // Luminous lavender-violet star-pollen terminal nodes!
      ctx.fillStyle = 'rgba(216, 180, 254, 0.92)';
      ctx.beginPath();
      ctx.arc(x2, y2, 1.65, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const spread = 0.36 + (depthLevels - depth) * 0.045;
    const nextLen = len * (0.67 + pinkPurity * 0.04);
    drawBranch(x2, y2, ang - spread + sway, nextLen, depth - 1, isWarm);
    drawBranch(x2, y2, ang + spread - sway, nextLen, depth - 1, isWarm);
  };

  // 8 primary symmetrical golden & aquamarine trunks radiating from the central seed-core
  const trunks = 8;
  const seedR = outerR * 0.135;
  for (let t = 0; t < trunks; t++) {
    const a = (t / trunks) * Math.PI * 2 - Math.PI / 2;
    const sx = cx + Math.cos(a) * seedR;
    const sy = cy + Math.sin(a) * seedR;
    drawBranch(sx, sy, a, outerR * 0.255 * (0.94 + f.breathVal * 0.08), depthLevels, t % 2 === 1);
  }

  // Blazing golden spiral-woven central heart-seed orb
  const seedGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, seedR * 1.9);
  seedGrad.addColorStop(0, 'rgba(255, 253, 238, 0.98)');
  seedGrad.addColorStop(0.32, 'rgba(254, 240, 138, 0.86)');
  seedGrad.addColorStop(0.65, 'rgba(245, 158, 11, 0.42)');
  seedGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = seedGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, seedR * 1.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, seedR * (1 + f.beatPulse * 0.07), 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(254, 249, 195, 0.92)';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.restore();
}

/**
 * Look II-C: 3D Strange Attractor Loom (faithful to chamber2_c_strange_attractor_v2 mockup!)
 * - Dense, silky 3D dual-wing butterfly Lorenz manifold woven from continuous cyan & liquid-gold loops
 * - Blazing diamond-white comet head soaring along the upper trajectory
 */
function drawStrangeAttractor(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.48;
  const scale = Math.min(W, H) * 0.0175;
  const { pinkPurity } = computeFractalityRegime(f);

  drawVoidBackdrop(ctx, W, H, `rgba(14, 34, 52, ${(0.12 + pinkPurity * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Integrate a clean, rich live Lorenz trajectory (modulated gently by live HRV complexity & beatPulse)
  const sigma = 10;
  const rho = 27.5 + (f.alphaT - 1.0) * 2.5;
  const beta = 8 / 3;
  let x = 0.6;
  let y = 0.8;
  let z = 24.0;
  const dt = 0.0085;
  const rotY = Math.sin(nowSec * 0.22) * 0.34;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);

  // Warmup steps so trajectory sits purely on the butterfly manifold
  for (let i = 0; i < 160; i++) {
    const dx = sigma * (y - x);
    const dy = x * (rho - z) - y;
    const dz = x * y - beta * z;
    x += dx * dt;
    y += dy * dt;
    z += dz * dt;
  }

  for (let i = 0; i < LORENZ_N; i++) {
    const dx = sigma * (y - x);
    const dy = x * (rho - z) - y;
    const dz = x * y - beta * z;
    x += dx * dt;
    y += dy * dt;
    z += dz * dt;

    const rx = x * cosY - (z - 25) * sinY;
    const rz = x * sinY + (z - 25) * cosY;
    const persp = 68 / (68 - rz * 0.42);
    LORENZ_PX[i] = cx + rx * scale * 1.45 * persp;
    LORENZ_PY[i] = cy - (z - 25.5) * scale * 1.15 * persp + y * scale * 0.14;
    LORENZ_SIDE[i] = x;
  }

  // Draw silky interleaved cyan & warm-gold trajectory filaments using flat typed buffers (zero GC!)
  const chunkSize = 48;
  ctx.lineWidth = 1.25;
  for (let start = 0; start < LORENZ_N - 1; start += chunkSize) {
    const end = Math.min(LORENZ_N - 1, start + chunkSize);
    const midSide = LORENZ_SIDE[(start + end) >> 1];
    const isGold = midSide > 1.5 || ((start / chunkSize) | 0) % 3 === 0;
    const al = 0.24 + (start / LORENZ_N) * 0.42;

    ctx.beginPath();
    ctx.moveTo(LORENZ_PX[start], LORENZ_PY[start]);
    for (let k = start + 1; k <= end; k++) {
      ctx.lineTo(LORENZ_PX[k], LORENZ_PY[k]);
    }
    ctx.strokeStyle = isGold
      ? `rgba(253, 224, 71, ${al.toFixed(3)})`
      : `rgba(56, 189, 248, ${al.toFixed(3)})`;
    ctx.stroke();
  }

  // Smooth sub-step interpolated comet tracer soaring along the attractor manifold!
  const cometPos = ((nowSec * 145) % (LORENZ_N - 32)) + 24;
  const cIdx0 = Math.floor(cometPos);
  const cIdx1 = Math.min(LORENZ_N - 1, cIdx0 + 1);
  const cFrac = cometPos - cIdx0;
  const headX = LORENZ_PX[cIdx0] + (LORENZ_PX[cIdx1] - LORENZ_PX[cIdx0]) * cFrac;
  const headY = LORENZ_PY[cIdx0] + (LORENZ_PY[cIdx1] - LORENZ_PY[cIdx0]) * cFrac;
  const tailIdx = Math.max(0, cIdx0 - 22);
  const wake = ctx.createLinearGradient(headX, headY, LORENZ_PX[tailIdx], LORENZ_PY[tailIdx]);
  wake.addColorStop(0, 'rgba(255, 253, 240, 0.98)');
  wake.addColorStop(0.5, 'rgba(253, 224, 71, 0.72)');
  wake.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.beginPath();
  ctx.moveTo(LORENZ_PX[tailIdx], LORENZ_PY[tailIdx]);
  for (let k = tailIdx + 1; k <= cIdx0; k++) {
    ctx.lineTo(LORENZ_PX[k], LORENZ_PY[k]);
  }
  ctx.lineTo(headX, headY);
  ctx.strokeStyle = wake;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  drawStarFlare(ctx, headX, headY, 15 + f.beatPulse * 5, '255, 253, 240', '253, 224, 71', 0.98, 0.7);

  ctx.restore();
}

/**
 * Look II-D: Multiscale Entropy Iris (faithful to chamber2_d_multiscale_iris mockup!)
 * - Sculptural translucent optical iris eye core (dark specular pupil + aqua-gold iris fibers)
 * - 5 precision nested alternating golden & turquoise multi-filament harmonic wave rings + vernier ticks
 */
function drawMultiscaleIris(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const maxR = Math.min(W, H) * 0.345;
  const scales = f.mdeScales.length >= 5 ? f.mdeScales : [0.85, 0.82, 0.79, 0.76, 0.74];

  drawVoidBackdrop(ctx, W, H, 'rgba(18, 38, 48, 0.16)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Five concentric nested multiscale entropy wave bands (tau = 1..5)
  const ringFracs = [0.42, 0.56, 0.70, 0.84, 0.98];
  for (let rIdx = 0; rIdx < 5; rIdx++) {
    const val = clamp(scales[rIdx], 0.2, 1);
    const R = maxR * ringFracs[rIdx] * (0.97 + f.breathVal * 0.04);
    const isGold = rIdx % 2 === 1 || rIdx === 4;
    const rgb = isGold ? '253, 200, 96' : '56, 218, 228';
    const lobes = 4 + rIdx * 2;
    const dir = rIdx % 2 === 0 ? 1 : -1;

    // 7 fine woven harmonic silk wave strands inside each temporal ring
    for (let s = 0; s < 7; s++) {
      const sU = (s / 6) * 2 - 1;
      const amp = maxR * 0.032 * val * (0.5 + 0.5 * Math.abs(sU));
      ctx.beginPath();
      const segs = 140;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wv = Math.sin(a * lobes + nowSec * dir * (0.45 + rIdx * 0.12) + s * 0.75) * amp;
        const rr = R + wv + sU * 4.5;
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const al = (s === 0 || s === 6 ? 0.58 : 0.18) * (0.55 + val * 0.45);
      ctx.strokeStyle = `rgba(${rgb}, ${al.toFixed(3)})`;
      ctx.lineWidth = s === 0 || s === 6 ? 1.55 : 0.75;
      ctx.stroke();
    }

    // Precision outer vernier calibration micro-ticks around each ring!
    const tickR = R + maxR * 0.048;
    const ticks = 36 + rIdx * 12;
    for (let t = 0; t < ticks; t++) {
      const a = (t / ticks) * Math.PI * 2;
      const isMaj = t % 9 === 0;
      const tl = isMaj ? 6.5 : 3.0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * tickR, cy + Math.sin(a) * tickR);
      ctx.lineTo(cx + Math.cos(a) * (tickR + tl), cy + Math.sin(a) * (tickR + tl));
      ctx.strokeStyle = `rgba(${rgb}, ${(isMaj ? 0.55 : 0.2).toFixed(3)})`;
      ctx.lineWidth = isMaj ? 1.0 : 0.6;
      ctx.stroke();
    }
  }

  // 2. Sculptural glassmorphic central optical iris eye core (exact mockup centerpiece!)
  const irisR = maxR * 0.305;
  ctx.globalCompositeOperation = 'source-over';
  const irisGrad = ctx.createRadialGradient(cx, cy, irisR * 0.28, cx, cy, irisR);
  irisGrad.addColorStop(0, 'rgba(253, 224, 71, 0.75)');
  irisGrad.addColorStop(0.32, 'rgba(45, 212, 191, 0.58)');
  irisGrad.addColorStop(0.76, 'rgba(18, 54, 68, 0.85)');
  irisGrad.addColorStop(1, 'rgba(224, 242, 254, 0.65)');
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();

  // Fine radial optical iris fibers
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * irisR * 0.34, cy + Math.sin(a) * irisR * 0.34);
    ctx.lineTo(cx + Math.cos(a) * irisR * 0.94, cy + Math.sin(a) * irisR * 0.94);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(254, 240, 138, 0.18)' : 'rgba(103, 232, 249, 0.16)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Deep obsidian pupil + glossy glass cornea highlight
  ctx.globalCompositeOperation = 'source-over';
  const pupilR = irisR * (0.38 - f.beatPulse * 0.03);
  ctx.beginPath();
  ctx.arc(cx, cy, pupilR, 0, Math.PI * 2);
  ctx.fillStyle = '#03060e';
  ctx.fill();

  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.arc(cx, cy, pupilR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Specular corneal glint upper-right
  const glint = ctx.createRadialGradient(
    cx + pupilR * 0.58,
    cy - pupilR * 0.58,
    0.5,
    cx + pupilR * 0.58,
    cy - pupilR * 0.58,
    pupilR * 0.55
  );
  glint.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  glint.addColorStop(0.4, 'rgba(224, 242, 254, 0.28)');
  glint.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glint;
  ctx.beginPath();
  ctx.arc(cx + pupilR * 0.58, cy - pupilR * 0.58, pupilR * 0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.82)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();
}

/**
 * Look II-E: Edge-of-Chaos Criticality Horizon (faithful to chamber2_e_edge_of_chaos mockup!)
 * - Left flank: sharp icy-blue crystalline grid bars
 * - Right flank: jagged branching electric-violet plasma lightning fractures
 * - Sweeping hairline tension curves converging into a multi-ring golden circular center lens
 *   housing a glowing turquoise-gold Flower-of-Life mandala!
 */
function drawEdgeOfChaos(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const lensR = Math.min(W, H) * 0.25;
  const { rigidness, chaos, pinkPurity } = computeFractalityRegime(f);

  drawVoidBackdrop(ctx, W, H, 'rgba(22, 28, 48, 0.14)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Left Flank: Sharp icy-blue crystalline rigid lattice bars
  const leftEdgeX = W * 0.16;
  for (let b = 0; b < 6; b++) {
    const bx = W * 0.015 + b * (W * 0.021);
    const halfH = H * (0.31 - b * 0.042);
    const al = 0.42 + rigidness * 0.42;
    ctx.strokeStyle = `rgba(147, 197, 253, ${al.toFixed(3)})`;
    ctx.lineWidth = 3.2 - b * 0.25;
    ctx.beginPath();
    ctx.moveTo(bx, cy - halfH);
    ctx.lineTo(bx, cy + halfH);
    ctx.stroke();
  }
  for (let h = -2; h <= 2; h++) {
    const hy = cy + h * 15;
    const len = leftEdgeX + (2 - Math.abs(h)) * 26;
    ctx.strokeStyle = `rgba(186, 230, 253, ${(0.55 + rigidness * 0.35).toFixed(3)})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(len, hy);
    ctx.stroke();
  }

  // 2. Right Flank: Jagged branching electric-violet plasma lightning field
  const rightStart = W * 0.78;
  for (let k = 0; k < 22; k++) {
    const seed = k * 3.17;
    let lx = W - (k % 5) * (W * 0.038);
    let ly = cy + Math.sin(seed * 4.1) * H * 0.28;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    for (let s = 0; s < 5; s++) {
      lx -= 12 + ((k * 7 + s * 13) % 24);
      ly += Math.sin(seed + s * 2.9 + nowSec * 4.5) * 26;
      ctx.lineTo(lx, ly);
    }
    ctx.strokeStyle = `rgba(192, 132, 252, ${(0.45 + chaos * 0.45).toFixed(3)})`;
    ctx.lineWidth = k < 5 ? 2.2 : 1.05;
    ctx.stroke();
  }
  // Primary violet arc reaching toward right edge of lens
  ctx.beginPath();
  ctx.moveTo(W, cy - 10);
  for (let s = 1; s <= 7; s++) {
    const u = s / 7;
    const tx = W - u * (W - rightStart + 35);
    const ty = cy + Math.sin(u * 14 + nowSec * 6) * (22 * (1 - u));
    ctx.lineTo(tx, ty);
  }
  ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 3. Sweeping hairline tension flow lines linking both flanks into the central golden lens
  for (let s = -3; s <= 3; s++) {
    const yOff = s * 14;
    // Left -> Center lens
    ctx.beginPath();
    ctx.moveTo(leftEdgeX, cy + yOff * 0.7);
    ctx.bezierCurveTo(cx - lensR * 1.45, cy + yOff * 0.7, cx - lensR * 1.15, cy + yOff * 1.8, cx - lensR, cy + yOff * 1.9);
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.25)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Right -> Center lens
    ctx.beginPath();
    ctx.moveTo(W * 0.84, cy + yOff * 0.7);
    ctx.bezierCurveTo(cx + lensR * 1.45, cy + yOff * 0.7, cx + lensR * 1.15, cy + yOff * 1.8, cx + lensR, cy + yOff * 1.9);
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.25)';
    ctx.stroke();
  }

  // 4. Multi-ring Golden Center Criticality Lens
  for (let r = 0; r < 7; r++) {
    const rr = lensR * (0.82 + r * 0.042);
    const al = r === 6 ? 0.88 : 0.22 + r * 0.06;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(253, 224, 71, ${(al * (0.65 + pinkPurity * 0.35)).toFixed(3)})`;
    ctx.lineWidth = r === 6 ? 2.0 : 0.85;
    ctx.stroke();
  }

  // 5. Sacred Turquoise-Gold Flower-of-Life Mandala inside the center lens!
  const petalR = lensR * 0.28 * (0.95 + f.breathVal * 0.08);
  const rot = nowSec * 0.08;
  for (let k = 0; k < 6; k++) {
    const a = rot + (k / 6) * Math.PI * 2;
    const px = cx + Math.cos(a) * petalR;
    const py = cy + Math.sin(a) * petalR;
    ctx.beginPath();
    ctx.arc(px, py, petalR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.76)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Vertex star dot
    ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * petalR * 2, cy + Math.sin(a) * petalR * 2, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Inscribed golden hexagram connecting the 6 petal tips
  for (let off = 0; off < 2; off++) {
    ctx.beginPath();
    for (let k = 0; k <= 3; k++) {
      const a = rot + ((k * 2 + off) / 6) * Math.PI * 2;
      const vx = cx + Math.cos(a) * petalR * 1.72;
      const vy = cy + Math.sin(a) * petalR * 1.72;
      if (k === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  drawStarFlare(ctx, cx, cy, 16 + f.beatPulse * 6, '255, 253, 235', '45, 212, 191', 0.85, 0.65);

  ctx.restore();
}

export function renderChamber2Cymatic(
  ctx: CanvasRenderingContext2D,
  look: AlienLookIndex,
  frame: AlienRenderFrame
) {
  switch (look) {
    case 0:
      drawChladniPlate(ctx, frame);
      break;
    case 1:
      drawDendriticTree(ctx, frame);
      break;
    case 2:
      drawStrangeAttractor(ctx, frame);
      break;
    case 3:
      drawMultiscaleIris(ctx, frame);
      break;
    case 4:
      drawEdgeOfChaos(ctx, frame);
      break;
  }
}
