/**
 * Chamber IV: The Harmonic Mind Sphere — Goal: Inner Perception & Acoustic Flow
 * Photorealistic 60 fps implementations faithful to mockups IV-A through IV-E:
 *   0 (IV-A): Interoceptive Liquid-Glass Sphere (bright porcelain-opalescent iridescent glass orb + 16 fine concentric acoustic rings + 3D depth-occluded 28-strand ribbed aqua ribbon + blazing golden rim arc + diamond stars)
 *   1 (IV-B): Radial Just-Intonation Star-Harp (12 glowing ratio nodes + taut polychromatic laser chords + vertex ripples)
 *   2 (IV-C): Probabilistic Time-Horizon Aperture (Inverse-Gaussian cyan-gold mist crest + dark aperture + 3 nested glowing time arcs)
 *   3 (IV-D): Dual-Halo Voice & Heart Interferometer (woven gold-coral inner heart ring + cyan-violet vocal wave)
 *   4 (IV-E): Photonic Reserve Core (5 luminous concentric neuro-capacitance shells + cardinal vernier ticks + rising sparks)
 */

import type { AlienLookIndex, AlienRenderFrame } from '../alienTypes';
import { drawStarFlare } from './alienBloom';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function drawVoidBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, accentRgba: string) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, w, h);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.46, 10, w * 0.5, h * 0.46, Math.max(w, h) * 0.58);
  bg.addColorStop(0, accentRgba);
  bg.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Look IV-A: Interoceptive Liquid-Glass Sphere (exact match to chamber4_a_interoceptive_sphere mockup!)
 * - 16 whisper-fine concentric hairline acoustic rings radiating serenely behind the sphere
 * - 28-strand gossamer ribbed aqua-violet translucent ribbon passing BEHIND the upper sphere
 *   and sweeping IN FRONT of the lower sphere (authentic 3D depth occlusion!)
 * - Bright pearlescent-opalescent blown liquid-glass sphere: porcelain-white luminous center,
 *   aqua-silver curved liquid dome reflections, warm amber-gold caustic inner pool lower-right,
 *   lilac-rose subsurface tint lower-left, razor-crisp glowing glass rim!
 * - Always-poised blazing golden rim arc hugging the upper-right rim (flares brightly on Space/click tap!)
 *   + jewel-like 4-point diamond golden star-nodes floating around the sphere
 */
