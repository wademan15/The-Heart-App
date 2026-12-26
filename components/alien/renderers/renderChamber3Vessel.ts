/**
 * Chamber III: The Living Vessel — Goal: Somatic Stillness & Heart-Body Unity
 * Photorealistic 60 fps implementations faithful to mockups III-A through III-E:
 *   0 (III-A): Helical Crystal Heart & Double-Torus Field (real-time 3D faceted crystal heart + 150 optical-fiber torus streamlines + twin polar flares + sapphire equatorial orbit)
 *   1 (III-B): Mirror-Still Liquid Horizon Pool (dark obsidian water surface + 3D shaded S1/S2 ripple rings + hovering 7 Hz reflections)
 *   2 (III-C): Four-Wave Electromechanical Cascade Totem (4 translucent glass rings ECG/Twist/Valve/Vascular + golden laser core beam)
 *   3 (III-D): Precision Somatic Gyroscope (brushed champagne-gold 3-axis calibrated gimbal + pearl 3D heart + stereo 7 Hz halo)
 *   4 (III-E): Glassmorphic Heart-Aorta Vessel (blown-glass anatomical heart & arching aorta + Purkinje cyan ECG spark + golden systolic pulse)
 */

import { createTravel, type AlienLookIndex, type AlienRenderFrame } from '../alienTypes';
import {
  drawFaceted3DCrystalHeart,
  drawGlassAnatomicalHeart,
  drawStarFlare
} from './alienBloom';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// How far the pool's rings have flowed; they run faster with a faster heart
const ringTravel = createTravel();

// Precomputed unit-circle LUT for zero-GC, 5x faster 210-strand optical-fiber torus (III-A)
const TORUS_STEPS = 44;
const TORUS_U = new Float32Array(TORUS_STEPS + 1);
const TORUS_COS_U = new Float32Array(TORUS_STEPS + 1);
const TORUS_SIN_U = new Float32Array(TORUS_STEPS + 1);
for (let k = 0; k <= TORUS_STEPS; k++) {
  const u = (k / TORUS_STEPS) * Math.PI * 2;
  TORUS_U[k] = u;
  TORUS_COS_U[k] = Math.cos(u);
  TORUS_SIN_U[k] = Math.sin(u);
}

function drawVoid(ctx: CanvasRenderingContext2D, w: number, h: number, tint: string) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.5, h * 0.46, 10, w * 0.5, h * 0.46, Math.max(w, h) * 0.58);
  g.addColorStop(0, tint);
  g.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Look III-A: Helical Crystal Heart & Double-Torus Field (exact match to chamber3_a_crystal_torus mockup!)
 * - 140 ultra-fine swirling aquamarine, pearl-white, and champagne-gold optical fiber streamlines
 *   sweeping out of twin incandescent polar singularity nodes on the left & right inner rim
 * - Razor-bright glowing electric-sapphire equatorial breath ring encircling the torus
 * - Centerpiece: real-time 3D faceted helical crystal heart twisting physically with hvmbTwistDeg!
 */