function drawInteroceptiveSphere(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.465;
  const pulse = f.blindFeelMode ? 0.03 : f.beatPulse;
  const R = Math.min(W, H) * 0.205 * (1 + (f.blindFeelMode ? 0 : pulse * 0.025) + (f.breathVal - 0.5) * 0.025);
  const consonance = clamp(f.consonance, 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(26, 32, 54, ${(0.12 + consonance * 0.08).toFixed(3)})`);

  // 1. 16 Whisper-fine concentric hairline acoustic rings gliding seamlessly outward (zero snap!)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const rippleVis = f.blindFeelMode ? 0.14 : 1.0;
  const ringDrift = (nowSec * 0.085) % (1 / 16);
  for (let i = 0; i < 16; i++) {
    const frac = i / 16 + ringDrift;
    const rr = R * (1.06 + frac * 0.92);
    const env = Math.sin(Math.min(1, frac) * Math.PI);
    const al = (1 - frac) * 0.24 * (0.45 + env * 0.55) * rippleVis;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(186, 224, 248, ${al.toFixed(3)})`;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Helper to draw either the BACK half (sin(th) < 0) or FRONT half (sin(th) >= 0) of the 28-strand ribbed aqua ribbon!
  const voiceAmp = 0.72 + clamp(f.voiceLevel * 0.8 + f.breathVal * 0.3, 0, 1) * 0.35;
  const tilt = -0.19 + Math.sin(nowSec * 0.28) * 0.035;
  const drawRibbedVocalRibbon = (frontHalf: boolean) => {
    const strands = 26;
    const rxBase = R * 1.66;
    const ryBase = R * 0.54;
    const tStart = frontHalf ? -0.14 : Math.PI - 0.14;
    const tEnd = frontHalf ? Math.PI + 0.14 : Math.PI * 2 + 0.14;
    const segs = 72;

    for (let s = 0; s < strands; s++) {
      const u = s / (strands - 1); // 0..1
      const bandOffset = (u - 0.5) * R * 0.38 * voiceAmp;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const th = tStart + (i / segs) * (tEnd - tStart);
        // Sculptural flared S-curve twist along the ribbon edge
        const flare = Math.sin(th * 2 + nowSec * 0.55) * R * 0.09;
        const lx = Math.cos(th) * (rxBase + bandOffset * 0.35);
        const ly = Math.sin(th) * (ryBase + flare) + bandOffset * (0.45 + 0.55 * Math.abs(Math.cos(th)));
        const px = cx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
        const py = cy + lx * Math.sin(tilt) + ly * Math.cos(tilt);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      const isEdge = u < 0.08 || u > 0.92;
      const isAqua = u < 0.58;
      const depthFade = frontHalf ? 1.0 : 0.45;
      const al = (isEdge ? 0.52 : 0.11) * depthFade;
      ctx.strokeStyle = isAqua
        ? `rgba(110, 231, 224, ${al.toFixed(3)})`
        : `rgba(167, 155, 250, ${al.toFixed(3)})`;
      ctx.lineWidth = isEdge ? 1.45 : 0.65;
      ctx.stroke();
    }
  };

  // Draw BACK half of ribbed ribbon BEHIND the liquid-glass sphere!
  drawRibbedVocalRibbon(false);

  // 2. Sculptural Bright Pearlescent-Opalescent Blown Liquid-Glass Sphere (exact mockup centerpiece!)
  ctx.globalCompositeOperation = 'source-over';

  // Base bright opalescent porcelain-pearl gradient
  const pearlBase = ctx.createRadialGradient(
    cx - R * 0.22,
    cy - R * 0.26,
    R * 0.05,
    cx,
    cy,
    R
  );
  pearlBase.addColorStop(0.0, 'rgba(246, 252, 255, 0.96)');
  pearlBase.addColorStop(0.28, 'rgba(218, 240, 246, 0.92)');
  pearlBase.addColorStop(0.58, 'rgba(176, 198, 222, 0.88)');
  pearlBase.addColorStop(0.84, 'rgba(128, 134, 172, 0.85)');
  pearlBase.addColorStop(1.0, 'rgba(72, 92, 128, 0.92)');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = pearlBase;
  ctx.fill();

  // Internal clipped liquid iridescent caustics, aqua dome ripple & warm amber-gold lower-right reflection
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.985, 0, Math.PI * 2);
  ctx.clip();

  // Soft warm golden-champagne caustic pool inside lower-right glass wall (signature mockup warmth!)
  const amberPool = ctx.createRadialGradient(
    cx + R * 0.34,
    cy + R * 0.36,
    R * 0.04,
    cx + R * 0.32,
    cy + R * 0.32,
    R * 0.68
  );
  amberPool.addColorStop(0, 'rgba(255, 214, 130, 0.82)');
  amberPool.addColorStop(0.38, 'rgba(238, 168, 92, 0.44)');
  amberPool.addColorStop(1, 'rgba(238, 168, 92, 0)');
  ctx.fillStyle = amberPool;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Soft iridescent lilac-rose subsurface rim glow along lower-left wall
  const rosePool = ctx.createRadialGradient(
    cx - R * 0.42,
    cy + R * 0.38,
    R * 0.04,
    cx - R * 0.38,
    cy + R * 0.32,
    R * 0.72
  );
  rosePool.addColorStop(0, 'rgba(216, 165, 226, 0.56)');
  rosePool.addColorStop(0.45, 'rgba(125, 211, 252, 0.32)');
  rosePool.addColorStop(1, 'rgba(125, 211, 252, 0)');
  ctx.fillStyle = rosePool;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Sculptural fluid mercury-glass top specular meniscus highlight (soft feathered glass sheen, zero hard arc!)
  const wobbleX = Math.sin(nowSec * 0.65) * R * 0.06;
  const wobbleY = Math.cos(nowSec * 0.52) * R * 0.04;
  ctx.globalCompositeOperation = 'lighter';
  const topHighlight = ctx.createRadialGradient(
    cx - R * 0.12 + wobbleX,
    cy - R * 0.48 + wobbleY,
    R * 0.02,
    cx - R * 0.06 + wobbleX,
    cy - R * 0.36 + wobbleY,
    R * 0.56
  );
  topHighlight.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  topHighlight.addColorStop(0.42, 'rgba(186, 244, 252, 0.28)');
  topHighlight.addColorStop(1, 'rgba(186, 244, 252, 0)');
  ctx.fillStyle = topHighlight;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Organic silky internal liquid pearl ripple curves (gives genuine fluid glass depth!)
  const rippleOrb = ctx.createRadialGradient(
    cx + R * 0.26 - wobbleX,
    cy - R * 0.32 + wobbleY,
    R * 0.04,
    cx + R * 0.24,
    cy - R * 0.24,
    R * 0.52
  );
  rippleOrb.addColorStop(0, 'rgba(145, 236, 245, 0.42)');
  rippleOrb.addColorStop(0.55, 'rgba(120, 175, 215, 0.18)');
  rippleOrb.addColorStop(1, 'rgba(120, 175, 215, 0)');
  ctx.fillStyle = rippleOrb;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Subtle dark-slate refracted horizon shadow band along outer rim for realistic glass thickness!
  ctx.globalCompositeOperation = 'source-over';
  const rimShade = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
  rimShade.addColorStop(0, 'rgba(15, 23, 42, 0)');
  rimShade.addColorStop(0.84, 'rgba(30, 48, 78, 0.18)');
  rimShade.addColorStop(1, 'rgba(186, 230, 253, 0.48)');
  ctx.fillStyle = rimShade;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.restore();

  // Crisp luminous outer glass sphere edge rim
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(224, 246, 255, 0.86)';
  ctx.lineWidth = 1.65 + pulse * 1.1;
  ctx.stroke();

  // Draw FRONT half of the ribbed aqua-violet vocal ribbon sweeping cleanly IN FRONT of the lower sphere!
  drawRibbedVocalRibbon(true);

  // 3. Blazing Golden Upper-Right Interoception Rim Arc + Leading Diamond Star (signature mockup motif!)
  const arcBoost = 0.65 + clamp(f.interoArcFlash, 0, 1) * 0.35;
  const arcStart = -Math.PI * 0.5;
  const arcEnd = -Math.PI * 0.12 + Math.sin(nowSec * 0.4) * 0.05;
  const arcR = R * 1.24;
  for (const [lw, al] of [
    [10, 0.18 * arcBoost],
    [4.2, 0.52 * arcBoost],
    [1.8, 0.96 * arcBoost]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, arcStart, arcEnd);
    ctx.strokeStyle = `rgba(254, 240, 138, ${al.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // Diamond starburst anchored at the apex tip of the golden rim arc!
  drawStarFlare(
    ctx,
    cx + Math.cos(arcStart) * arcR,
    cy + Math.sin(arcStart) * arcR,
    11 + f.interoArcFlash * 8,
    '255, 253, 240',
    '251, 191, 36',
    0.96,
    0.95
  );

  // 4. Jewel-like Orbiting 4-Point Diamond Golden Star-Nodes floating around the sphere
  const defaultStarCoords: [number, number][] = [
    [-2.05, 0.38],
    [-2.52, -0.18],
    [-1.82, -0.56],
    [1.48, -0.92],
    [2.18, -0.52],
    [2.68, -0.22],
    [2.05, 0.44],
    [1.52, 0.84]
  ];
  for (let i = 0; i < defaultStarCoords.length; i++) {
    const [dx, dy] = defaultStarCoords[i];
    const drift = Math.sin(nowSec * 0.55 + i * 1.7) * 5;
    const sx = cx + dx * R + drift;
    const sy = cy + dy * R + Math.cos(nowSec * 0.48 + i) * 4;
    const twinkle = 0.72 + 0.28 * Math.sin(nowSec * 2.2 + i * 2.1);
    drawStarFlare(ctx, sx, sy, 6.5 + (i % 2) * 2.5, '255, 252, 232', '251, 191, 36', 0.82 * twinkle, 0.9);
  }
  // Extra earned stars from user Space/click interoceptive taps!
  for (let i = 0; i < f.interoStars.length; i++) {
    const st = f.interoStars[i];
    const ang = st.angle + nowSec * 0.14;
    const sx = cx + Math.cos(ang) * R * st.radiusFrac;
    const sy = cy + Math.sin(ang) * R * st.radiusFrac * 0.78;
    drawStarFlare(ctx, sx, sy, 9 + st.accuracy * 6, '255, 254, 240', '251, 191, 36', 0.95, 1.05);
  }

  ctx.restore();
}

/**
 * Look IV-B: Radial Just-Intonation Star-Harp (faithful to chamber4_b_just_intonation_harp mockup)
 */
function drawJustIntonationHarp(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.46;
  const R = Math.min(W, H) * 0.32;
  const consonance = clamp(f.consonance, 0, 1);
  const pulse = f.beatPulse;
  const ratio = clamp(f.harmonicRatio || 1.5, 1.0, 2.0);

  drawVoidBackdrop(ctx, W, H, `rgba(42, 32, 78, ${(0.12 + consonance * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const [rMul, al] of [
    [1.0, 0.42],
    [1.035, 0.14],
    [0.62, 0.08]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * rMul, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(186, 230, 253, ${al})`;
    ctx.lineWidth = rMul === 1.0 ? 1.25 : 0.7;
    ctx.stroke();
  }

  const N = 12;
  const nodes: { x: number; y: number; ang: number }[] = [];
  for (let i = 0; i < N; i++) {
    const ang = -Math.PI / 2 + (i / N) * Math.PI * 2;
    nodes.push({ x: cx + Math.cos(ang) * R, y: cy + Math.sin(ang) * R, ang });
  }

  const semitoneJump = clamp(Math.round(12 * Math.log2(ratio)), 1, 11);
  const rootIdx = ((f.beatCount % N) + N) % N;

  const chordSpecs: { step: number; offset: number; color: string; glow: string; width: number }[] = [
    { step: 4, offset: 0, color: 'rgba(254, 240, 138, 0.95)', glow: 'rgba(251, 191, 36, 0.38)', width: 2.0 },
    { step: 4, offset: 2, color: 'rgba(253, 186, 116, 0.76)', glow: 'rgba(251, 146, 60, 0.28)', width: 1.45 },
    { step: 5, offset: rootIdx % 3, color: 'rgba(56, 189, 248, 0.84)', glow: 'rgba(45, 212, 191, 0.3)', width: 1.55 },
    { step: Math.max(2, semitoneJump), offset: rootIdx % 4, color: 'rgba(244, 114, 182, 0.7)', glow: 'rgba(192, 132, 252, 0.26)', width: 1.35 }
  ];

  for (let cIdx = 0; cIdx < chordSpecs.length; cIdx++) {
    const spec = chordSpecs[cIdx];
    const visited = new Set<string>();
    const count = spec.step === 4 ? 3 : spec.step === 5 ? 6 : 5;
    let cur = spec.offset % N;
    for (let k = 0; k < count; k++) {
      const nxt = (cur + spec.step) % N;
      const key = `${Math.min(cur, nxt)}-${Math.max(cur, nxt)}`;
      if (!visited.has(key)) {
        visited.add(key);
        const a = nodes[cur];
        const b = nodes[nxt];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const vibAmp = (1.6 + pulse * 8.5 * (0.5 + consonance * 0.5)) * Math.sin(nowSec * (8.5 + cIdx * 2.1) + k * 1.4);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx + nx * vibAmp, my + ny * vibAmp, b.x, b.y);
        ctx.strokeStyle = spec.glow;
        ctx.lineWidth = spec.width * 4.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx + nx * vibAmp, my + ny * vibAmp, b.x, b.y);
        ctx.strokeStyle = spec.color;
        ctx.lineWidth = spec.width;
        ctx.stroke();
      }
      cur = nxt;
    }
  }

  const activeSet = new Set<number>([
    rootIdx,
    (rootIdx + semitoneJump) % N,
    (rootIdx + 4) % N,
    (rootIdx + 7) % N
  ]);
  for (let i = 0; i < N; i++) {
    const nd = nodes[i];
    const isActive = activeSet.has(i);
    if (isActive) {
      const ripR = 10 + f.beatPhase * 42;
      const ripAlpha = (1 - f.beatPhase) * (0.55 + consonance * 0.3);
      ctx.beginPath();
      ctx.arc(nd.x, nd.y, ripR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(253, 224, 71, ${ripAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    drawStarFlare(
      ctx,
      nd.x,
      nd.y,
      isActive ? 9 + pulse * 4 : 5.5,
      '255, 253, 240',
      isActive ? '251, 191, 36' : '56, 189, 248',
      isActive ? 0.96 : 0.72,
      isActive ? 0.7 : 0.35
    );
  }

  ctx.restore();
}

/**
 * Look IV-C: Probabilistic Time-Horizon Aperture (faithful to chamber4_c_time_horizon mockup)
 */
function drawTimeHorizonAperture(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.47;
  const R = Math.min(W, H) * 0.255;
  const hazard = clamp(f.oraclePhase, 0, 1);

  drawVoidBackdrop(ctx, W, H, 'rgba(18, 42, 68, 0.15)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const peakAngle = -Math.PI * 0.5 + (hazard - 0.5) * 0.45;
  const mistLayers = 22;
  for (let l = 0; l < mistLayers; l++) {
    const frac = l / (mistLayers - 1);
    const layerAmp = R * (0.06 + frac * 0.36) * (0.8 + f.coherence * 0.32 + f.beatPulse * 0.16);
    ctx.beginPath();
    const segs = 160;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      let dA = a - peakAngle;
      while (dA > Math.PI) dA -= Math.PI * 2;
      while (dA < -Math.PI) dA += Math.PI * 2;
      const primary = Math.exp(-Math.pow(dA / (0.3 + frac * 0.08), 2));
      const shoulderL = 0.4 * Math.exp(-Math.pow((dA + 0.85) / 0.46, 2));
      const shoulderR = 0.46 * Math.exp(-Math.pow((dA - 0.8) / 0.44, 2));
      const ripple = Math.sin(a * 8 + nowSec * 1.1 + frac * 3) * 0.035 * (primary + shoulderL + shoulderR);
      const lift = (primary + shoulderL + shoulderR + ripple) * layerAmp;
      const rr = R * (1.01 + frac * 0.03) + lift;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const isGoldCrest = frac > 0.35 && frac < 0.65;
    const al = (0.045 + (1 - Math.abs(frac - 0.55) * 1.35) * 0.16) * (isGoldCrest ? 1.15 : 0.95);
    ctx.strokeStyle = isGoldCrest
      ? `rgba(253, 224, 71, ${clamp(al, 0.02, 0.38).toFixed(3)})`
      : `rgba(103, 232, 249, ${clamp(al, 0.02, 0.38).toFixed(3)})`;
    ctx.lineWidth = frac === mistLayers - 1 ? 1.85 : 0.85;
    ctx.stroke();
  }

  ctx.globalCompositeOperation = 'source-over';
  const voidGrad = ctx.createRadialGradient(cx, cy, R * 0.15, cx, cy, R);
  voidGrad.addColorStop(0, 'rgba(2, 4, 10, 0.96)');
  voidGrad.addColorStop(0.86, 'rgba(8, 16, 30, 0.9)');
  voidGrad.addColorStop(1, 'rgba(38, 72, 96, 0.45)');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = voidGrad;
  ctx.fill();

  ctx.globalCompositeOperation = 'lighter';
  for (const [rm, col, lw] of [
    [1.02, 'rgba(125, 211, 252, 0.58)', 1.85],
    [0.985, 'rgba(253, 224, 71, 0.34)', 1.0],
    [0.955, 'rgba(186, 230, 253, 0.44)', 1.25]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * rm, 0, Math.PI * 2);
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  const targetSweep = f.holdDurationSec > 0 ? clamp(f.holdDurationSec / 5.0, 0.04, 1) * Math.PI * 2 : ((nowSec % 5) / 5) * Math.PI * 1.45 + 0.5;
  const feltRatio = f.holdDurationSec > 0 ? clamp(f.holdDurationSec / 5.0, 0.04, 1.25) : clamp(f.lastHoldRatio || 0.94, 0.45, 1.35);
  const feltSweep = clamp(feltRatio, 0.15, 1.0) * Math.PI * 1.55;

  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.72, -Math.PI * 0.92, -Math.PI * 0.92 + Math.min(Math.PI * 1.75, targetSweep));
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.8)';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.62, -Math.PI * 0.85, -Math.PI * 0.85 + Math.PI * (0.4 + f.beatPhase * 1.35));
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.68)';
  ctx.lineWidth = 1.65;
  ctx.stroke();

  const holdActive = f.holdDurationSec > 0;
  for (const [lw, al] of [
    [holdActive ? 10 : 6, holdActive ? 0.3 : 0.15],
    [holdActive ? 3.2 : 2.1, holdActive ? 0.96 : 0.84]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.5, -Math.PI * 0.78, -Math.PI * 0.78 + feltSweep);
    ctx.strokeStyle = `rgba(251, 191, 36, ${al.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Look IV-D: Dual-Halo Voice & Heart Interferometer (faithful to chamber4_d_voice_interferometer mockup)
 */
function drawVoiceInterferometer(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.46;
  const R = Math.min(W, H) * 0.255;
  const voice = clamp(f.voiceLevel, 0, 1);
  const formant = clamp(f.voiceFormant, 0, 1);
  const consonance = clamp(f.consonance, 0, 1);
  const lockBlend = clamp(Math.max(voice * 0.7 + formant * 0.3, consonance * 0.85), 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(38, 22, 74, ${(0.12 + lockBlend * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const outerCount = 20;
  const segs = 160;
  for (let l = 0; l < outerCount; l++) {
    const u = l / (outerCount - 1);
    const radialSpread = (u - 0.5) * R * (0.28 + voice * 0.18);
    const baseR = R * (1.13 - lockBlend * 0.08) + radialSpread * 0.55;
    const lobeAmp = R * (0.14 + voice * 0.12) * (0.55 + u * 0.5);
    const phaseShift = nowSec * 0.42 + u * 0.55;

    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const wave =
        Math.sin(a * 3 + phaseShift) * lobeAmp * 0.72 +
        Math.cos(a * 2 - nowSec * 0.28 + u * 0.8) * lobeAmp * 0.45;
      const rr = baseR + wave;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const isCyan = u < 0.52;
    const al = 0.085 + (1 - Math.abs(u - 0.5) * 1.5) * 0.2 + voice * 0.1;
    ctx.strokeStyle = isCyan
      ? `rgba(56, 189, 248, ${clamp(al, 0.05, 0.48).toFixed(3)})`
      : `rgba(167, 139, 250, ${clamp(al, 0.05, 0.48).toFixed(3)})`;
    ctx.lineWidth = u === 0 || u === outerCount - 1 ? 1.55 : 0.85;
    ctx.stroke();
  }

  const innerCount = 18;
  for (let l = 0; l < innerCount; l++) {
    const u = l / (innerCount - 1);
    const baseR = R * (0.94 + f.beatPulse * 0.03) + (u - 0.5) * R * 0.14;
    const modAmp = R * (0.045 + (1 - consonance) * 0.04) * (0.6 + u * 0.5);

    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const wave =
        Math.sin(a * 3 - nowSec * 0.35 + u * 0.7) * modAmp +
        Math.cos(a * 5 + nowSec * 0.5) * modAmp * 0.25;
      const rr = baseR + wave;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const isGold = u < 0.5;
    const al = 0.13 + (1 - Math.abs(u - 0.5) * 1.4) * 0.24 + f.beatPulse * 0.12;
    ctx.strokeStyle = isGold
      ? `rgba(254, 240, 138, ${clamp(al, 0.06, 0.58).toFixed(3)})`
      : `rgba(251, 146, 60, ${clamp(al * 0.9, 0.06, 0.52).toFixed(3)})`;
    ctx.lineWidth = u === 0 || u === innerCount - 1 ? 1.65 : 0.9;
    ctx.stroke();
  }

  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + nowSec * 0.12 + 0.3;
    const nx = cx + Math.cos(a) * R * 0.99;
    const ny = cy + Math.sin(a) * R * 0.99;
    drawStarFlare(ctx, nx, ny, R * 0.14, '255, 253, 240', '251, 191, 36', 0.65 + lockBlend * 0.3, 0.35);
  }

  ctx.restore();
}

/**
 * Look IV-E: Photonic Reserve Core (faithful to chamber4_e_photonic_core mockup)
 */
function drawPhotonicReserveCore(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const maxR = Math.min(W, H) * 0.365;
  const cap = clamp(f.neuroCap, 0.12, 1);
  const pulse = f.beatPulse;
  const breathScale = 0.96 + f.breathVal * 0.07;

  drawVoidBackdrop(ctx, W, H, `rgba(34, 46, 94, ${(0.14 + cap * 0.1).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const shells = [
    { frac: 1.0, threshold: 0.8, fillInner: 'rgba(67, 56, 202, 0.02)', fillEdge: 'rgba(99, 102, 241, 0.25)', rim: 'rgba(129, 140, 248, 0.44)' },
    { frac: 0.78, threshold: 0.6, fillInner: 'rgba(14, 116, 144, 0.04)', fillEdge: 'rgba(56, 189, 248, 0.28)', rim: 'rgba(125, 211, 252, 0.58)' },
    { frac: 0.58, threshold: 0.4, fillInner: 'rgba(20, 184, 166, 0.06)', fillEdge: 'rgba(94, 234, 212, 0.36)', rim: 'rgba(165, 243, 252, 0.82)' },
    { frac: 0.38, threshold: 0.2, fillInner: 'rgba(251, 191, 36, 0.1)', fillEdge: 'rgba(254, 240, 138, 0.5)', rim: 'rgba(254, 249, 195, 0.94)' },
    { frac: 0.21, threshold: 0.0, fillInner: 'rgba(255, 251, 235, 0.24)', fillEdge: 'rgba(254, 243, 199, 0.68)', rim: 'rgba(255, 255, 255, 0.98)' }
  ];

  for (let i = 0; i < shells.length; i++) {
    const sh = shells[i];
    const charge = clamp((cap - sh.threshold * 0.65) / 0.45, 0.22, 1);
    const r = maxR * sh.frac * breathScale * (1 + (i >= 3 ? pulse * 0.04 : pulse * 0.015));

    const grad = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    grad.addColorStop(0, sh.fillInner);
    grad.addColorStop(0.84, sh.fillEdge);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.45 + charge * 0.55;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = sh.rim;
    ctx.lineWidth = i >= 3 ? 2.8 + pulse * 1.4 : 1.55;
    ctx.stroke();

    if (i >= 2) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = sh.fillEdge;
      ctx.lineWidth = i === 3 ? 10 : 7;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  const tickR = maxR * 0.62 * breathScale;
  for (let t = 0; t < 48; t++) {
    const a = (t / 48) * Math.PI * 2;
    const isCardinal = t % 12 === 0;
    const isMedium = t % 6 === 0;
    const len = isCardinal ? 14 : isMedium ? 8 : 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (tickR - len * 0.4), cy + Math.sin(a) * (tickR - len * 0.4));
    ctx.lineTo(cx + Math.cos(a) * (tickR + len * 0.6), cy + Math.sin(a) * (tickR + len * 0.6));
    ctx.strokeStyle = isCardinal ? 'rgba(224, 242, 254, 0.65)' : 'rgba(125, 211, 252, 0.28)';
    ctx.lineWidth = isCardinal ? 1.2 : 0.7;
    ctx.stroke();
  }

  for (let s = 0; s < 26; s++) {
    const seed = s * 1.713;
    const life = (nowSec * (0.22 + (s % 4) * 0.06) + seed) % 1;
    const sx = cx + Math.sin(seed * 7.3) * maxR * 0.36 + Math.sin(nowSec * 1.3 + seed) * 6;
    const sy = cy + maxR * 0.12 - life * maxR * 1.05;
    const al = Math.sin(life * Math.PI) * (0.45 + cap * 0.45);
    const sz = 1.2 + (1 - life) * 2.2;

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, sy + 6 + (1 - life) * 6);
    ctx.strokeStyle = `rgba(254, 243, 199, ${(al * 0.58).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, sz, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 251, 235, ${al.toFixed(3)})`;
    ctx.fill();
  }

  ctx.restore();
}

export function renderChamber4Mind(
  ctx: CanvasRenderingContext2D,
  look: AlienLookIndex,
  frame: AlienRenderFrame
) {
  switch (look) {
    case 0:
      drawInteroceptiveSphere(ctx, frame);
      break;
    case 1:
      drawJustIntonationHarp(ctx, frame);
      break;
    case 2:
      drawTimeHorizonAperture(ctx, frame);
      break;
    case 3:
      drawVoiceInterferometer(ctx, frame);
      break;
    case 4:
      drawPhotonicReserveCore(ctx, frame);
      break;
  }
}