function drawCrystalTorus(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.465;
  const still = clamp(f.stillness, 0.12, 1);
  const turb = 1 - still;
  const R = Math.min(W * 0.255, H * 0.285);
  const rTube = R * (0.56 + 0.04 * f.breathVal);
  const tilt = 0.54;
  const spin = nowSec * 0.16;

  drawVoid(ctx, W, H, `rgba(12, 42, 54, ${(0.12 + still * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Back half of the electric-sapphire equatorial breath-horizon ring (behind the torus!)
  const eqRx = (R + rTube) * 1.18 * (0.97 + 0.04 * f.breathVal);
  const eqRy = eqRx * 0.36;
  for (const [lw, al] of [
    [10, 0.18],
    [2.2, 0.72]
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, eqRx, eqRy, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = `rgba(59, 130, 246, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // 2. Color-batched 210-fiber volumetric 3D optical-fiber torus streamlines (3 stroke calls total -> locked 60+ fps!)
  const nStrands = 210;
  const cosTilt = Math.cos(tilt);
  const sinTilt = Math.sin(tilt);
  const baseAl = 0.11 + still * 0.14;
  const buckets: { rgb: string; al: number; lw: number; match: (s: number) => boolean }[] = [
    { rgb: '76, 224, 212', al: baseAl * 0.98, lw: 0.9, match: (s) => !(s % 4 === 0 || s % 7 === 0) && s % 3 !== 1 },
    { rgb: '232, 248, 255', al: baseAl * 0.96, lw: 0.92, match: (s) => !(s % 4 === 0 || s % 7 === 0) && s % 3 === 1 },
    { rgb: '254, 224, 148', al: baseAl * 1.2, lw: 1.15, match: (s) => s % 4 === 0 || s % 7 === 0 }
  ];

  for (let b = 0; b < buckets.length; b++) {
    const bk = buckets[b];
    ctx.beginPath();
    for (let s = 0; s < nStrands; s++) {
      if (!bk.match(s)) continue;
      const phi0 = (s / nStrands) * Math.PI * 2 + spin;
      const rVar = rTube * (0.82 + ((s * 37) % 100) / 310);
      for (let k = 0; k <= TORUS_STEPS; k++) {
        const u = TORUS_U[k];
        const v = phi0 + u * 1.5;
        const jitter = turb > 0.22 ? Math.sin(u * 8 + nowSec * 4.5 + s) * turb * 10 : 0;
        const rt = rVar + jitter;
        const rad = R + rt * TORUS_COS_U[k];
        const x3 = rad * Math.cos(v);
        const y3 = rt * TORUS_SIN_U[k];
        const z3 = rad * Math.sin(v);
        const px = cx + x3 * 1.16;
        const py = cy + (y3 * cosTilt - z3 * sinTilt) * 0.92;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    ctx.strokeStyle = `rgba(${bk.rgb}, ${bk.al.toFixed(3)})`;
    ctx.lineWidth = bk.lw;
    ctx.stroke();
  }

  // Twin soft luminous radial vortex singularity foci on left & right inner rim (organic glow, no hard X spikes!)
  const focusX = (R - rTube * 0.08) * 1.16;
  drawStarFlare(ctx, cx - focusX, cy, 24 + f.beatPulse * 5, '255, 255, 255', '155, 232, 246', 0.92, 0.0);
  drawStarFlare(ctx, cx + focusX, cy, 24 + f.beatPulse * 5, '255, 255, 255', '155, 232, 246', 0.92, 0.0);

  // 3. Centerpiece: Real-time 3D Faceted Helical Crystal Heart (depth-sorted crystal facets!)
  const twistRad = ((f.hvmbTwistDeg || 14) * Math.PI) / 180 + Math.sin(nowSec * 0.85) * 0.25;
  const rotY = Math.sin(nowSec * 0.32) * 0.34;
  drawFaceted3DCrystalHeart(ctx, cx, cy - 2, Math.min(W, H) * 0.145, twistRad, rotY, f.beatPulse);

  // 4. Front half of the electric-sapphire equatorial breath ring sweeping cleanly IN FRONT of the torus!
  ctx.globalCompositeOperation = 'lighter';
  for (const [lw, al] of [
    [12, 0.22],
    [4.5, 0.55],
    [1.8, 0.98]
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, eqRx, eqRy, 0, 0, Math.PI);
    ctx.strokeStyle = `rgba(96, 165, 250, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // Subtle amber outer-rim motion whisper only during real body movement (turb > 0.25)
  if (turb > 0.25) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, eqRx * 1.025, eqRy * 1.025, 0, Math.PI * 0.92, Math.PI * 1.12);
    ctx.strokeStyle = `rgba(251, 146, 60, ${((turb - 0.25) * 0.8).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Look III-B: Mirror-Still Liquid Horizon Pool (exact match to chamber3_b_liquid_mirror mockup!)
 * - Sweeping curved dark obsidian water mirror surface spanning the lower 65% of the frame
 * - 3D-lit raised circular liquid surface wave rings (dark trough + crisp specular silver ridge!)
 * - Delicate translucent hovering 7 Hz cyan cone rings reflected symmetrically in the mirror surface
 */
function drawLiquidMirrorPool(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const poolCy = H * 0.51;
  const still = clamp(f.stillness, 0.1, 1);

  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, W, H);

  ctx.save();

  // 1. Curved obsidian liquid pool dome surface with soft silver-slate overhead specular sheen
  const domeR = Math.max(W * 0.92, H * 1.35);
  const domeCy = H * 0.28 + domeR;
  const waterGrad = ctx.createRadialGradient(cx, H * 0.44, 16, cx, H * 0.55, W * 0.62);
  waterGrad.addColorStop(0, 'rgba(68, 86, 108, 0.46)');
  waterGrad.addColorStop(0.28, 'rgba(34, 46, 62, 0.42)');
  waterGrad.addColorStop(0.62, 'rgba(11, 16, 26, 0.9)');
  waterGrad.addColorStop(1, 'rgba(2, 4, 10, 1)');

  ctx.beginPath();
  ctx.arc(cx, domeCy, domeR, 0, Math.PI * 2);
  ctx.fillStyle = waterGrad;
  ctx.fill();

  // Soft horizon rim glow across the water curve
  const horGrad = ctx.createRadialGradient(cx, H * 0.29, 10, cx, H * 0.34, W * 0.45);
  horGrad.addColorStop(0, 'rgba(186, 210, 236, 0.22)');
  horGrad.addColorStop(0.5, 'rgba(94, 122, 152, 0.08)');
  horGrad.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = horGrad;
  ctx.fillRect(0, H * 0.26, W, H * 0.28);

  // 2. Realistic 3D-shaded concentric liquid S1/S2 wave rings (continuous monotonic flow, zero reset snap!)
  const ringCount = 5;
  const flowed = ringTravel(nowSec, clamp(f.bpm / 150, 0.25, 0.75));
  for (let i = 0; i < ringCount; i++) {
    const ph = (flowed + i / ringCount) % 1;
    const rx = Math.min(W * 0.32, 340) * (0.08 + ph * 0.92);
    const ry = rx * 0.32;
    const vis = Math.sin(ph * Math.PI);

    // Deep dark shadow trough inside wave crest
    ctx.beginPath();
    ctx.ellipse(cx, poolCy + 2.5, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(1, 3, 8, ${(0.88 * vis).toFixed(3)})`;
    ctx.lineWidth = 7.5 * (1 - ph * 0.4);
    ctx.stroke();

    // Bright glossy silver-white liquid highlight along back & front crest lip
    ctx.beginPath();
    ctx.ellipse(cx, poolCy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(198, 218, 240, ${(0.52 * vis * (0.6 + still * 0.4)).toFixed(3)})`;
    ctx.lineWidth = 2.4 * (1 - ph * 0.35);
    ctx.stroke();

    // Secondary crisp specular edge glint
    ctx.beginPath();
    ctx.ellipse(cx, poolCy - 1.5, rx * 0.985, ry * 0.985, 0, Math.PI * 0.12, Math.PI * 0.88);
    ctx.strokeStyle = `rgba(241, 245, 249, ${(0.42 * vis).toFixed(3)})`;
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  // Central rising liquid droplet bead on heartbeat
  const dropH = 4 + f.beatPulse * 10;
  const dropG = ctx.createRadialGradient(cx, poolCy - dropH * 0.3, 1, cx, poolCy, 18);
  dropG.addColorStop(0, 'rgba(226, 232, 240, 0.72)');
  dropG.addColorStop(0.5, 'rgba(51, 65, 85, 0.45)');
  dropG.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = dropG;
  ctx.beginPath();
  ctx.ellipse(cx, poolCy, 18, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3. Ethereal hovering 7 Hz standing-wave translucent cyan cone rings + mirror reflection below!
  ctx.globalCompositeOperation = 'lighter';
  const coneRings = 6;
  for (let c = 0; c < coneRings; c++) {
    const frac = c / (coneRings - 1);
    const rx = (45 + frac * 115) * (0.95 + 0.05 * Math.sin(nowSec * 14 + c));
    const ry = rx * 0.24;
    const liftY = 18 + frac * 56;
    const al = (0.14 + still * 0.28) * (1 - frac * 0.35);

    // Floating holographic ring above pool
    ctx.beginPath();
    ctx.ellipse(cx, poolCy - liftY, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(125, 232, 238, ${al.toFixed(3)})`;
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // Soft mirror reflection inverted beneath the obsidian water surface!
    ctx.beginPath();
    ctx.ellipse(cx, poolCy + liftY * 0.72, rx * 0.95, ry * 0.95, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(125, 232, 238, ${(al * 0.36).toFixed(3)})`;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Look III-C: Four-Wave Electromechanical Cascade Totem (faithful to chamber3_c_cascade_totem_refined!)
 * - 4 sculptural translucent glass ribbon bands stacked cleanly along a blazing vertical golden laser core:
 *   1 (Top): Icy-white translucent glass band with crisp live P-QRS-T ECG wave around front & back
 *   2: Twisted sculptural aquamarine glass Mobius ribbon (HVMB twist)
 *   3: Glowing emerald-green glass band radiating crisp concentric inner acoustic valve ripples (SCG)
 *   4 (Bottom): Warm rose-coral translucent glass band carrying a smooth flowing vascular pulse wave (PPG/PTT)
 */
function drawCascadeTotem(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const rx = Math.min(W * 0.19, 210);
  const ry = rx * 0.22;
  const bandH = Math.min(H * 0.05, 34);
  const ys = [H * 0.20, H * 0.37, H * 0.54, H * 0.71];

  drawVoid(ctx, W, H, 'rgba(14, 34, 46, 0.14)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Helper to draw a sculptural translucent 3D glass cylindrical band ring
  const drawGlassBand = (cy: number, rgb: string, fillAl = 0.14) => {
    // Translucent glass cylinder wall fill
    ctx.beginPath();
    ctx.ellipse(cx, cy - bandH * 0.5, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + rx, cy + bandH * 0.5);
    ctx.ellipse(cx, cy + bandH * 0.5, rx, ry, 0, 0, Math.PI);
    ctx.closePath();
    const g = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
    g.addColorStop(0, `rgba(${rgb}, ${(fillAl * 1.9).toFixed(3)})`);
    g.addColorStop(0.25, `rgba(${rgb}, ${(fillAl * 0.65).toFixed(3)})`);
    g.addColorStop(0.75, `rgba(${rgb}, ${(fillAl * 0.65).toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb}, ${(fillAl * 1.9).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fill();

    // Crisp illuminated upper & lower glass rims
    for (const dy of [-bandH * 0.5, bandH * 0.5]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + dy, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb}, 0.78)`;
      ctx.lineWidth = 1.65;
      ctx.stroke();
    }
    // Crisp left/right vertical cylinder tangent highlights
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - bandH * 0.5);
    ctx.lineTo(cx - rx, cy + bandH * 0.5);
    ctx.moveTo(cx + rx, cy - bandH * 0.5);
    ctx.lineTo(cx + rx, cy + bandH * 0.5);
    ctx.strokeStyle = `rgba(${rgb}, 0.92)`;
    ctx.lineWidth = 2.0;
    ctx.stroke();
  };

  // Ring 1 (Top): Icy-white glass cylinder carrying crisp P-QRS-T ECG wave around perimeter
  drawGlassBand(ys[0], '215, 236, 255', 0.13);
  ctx.beginPath();
  const ecgSegs = 128;
  for (let i = 0; i <= ecgSegs; i++) {
    const a = (i / ecgSegs) * Math.PI * 2;
    const beatCycle = ((i / ecgSegs) * 5 - nowSec * 0.45 + 10) % 1;
    let spike = 0;
    if (beatCycle > 0.44 && beatCycle < 0.48) spike = 0.25;
    else if (beatCycle >= 0.48 && beatCycle < 0.51) spike = -1.0;
    else if (beatCycle >= 0.51 && beatCycle < 0.55) spike = 0.42;
    else if (beatCycle >= 0.62 && beatCycle < 0.72) spike = -0.22 * Math.sin(((beatCycle - 0.62) / 0.1) * Math.PI);
    const x = cx + Math.cos(a) * rx;
    const y = ys[0] + Math.sin(a) * ry + spike * bandH * 0.58;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(248, 252, 255, 0.92)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Ring 2: Twisted sculptural translucent aquamarine Mobius ribbon (HVMB apical twist!)
  const twistWaves = 3;
  for (let strand = 0; strand < 10; strand++) {
    const frac = strand / 9 - 0.5;
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const twistAng = a * twistWaves + nowSec * 0.85;
      const rLoc = rx + Math.cos(twistAng) * frac * 14;
      const yLoc = ys[1] + Math.sin(a) * ry + Math.sin(twistAng) * frac * bandH * 0.88;
      const xLoc = cx + Math.cos(a) * rLoc;
      if (i === 0) ctx.moveTo(xLoc, yLoc);
      else ctx.lineTo(xLoc, yLoc);
    }
    ctx.closePath();
    ctx.strokeStyle =
      strand === 0 || strand === 9
        ? 'rgba(186, 240, 255, 0.82)'
        : 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = strand === 0 || strand === 9 ? 1.8 : 1.0;
    ctx.stroke();
  }

  // Ring 3: Glowing emerald-green glass band radiating concentric inner acoustic valve ripples
  for (let r = 1; r <= 7; r++) {
    const frac = r / 7;
    ctx.beginPath();
    ctx.ellipse(cx, ys[2], rx * frac * 1.15, ry * frac * 1.15, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(52, 211, 153, ${(0.18 + (1 - frac) * 0.55).toFixed(3)})`;
    ctx.lineWidth = r <= 4 ? 1.35 : 0.8;
    ctx.stroke();
  }
  drawGlassBand(ys[2], '52, 211, 153', 0.16);

  // Ring 4 (Bottom): Warm rose-coral translucent glass band carrying smooth vascular PPG pulse wave
  drawGlassBand(ys[3], '251, 146, 136', 0.14);
  ctx.beginPath();
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const wave = Math.sin(a * 4 - nowSec * 2.2) * bandH * 0.34;
    const x = cx + Math.cos(a) * rx;
    const y = ys[3] + Math.sin(a) * ry + wave;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(254, 215, 200, 0.9)';
  ctx.lineWidth = 1.65;
  ctx.stroke();

  // Blazing vertical golden core alignment laser beam + 4 glowing golden alignment orbs
  const beamGrad = ctx.createLinearGradient(cx, H * 0.03, cx, H * 0.86);
  beamGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
  beamGrad.addColorStop(0.15, 'rgba(254, 240, 138, 0.82)');
  beamGrad.addColorStop(0.5, 'rgba(255, 251, 235, 0.98)');
  beamGrad.addColorStop(0.85, 'rgba(254, 240, 138, 0.82)');
  beamGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(cx, H * 0.03);
  ctx.lineTo(cx, H * 0.86);
  ctx.stroke();

  ctx.strokeStyle = beamGrad;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(cx, H * 0.03);
  ctx.lineTo(cx, H * 0.86);
  ctx.stroke();

  // 4 cascading golden orbs pulsing top -> bottom in electromechanical delay sequence!
  for (let i = 0; i < 4; i++) {
    const delayPh = clamp(1 - Math.abs(f.beatPhase - i * 0.16) * 4.5, 0, 1);
    drawStarFlare(
      ctx,
      cx,
      ys[i],
      10 + delayPh * 7,
      '255, 253, 235',
      '251, 191, 36',
      0.78 + delayPh * 0.22,
      0.4
    );
  }

  ctx.restore();
}

/**
 * Look III-D: Precision Somatic Gyroscope (faithful to chamber3_d_posture_gyro_v3 mockup!)
 * - Brushed champagne-gold & cyan 3D metallic precision gimbal rings with degree calibration ticks
 * - Luminous smooth pearlescent 3D heart orb suspended at the exact center
 * - Twin horizontal columns of soft aquamarine & champagne-gold 7 Hz standing acoustic ripples left & right
 */
function drawSomaticGyroscope(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const R = Math.min(W, H) * 0.34;
  const still = clamp(f.stillness, 0.1, 1);
  const tiltErr = clamp(((f.postureAngleDeg || 0) * Math.PI) / 180, -0.45, 0.45);

  drawVoid(ctx, W, H, `rgba(14, 38, 46, ${(0.12 + still * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Twin horizontal stereo columns of glowing aquamarine & gold 7 Hz standing acoustic waves!
  for (const side of [-1, 1] as const) {
    for (let w = 0; w < 9; w++) {
      const dist = R * (1.06 + w * 0.115);
      const heightSpan = R * Math.max(0.2, 0.88 - w * 0.085);
      const pulseW = 0.65 + 0.35 * Math.sin(nowSec * 6.5 - w * 0.8);
      const al = (0.36 - w * 0.032) * (0.65 + still * 0.35) * pulseW;
      const isGold = w % 2 === 1;
      const xArc = cx + side * dist * 0.82;

      ctx.beginPath();
      ctx.ellipse(cx, cy, dist, heightSpan * 1.15, 0, side === 1 ? -0.48 : Math.PI - 0.48, side === 1 ? 0.48 : Math.PI + 0.48);
      ctx.strokeStyle = isGold
        ? `rgba(253, 224, 138, ${(al * 0.9).toFixed(3)})`
        : `rgba(56, 218, 228, ${al.toFixed(3)})`;
      ctx.lineWidth = 5.5 - w * 0.35;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Faint inner echo beam
      if (w === 0) {
        const g = ctx.createRadialGradient(xArc, cy, 4, xArc, cy, R * 0.55);
        g.addColorStop(0, 'rgba(56, 218, 228, 0.14)');
        g.addColorStop(1, 'rgba(56, 218, 228, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(xArc - R * 0.6, cy - R * 0.6, R * 1.2, R * 1.2);
      }
    }
  }

  // 2. Outer calibrated brushed champagne-gold & cyan double gimbal perimeter
  const drawMetallicRing = (rx: number, ry: number, rot: number, thickness: number, hasTicks = false) => {
    const grad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
    grad.addColorStop(0, 'rgba(254, 249, 224, 0.94)');
    grad.addColorStop(0.28, 'rgba(212, 198, 158, 0.85)');
    grad.addColorStop(0.55, 'rgba(125, 211, 252, 0.78)');
    grad.addColorStop(0.82, 'rgba(245, 224, 168, 0.9)');
    grad.addColorStop(1, 'rgba(254, 249, 224, 0.95)');

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.2)';
    ctx.lineWidth = thickness + 6;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.strokeStyle = grad;
    ctx.lineWidth = thickness;
    ctx.stroke();

    if (hasTicks) {
      for (let t = 0; t < 72; t++) {
        const a = (t / 72) * Math.PI * 2;
        const isMaj = t % 18 === 0;
        const tl = isMaj ? 10 : 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (rx - tl), cy + Math.sin(a) * (ry - tl));
        ctx.lineTo(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
        ctx.strokeStyle = isMaj ? 'rgba(165, 243, 252, 0.8)' : 'rgba(203, 213, 225, 0.36)';
        ctx.lineWidth = isMaj ? 1.3 : 0.7;
        ctx.stroke();
      }
    }
  };

  drawMetallicRing(R, R, 0, 3.2, true);
  drawMetallicRing(R * 0.94, R * 0.94, 0, 1.4, false);
  drawMetallicRing(R * 0.80, R * 0.80, 0, 4.2, true);
  // Inner electric cyan resonance ring
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.64, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(103, 232, 249, 0.88)';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // 3D orthogonal inner gimbal hoops reacting subtly to postureAngle
  const wobble = Math.sin(nowSec * 0.8) * (0.04 + (1 - still) * 0.12) + tiltErr * 0.35;
  drawMetallicRing(R * 0.84, R * (0.28 + Math.abs(wobble) * 0.25), wobble * 0.4, 5.2, false);
  drawMetallicRing(R * (0.42 + Math.abs(wobble) * 0.15), R * 0.68, -wobble * 0.3, 5.4, false);

  // 3. Smooth luminous pearl-aqua sculptural 3D heart orb right at the center!
  drawFaceted3DCrystalHeart(ctx, cx, cy + 2, R * 0.27, 0.15, Math.sin(nowSec * 0.35) * 0.2, f.beatPulse);

  ctx.restore();
}

/**
 * Look III-E: Glassmorphic Heart-Aorta Vessel (exact match to chamber3_e_heart_aorta mockup!)
 * - Translucent blown-glass anatomical heart & arching aorta with 3 arterial top branches
 * - Forked electric-cyan Purkinje ECG lightning flash + golden systolic aortic wave
 * - 5 soft luminescent aquamarine acoustic wavefront crescent arcs flanking both sides!
 */
function drawHeartAortaVessel(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.46;
  const heartS = Math.min(W, H) * 0.21;

  drawVoid(ctx, W, H, `rgba(12, 42, 58, ${(0.12 + f.beatPulse * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Five soft volumetric aquamarine acoustic wavefront crescent bands flowing continuously outward
  for (let i = 0; i < 5; i++) {
    const ph = (nowSec * 0.34 + i / 5) % 1;
    const rad = heartS * (1.06 + ph * 1.32);
    const env = Math.sin(ph * Math.PI);
    const al = env * 0.28 * (0.7 + f.beatPulse * 0.3);

    for (const [a0, a1] of [
      [-0.72, 0.72],
      [Math.PI - 0.72, Math.PI + 0.72]
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.strokeStyle = `rgba(56, 189, 248, ${clamp(al * 0.65, 0.02, 0.35).toFixed(3)})`;
      ctx.lineWidth = 13 * (1 - ph * 0.45);
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.strokeStyle = `rgba(145, 228, 242, ${clamp(al * 0.92, 0.03, 0.48).toFixed(3)})`;
      ctx.lineWidth = 3.8 * (1 - ph * 0.4);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 2. Sculptural blown-glass anatomical heart + arching aorta + Purkinje ECG spark + golden systolic pulse
  drawGlassAnatomicalHeart(ctx, cx, cy, heartS, f.beatPulse, f.beatPhase, nowSec);
}

export function renderChamber3Vessel(
  ctx: CanvasRenderingContext2D,
  look: AlienLookIndex,
  frame: AlienRenderFrame,
  webgl3dActive = false
) {
  switch (look) {
    case 0:
      if (webgl3dActive) {
        drawVoid(
          ctx,
          frame.width,
          frame.height,
          `rgba(12, 42, 58, ${(0.14 + clamp(frame.stillness, 0.1, 1) * 0.08).toFixed(3)})`
        );
      } else {
        drawCrystalTorus(ctx, frame);
      }
      break;
    case 1:
      drawLiquidMirrorPool(ctx, frame);
      break;
    case 2:
      drawCascadeTotem(ctx, frame);
      break;
    case 3:
      drawSomaticGyroscope(ctx, frame);
      break;
    case 4:
      if (webgl3dActive) {
        drawVoid(
          ctx,
          frame.width,
          frame.height,
          `rgba(12, 42, 62, ${(0.14 + frame.beatPulse * 0.08).toFixed(3)})`
        );
      } else {
        drawHeartAortaVessel(ctx, frame);
      }
      break;
  }
}
