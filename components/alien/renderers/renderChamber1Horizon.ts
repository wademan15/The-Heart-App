/**
 * Chamber I: The Horizon Harp — Goal: Train Coherence
 * Photorealistic 60 fps implementations faithful to mockups I-A through I-E:
 *   0 (I-A): Phase-Lock Ribbon Surfer (16-layer translucent sapphire silk veil + Catmull-Rom cyan-gold HR plasma + starburst at NOW meridian)
 *   1 (I-B): Orbital Phase-Sync Astrolabe (whisper-gold halo rings + sapphire/cyan orbits + golden lock beam)
 *   2 (I-C): Resonant Spectral Harp (12 glowing cyan vertical strings + braided golden/cyan double-lobe standing waves + concentric ripples)
 *   3 (I-D): Tidal Wave-Canyon (3D perspective glowing topographic contour walls + meandering liquid-gold/cyan light river)
 *   4 (I-E): Harmonic Lissajous Knot (delicate crosshair + luminous golden-cyan figure-8 ribbon + violet trails + comet head)
 */

import {
  computeHorizonChaseLagX,
  STAR_LOCK_OFF,
  STAR_LOCK_ON,
  starLockReach,
  createTravel,
  softNormalizeHrOffset,
  type AlienLookIndex,
  type AlienRenderFrame
} from '../alienTypes';
import { drawStarFlare, traceSmoothSpline, type Pt2 } from './alienBloom';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// How far the dashed line ahead of NOW has moved; its speed follows the breath
const dashTravel = createTravel();

// Reusable zero-GC scratch smoothing buffers for Chamber I-A
let wfScratchA: Float64Array | null = null;
let wfScratchB: Float64Array | null = null;

function drawVoidBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, accentRgba: string) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, w, h);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.46, 12, w * 0.5, h * 0.46, Math.max(w, h) * 0.62);
  bg.addColorStop(0, accentRgba);
  bg.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Look I-A: Phase-Lock Ribbon Surfer (faithful to chamber1_a_ribbon_surfer mockup)
 * - Calm ~1.75 oceanic waves across viewport
 * - 16-layer translucent twisted sapphire silk veil extending smoothly past the vertical NOW meridian
 *   with a glowing electric-cyan dotted/dashed future +1.5s spine
 * - Superfluid Catmull-Rom Bezier cyan->liquid-gold HR plasma ribbon terminating RIGHT AT the NOW meridian
 * - Blazing white-gold starburst lens flare + 6 razor-crisp hairline resonance rings + golden stardust halo
 */
function drawRibbonSurfer(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cy = H * 0.47;
  const ampY = Math.min(H * 0.14, 115) * (0.8 + 0.25 * clamp(f.rmssd / 70, 0.25, 1.15));
  const nowX = W * 0.675;
  const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
  const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 12.0);
  const periodSec = 60 / rateBpm;
  // Calm oceanic ~1.85 cycles across the full width (matches mockup's serene wide wave!)
  const windowSec = periodSec * 1.82;

  drawVoidBackdrop(ctx, W, H, `rgba(14, 34, 72, ${(0.14 + lock * 0.08).toFixed(3)})`);

  // Helper: smooth oceanic breath wave height at any x position across screen
  const breathYAt = (x: number, phaseOffset = 0) => {
    const dtFromNow = ((x - nowX) / W) * windowSec;
    const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2 + phaseOffset;
    return cy + Math.cos(ph) * ampY;
  };

  // 1. Crisp vertical tapered hairline "NOW" meridian (fades softly toward top & bottom edges)
  ctx.save();
  const merGrad = ctx.createLinearGradient(nowX, H * 0.06, nowX, H * 0.84);
  merGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  merGrad.addColorStop(0.22, 'rgba(224, 242, 254, 0.22)');
  merGrad.addColorStop(0.48, 'rgba(254, 243, 199, 0.68)');
  merGrad.addColorStop(0.76, 'rgba(224, 242, 254, 0.18)');
  merGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.strokeStyle = merGrad;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(nowX, H * 0.06);
  ctx.lineTo(nowX, H * 0.84);
  ctx.stroke();

  ctx.globalCompositeOperation = 'lighter';

  // 2. Translucent 3D twisted sapphire silk veil (16 gossamer additive strands — NO hard flat outlines!)
  const silkStrands = 16;
  const xSamples = 140;
  for (let s = 0; s < silkStrands; s++) {
    const frac = s / (silkStrands - 1); // 0..1
    const centered = frac - 0.5; // -0.5..+0.5
    const isEdge = frac < 0.12 || frac > 0.88;
    const pts: Pt2[] = [];

    for (let i = 0; i <= xSamples; i++) {
      const u = i / xSamples;
      const x = u * W;
      const dtFromNow = ((x - nowX) / W) * windowSec;
      const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2;
      // 3D ribbon twist: thickness pinches organically where the ribbon turns in perspective!
      const twistEnvelope = 0.28 + 0.72 * Math.abs(Math.cos(ph * 0.68 + 0.5));
      const ribbonHalfH = (26 + lock * 14) * twistEnvelope;
      const yBase = cy + Math.cos(ph) * ampY;
      const yOffset = centered * ribbonHalfH * 2 + Math.sin(ph + frac * 1.1) * 5;
      pts.push({ x, y: yBase + yOffset });
    }

    // Velvety filled veil pass on middle strand
    if (s === Math.floor(silkStrands / 2)) {
      const topPts: Pt2[] = [];
      const botPts: Pt2[] = [];
      for (let i = 0; i <= xSamples; i++) {
        const u = i / xSamples;
        const x = u * W;
        const dtFromNow = ((x - nowX) / W) * windowSec;
        const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2;
        const twistEnv = 0.28 + 0.72 * Math.abs(Math.cos(ph * 0.68 + 0.5));
        const halfH = (26 + lock * 14) * twistEnv;
        const yB = cy + Math.cos(ph) * ampY;
        topPts.push({ x, y: yB - halfH });
        botPts.push({ x, y: yB + halfH });
      }
      ctx.beginPath();
      traceSmoothSpline(ctx, topPts);
      for (let i = botPts.length - 1; i >= 0; i--) ctx.lineTo(botPts[i].x, botPts[i].y);
      ctx.closePath();
      const veilGrad = ctx.createLinearGradient(0, cy - ampY - 40, 0, cy + ampY + 40);
      veilGrad.addColorStop(0, 'rgba(59, 130, 246, 0.24)');
      veilGrad.addColorStop(0.5, 'rgba(29, 78, 216, 0.14)');
      veilGrad.addColorStop(1, 'rgba(56, 189, 248, 0.22)');
      ctx.fillStyle = veilGrad;
      ctx.fill();
    }

    ctx.beginPath();
    traceSmoothSpline(ctx, pts);
    const al = isEdge ? 0.34 : 0.075;
    ctx.strokeStyle = isEdge
      ? `rgba(125, 190, 255, ${al.toFixed(3)})`
      : `rgba(76, 140, 245, ${al.toFixed(3)})`;
    ctx.lineWidth = isEdge ? 1.8 : 1.0;
    ctx.stroke();
  }

  // 3. Luminous dotted/dashed future "+1.5s" electric-cyan spine right of the NOW meridian
  const futurePts: Pt2[] = [];
  for (let i = 0; i <= 56; i++) {
    const x = nowX + (i / 56) * (W - nowX);
    futurePts.push({ x, y: breathYAt(x) });
  }
  ctx.save();
  ctx.setLineDash([12, 7, 3, 7]);
  ctx.lineDashOffset = dashTravel(nowSec, W / Math.max(4, windowSec));
  ctx.beginPath();
  traceSmoothSpline(ctx, futurePts);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  traceSmoothSpline(ctx, futurePts);
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.92)';
  ctx.lineWidth = 2.0;
  ctx.stroke();
  ctx.restore();

  // 4. Live Heart-Rate Plasma Silk Ribbon (left edge -> terminating RIGHT AT nowX!)
  // Uses pre-allocated scratch buffers (zero GC!) + Gaussian smoothing over the continuous 60 fps river
  const wf = f.waveformSmooth;
  const wfLen = wf.length;
  if (!wfScratchA || wfScratchA.length !== wfLen) {
    wfScratchA = new Float64Array(wfLen);
    wfScratchB = new Float64Array(wfLen);
  }
  const smoothBuf = wfScratchA;
  const tmpBuf = wfScratchB!;
  for (let i = 0; i < wfLen; i++) smoothBuf[i] = wf[i];
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < wfLen; i++) {
      const maxR = Math.min(3, i, wfLen - 1 - i);
      if (maxR <= 0) {
        tmpBuf[i] = smoothBuf[i];
        continue;
      }
      let sum = 0;
      let wSum = 0;
      for (let d = -maxR; d <= maxR; d++) {
        const w = maxR + 1 - Math.abs(d);
        sum += smoothBuf[i + d] * w;
        wSum += w;
      }
      tmpBuf[i] = sum / wSum;
    }
    smoothBuf.set(tmpBuf);
  }

  let wfMean = 65;
  let wfRange = 5.5;
  if (wfLen > 0) {
    const recentStart = Math.max(0, wfLen - Math.max(16, Math.round(wfLen * 0.42)));
    let minV = smoothBuf[recentStart];
    let maxV = smoothBuf[recentStart];
    for (let i = recentStart + 1; i < wfLen; i++) {
      const v = smoothBuf[i];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    wfMean = 0.5 * (minV + maxV);
    wfRange = clamp(0.5 * (maxV - minV), 4.5, 22);
  }

  const hrPts: Pt2[] = [];
  const hrControlCount = 42;
  const subFrac = clamp(f.hrScrollFrac ?? 0, 0, 0.999);
  const lagX = computeHorizonChaseLagX(lock, nowX, 0.26);
  const hrHeadX = nowX - lagX;
  const wfSpanSec = Math.max(4, f.waveformSpanSec || periodSec * 2.6);
  const wfHistorySec = wfLen > 2 ? wfSpanSec * ((wfLen - 2) / wfLen) : wfSpanSec;
  const trailTimeSec = (nowX / W) * windowSec;
  for (let i = 0; i <= hrControlCount; i++) {
    const u = i / hrControlCount; // 0 (left) -> 1 (heartbeat tip chasing NOW Star)
    const x = hrHeadX - (1 - u) * nowX;
    const backSec = (1 - u) * trailTimeSec;
    const uWf = clamp(1 - backSec / Math.max(1, wfHistorySec), 0, 1);
    let val = wfMean;
    if (wfLen === 1) {
      val = smoothBuf[0];
    } else if (wfLen === 2) {
      val = smoothBuf[0] * (1 - uWf) + smoothBuf[1] * uWf;
    } else if (wfLen > 2) {
      const ageSteps = (1 - uWf) * (wfLen - 2);
      if (ageSteps <= subFrac && subFrac > 1e-5) {
        const t = ageSteps / subFrac;
        val = smoothBuf[wfLen - 1] * (1 - t) + smoothBuf[wfLen - 2] * t;
      } else {
        const fIdx = clamp((wfLen - 2) - (ageSteps - subFrac), 0, wfLen - 2);
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(wfLen - 1, i0 + 1);
        const frac = fIdx - i0;
        val = smoothBuf[i0] * (1 - frac) + smoothBuf[i1] * frac;
      }
    }

    const normHr = softNormalizeHrOffset(val, wfMean, wfRange);
    // Pure unwarped live heart-rate ribbon (never synthetic waves)
    const y = cy - normHr * ampY;
    hrPts.push({ x, y });
  }

  const tip = hrPts[hrPts.length - 1];
  const sparkY = breathYAt(nowX);
  // Goal reached: the tip closes onto the Star, as in the 3D scene
  const near = clamp((lock - STAR_LOCK_OFF) / (STAR_LOCK_ON - STAR_LOCK_OFF), 0, 1);
  const grip = near * near * (3 - 2 * near);
  const gapX = (nowX - tip.x) * grip;
  const gapY = (sparkY - tip.y) * grip;
  hrPts.forEach((p, i) => {
    const reach = starLockReach(i / hrControlCount);
    p.x += gapX * reach;
    p.y += gapY * reach;
  });

  // Cyan -> Liquid Gold plasma gradient along the HR ribbon
  const hrGrad = ctx.createLinearGradient(0, cy, hrHeadX, cy);
  hrGrad.addColorStop(0.0, 'rgba(34, 211, 238, 0.92)');
  hrGrad.addColorStop(0.28, 'rgba(45, 212, 191, 0.95)');
  hrGrad.addColorStop(0.54, 'rgba(253, 224, 71, 0.96)');
  hrGrad.addColorStop(0.76, 'rgba(56, 189, 248, 0.95)');
  hrGrad.addColorStop(1.0, 'rgba(255, 250, 220, 1.0)');

  // Multi-pass volumetric plasma tube (outer glow -> mid halo -> saturated core -> incandescent filament)
  for (const [lw, al] of [
    [22, 0.16],
    [11, 0.34],
    [4.6, 0.88]
  ] as const) {
    ctx.beginPath();
    traceSmoothSpline(ctx, hrPts, 0.55);
    ctx.strokeStyle = hrGrad;
    ctx.globalAlpha = al;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  traceSmoothSpline(ctx, hrPts, 0.55);
  ctx.strokeStyle = 'rgba(255, 253, 240, 0.92)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (tip) {
    drawStarFlare(
      ctx,
      tip.x,
      tip.y,
      11 + f.beatPulse * 4 + lock * 3,
      '224, 247, 255',
      lock > 0.65 ? '251, 191, 36' : '34, 211, 238',
      0.72 + f.beatPulse * 0.22,
      0.9
    );
  }

  // 5. Concentric razor-crisp hairline resonance rings + golden stardust centered RIGHT on the convergence spark!
  const ringCount = 6;
  for (let r = 0; r < ringCount; r++) {
    const phase = (r / ringCount + nowSec * 0.16) % 1;
    const rad = 22 + phase * (135 + lock * 40);
    const al = Math.sin(phase * Math.PI) * (0.28 + lock * 0.32);
    ctx.beginPath();
    ctx.arc(nowX, sparkY, rad, 0, Math.PI * 2);
    ctx.strokeStyle =
      r % 2 === 0
        ? `rgba(254, 243, 199, ${al.toFixed(3)})`
        : `rgba(186, 230, 253, ${(al * 0.72).toFixed(3)})`;
    ctx.lineWidth = r < 2 ? 1.15 : 0.75;
    ctx.stroke();
  }

  // Sparkling golden stardust mist drifting organically around the NOW convergence spark
  const dustCount = 56;
  for (let d = 0; d < dustCount; d++) {
    const seed = d * 2.39996;
    const life = (nowSec * (0.14 + (d % 5) * 0.03) + seed) % 1;
    const dist = 16 + Math.pow(life, 0.75) * (125 + lock * 45);
    const ang = seed + nowSec * 0.18 * (d % 2 === 0 ? 1 : -1);
    const sx = nowX + Math.cos(ang) * dist;
    const sy = sparkY + Math.sin(ang) * dist;
    const al = Math.sin(life * Math.PI) * (0.45 + lock * 0.45);
    const sz = 0.7 + (1 - life) * 1.6;
    ctx.fillStyle =
      d % 3 === 0
        ? `rgba(255, 251, 235, ${al.toFixed(3)})`
        : `rgba(251, 191, 36, ${(al * 0.85).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sz, 0, Math.PI * 2);
    ctx.fill();
  }

  // Blazing white-gold starburst lens flare RIGHT at the convergence tip!
  drawStarFlare(
    ctx,
    nowX,
    sparkY,
    24 + f.beatPulse * 10 + lock * 8,
    '255, 253, 240',
    '251, 191, 36',
    0.88 + f.beatPulse * 0.12,
    1.15
  );

  ctx.restore();
}

/**
 * Look I-B: Orbital Phase-Sync Astrolabe (faithful to chamber1_b_orbital_sync mockup)
 */
function drawOrbitalAstrolabe(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.47;
  const ROut = Math.min(W, H) * 0.275;
  const RIn = ROut * 0.51;
  const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(18, 36, 78, ${(0.14 + lock * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 14 subtle whisper-gold outer concentric resonance halo rings (exact mockup touch!)
  for (let i = 1; i <= 14; i++) {
    const rr = ROut * (1.07 + i * 0.075);
    const al = Math.max(0.02, (0.16 - i * 0.01) * (0.65 + lock * 0.5));
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 191, 36, ${al.toFixed(3)})`;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  // Outer glowing sapphire breath orbit ring (multi-pass neon glass glow)
  for (const [lw, al] of [
    [14, 0.16],
    [6, 0.38],
    [2.1, 0.94]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, ROut, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(59, 130, 246, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // Inner glowing electric-cyan heart orbit ring
  for (const [lw, al] of [
    [12, 0.16],
    [5, 0.42],
    [2.0, 0.96]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, RIn, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(34, 211, 238, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // Orbiting breath & heart phase beads (radial phase angle = breathPhaseRad vs lagged HR phase)
  const breathAng = -Math.PI * 0.5 + f.breathPhaseRad;
  const lagRad = (1 - lock) * 0.95 * Math.sin(nowSec * 0.7);
  const hrAng = breathAng - lagRad;

  const bx = cx + Math.cos(breathAng) * ROut;
  const by = cy + Math.sin(breathAng) * ROut;
  const hx = cx + Math.cos(hrAng) * RIn;
  const hy = cy + Math.sin(hrAng) * RIn;

  // Faint golden spoke from center to heart bead
  const spokeGrad = ctx.createLinearGradient(cx, cy, hx, hy);
  spokeGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
  spokeGrad.addColorStop(1, 'rgba(253, 224, 71, 0.58)');
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(hx, hy);
  ctx.strokeStyle = spokeGrad;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Blazing golden lock bridge connecting heart bead -> breath bead
  for (const [lw, al] of [
    [11, 0.22 + lock * 0.22],
    [4.2, 0.65 + lock * 0.3],
    [1.6, 0.98]
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(bx, by);
    ctx.strokeStyle = `rgba(254, 240, 138, ${al.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Luminous sapphire breath bead & molten gold heart bead
  drawStarFlare(ctx, bx, by, 14 + f.breathVal * 4, '224, 242, 254', '59, 130, 246', 0.98, 0.35);
  drawStarFlare(ctx, hx, hy, 12 + f.beatPulse * 5, '255, 251, 235', '251, 191, 36', 0.98, 0.45);

  ctx.restore();
}

/**
 * Look I-C: Resonant Spectral Harp Strings (faithful to chamber1_c_spectral_harp mockup)
 * - 12 taut glowing vertical electric-cyan harp strings with top & bottom pearl anchor pins + top dotted rail
 * - Dominant 0.10 Hz golden multi-strand standing-wave string paired with adjacent electric-cyan harmonic string
 * - Incandescent white-gold kiss flare where their bellies touch + 12 wide concentric glowing cyan ripples
 */
function drawSpectralHarp(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const topY = H * 0.065;
  const botY = H * 0.85;
  const midY = (topY + botY) * 0.5;
  const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(12, 42, 62, ${(0.12 + lock * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const nStrings = 12;
  const padX = W * 0.085;
  const spanX = W - padX * 2;
  const stringX = (idx: number) => padX + (idx / (nStrings - 1)) * spanX;

  // Subtle top dotted calibration rail between strings
  for (let i = 0; i < 64; i++) {
    const rx = padX + (i / 63) * spanX;
    ctx.fillStyle = 'rgba(125, 211, 252, 0.24)';
    ctx.beginPath();
    ctx.arc(rx, topY, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dominant golden string (index 4) & harmonic cyan partner string (index 5)
  const goldIdx = 4;
  const cyanIdx = 5;
  const touchX = (stringX(goldIdx) + stringX(cyanIdx)) * 0.5;

  // 1. 12 Wide glowing concentric cyan elliptical acoustic ripples radiating from center
  for (let r = 1; r <= 12; r++) {
    const ph = ((r / 12) + nowSec * 0.06) % 1;
    const rx = 28 + ph * spanX * 0.34;
    const ry = rx * 0.62;
    const al = Math.sin(ph * Math.PI) * (0.28 + lock * 0.22);
    ctx.beginPath();
    ctx.ellipse(touchX, midY + 12, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${al.toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // 2. Draw all 12 vertical harp strings
  for (let i = 0; i < nStrings; i++) {
    const x = stringX(i);
    // Subtle curved bottom rail arch matching the mockup
    const archLift = Math.sin((i / (nStrings - 1)) * Math.PI) * 28;
    const yEnd = botY - archLift;

    const isGold = i === goldIdx;
    const isCyan = i === cyanIdx;

    if (!isGold && !isCyan) {
      // Crisp glowing electric-cyan vertical filament string
      const distFromCenter = Math.abs(i - 4.5);
      const baseAl = clamp(0.68 - distFromCenter * 0.075, 0.24, 0.72);
      const sGrad = ctx.createLinearGradient(x, topY, x, yEnd);
      sGrad.addColorStop(0, `rgba(103, 232, 249, ${(baseAl * 0.5).toFixed(3)})`);
      sGrad.addColorStop(0.5, `rgba(125, 211, 252, ${baseAl.toFixed(3)})`);
      sGrad.addColorStop(1, `rgba(103, 232, 249, ${(baseAl * 0.5).toFixed(3)})`);

      ctx.strokeStyle = `rgba(34, 211, 238, ${(baseAl * 0.22).toFixed(3)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.lineTo(x, yEnd);
      ctx.stroke();

      ctx.strokeStyle = sGrad;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.lineTo(x, yEnd);
      ctx.stroke();
    } else {
      // Blazing braided multi-lobe standing-wave harmonic ribbon (12 silk strands per string!)
      const maxWidth = spanX / (nStrings - 1) * (0.46 + lock * 0.12 + f.beatPulse * 0.06);
      const strands = 12;
      for (let s = 0; s < strands; s++) {
        const uS = (s / (strands - 1)) * 2 - 1; // -1..+1
        const pts: Pt2[] = [];
        const segs = 64;
        for (let k = 0; k <= segs; k++) {
          const v = k / segs; // 0..1 top to bottom
          const y = topY + v * (yEnd - topY);
          // 3-lobe standing-wave harmonic envelope (thickest central belly + graceful upper/lower nodes!)
          const envMain = Math.pow(Math.sin(v * Math.PI), 1.35);
          const lobes = 0.48 + 0.52 * Math.abs(Math.sin(v * Math.PI * 3));
          const vib = Math.sin(nowSec * (isGold ? 5.2 : 6.1) + s * 0.9 + v * Math.PI * 4) * 3.5;
          const dx = uS * maxWidth * envMain * lobes + vib * envMain;
          pts.push({ x: x + dx, y });
        }
        ctx.beginPath();
        traceSmoothSpline(ctx, pts);
        const edgeBoost = Math.abs(uS) > 0.78 ? 1.45 : 0.75;
        const al = clamp((0.22 + lock * 0.28) * edgeBoost, 0.14, 0.85);
        ctx.strokeStyle = isGold
          ? `rgba(254, 240, 138, ${al.toFixed(3)})`
          : `rgba(103, 232, 249, ${al.toFixed(3)})`;
        ctx.lineWidth = Math.abs(uS) > 0.85 ? 2.0 : 1.05;
        ctx.stroke();
      }

      // Incandescent central vertical core spine inside each vibrating string
      const coreG = ctx.createLinearGradient(x, topY, x, yEnd);
      coreG.addColorStop(0, 'rgba(255, 255, 255, 0.15)');
      coreG.addColorStop(0.5, isGold ? 'rgba(255, 251, 235, 0.96)' : 'rgba(224, 252, 255, 0.95)');
      coreG.addColorStop(1, 'rgba(255, 255, 255, 0.15)');
      ctx.strokeStyle = coreG;
      ctx.lineWidth = 4.5 + f.beatPulse * 2.5;
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.lineTo(x, yEnd);
      ctx.stroke();
    }

    // Crisp pearl anchor nodes at top & bottom of every harp string
    for (const ny of [topY, yEnd]) {
      ctx.beginPath();
      ctx.arc(x, ny, isGold || isCyan ? 2.6 : 1.8, 0, Math.PI * 2);
      ctx.strokeStyle = isGold ? 'rgba(254, 240, 138, 0.9)' : 'rgba(186, 230, 253, 0.78)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  // Incandescent harmonic kiss flare where the golden & cyan envelopes touch!
  drawStarFlare(
    ctx,
    touchX,
    midY + 8,
    22 + f.beatPulse * 8,
    '255, 254, 245',
    '253, 224, 71',
    0.78 + lock * 0.2,
    0.55
  );

  ctx.restore();
}

/**
 * Look I-D: Tidal Wave-Canyon (faithful to chamber1_d_wave_canyon mockup)
 * - First-person parasympathetic optic-flow glide through luminous sapphire-teal contour walls
 * - Blazing meandering liquid-gold & cyan light river winding into a warm golden horizon sunrise
 */
function drawTidalWaveCanyon(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const horizonY = H * 0.52;
  const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);

  drawVoidBackdrop(ctx, W, H, 'rgba(8, 22, 48, 0.18)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Warm golden vanishing-point horizon glow
  const sun = ctx.createRadialGradient(cx, horizonY, 4, cx, horizonY, Math.min(W, H) * 0.34);
  sun.addColorStop(0, `rgba(255, 248, 220, ${(0.72 + lock * 0.25).toFixed(3)})`);
  sun.addColorStop(0.28, `rgba(251, 191, 36, ${(0.34 + lock * 0.2).toFixed(3)})`);
  sun.addColorStop(0.65, 'rgba(217, 119, 6, 0.08)');
  sun.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(cx, horizonY, Math.min(W, H) * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // 1. 26 Layered translucent sapphire & aquamarine canyon contour ridges flowing smoothly forward
  const layers = 26;
  const flowSpeed = 0.24;
  for (let l = 0; l < layers; l++) {
    // Exponential depth distribution for realistic 3D perspective glide
    const rawT = ((l / layers) + (nowSec * flowSpeed)) % 1;
    const depth = Math.pow(rawT, 2.2); // 0 = far horizon, 1 = close foreground
    const yBase = horizonY + depth * (H * 0.52);
    const canyonGap = W * (0.045 + depth * 0.28) * (0.88 + f.breathVal * 0.22);
    const wallHeight = H * (0.04 + depth * 0.42);
    const al = Math.sin(rawT * Math.PI) * (0.14 + depth * 0.36);

    const drawWall = (side: -1 | 1) => {
      const pts: Pt2[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps; // 0 = inner valley floor, 1 = outer screen edge
        const x = cx + side * (canyonGap * 0.45 + u * (W * 0.54));
        const ridge =
          Math.pow(u, 1.35) * wallHeight +
          Math.sin(u * 8.5 + l * 0.7 + nowSec * 0.6) * (8 + depth * 22) * u;
        pts.push({ x, y: yBase - ridge });
      }
      ctx.beginPath();
      traceSmoothSpline(ctx, pts);
      const isTeal = depth > 0.48;
      ctx.strokeStyle = isTeal
        ? `rgba(45, 212, 191, ${(al * 0.92).toFixed(3)})`
        : `rgba(96, 165, 250, ${(al * 0.95).toFixed(3)})`;
      ctx.lineWidth = 0.85 + depth * 1.4;
      ctx.stroke();
    };

    drawWall(-1);
    drawWall(1);
  }

  // 2. Blazing meandering liquid-gold & cyan light river winding from horizon down to foreground
  const riverPtsGold: Pt2[] = [];
  const riverPtsCyan: Pt2[] = [];
  const rSteps = 44;
  for (let i = 0; i <= rSteps; i++) {
    const u = i / rSteps; // 0 = horizon, 1 = bottom foreground
    const z = Math.pow(u, 1.85);
    const y = horizonY + z * (H * 0.48);
    const meander = Math.sin(u * 9.5 - nowSec * 1.25) * W * (0.01 + z * 0.12);
    const drift = -z * W * 0.14;
    riverPtsGold.push({ x: cx + meander + drift - z * 14, y });
    riverPtsCyan.push({ x: cx + meander + drift + z * 24, y });
  }

  for (const [lw, al] of [
    [28, 0.14],
    [12, 0.36],
    [4.2, 0.88]
  ] as const) {
    ctx.beginPath();
    traceSmoothSpline(ctx, riverPtsGold);
    ctx.strokeStyle = `rgba(253, 224, 71, ${al})`;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    traceSmoothSpline(ctx, riverPtsCyan);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(al * 0.88).toFixed(3)})`;
    ctx.lineWidth = lw * 0.82;
    ctx.stroke();
  }

  // Incandescent white-gold center highlight along river
  ctx.beginPath();
  traceSmoothSpline(ctx, riverPtsGold);
  ctx.strokeStyle = 'rgba(255, 252, 235, 0.92)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();
}

/**
 * Look I-E: Harmonic Lissajous Knot (faithful to chamber1_e_lissajous_knot mockup)
 * - Whisper-thin fading X/Y coordinate crosshair
 * - Sculptural luminous golden-cyan figure-8 / phase-portrait ribbon + wispy violet outer trails
 * - Blazing white-cyan comet tracer gliding smoothly around the harmonic knot
 */
function drawLissajousKnot(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.47;
  const rx = Math.min(W * 0.29, 320);
  const ry = Math.min(H * 0.21, 165);
  const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(28, 22, 58, ${(0.12 + lock * 0.06).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Delicate tapered X/Y hairline axes
  const axGradH = ctx.createLinearGradient(cx - rx * 1.35, cy, cx + rx * 1.35, cy);
  axGradH.addColorStop(0, 'rgba(186, 230, 253, 0)');
  axGradH.addColorStop(0.5, 'rgba(186, 230, 253, 0.28)');
  axGradH.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.strokeStyle = axGradH;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(cx - rx * 1.35, cy);
  ctx.lineTo(cx + rx * 1.35, cy);
  ctx.stroke();

  const axGradV = ctx.createLinearGradient(cx, cy - ry * 1.7, cx, cy + ry * 1.7);
  axGradV.addColorStop(0, 'rgba(186, 230, 253, 0)');
  axGradV.addColorStop(0.5, 'rgba(186, 230, 253, 0.28)');
  axGradV.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.strokeStyle = axGradV;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry * 1.7);
  ctx.lineTo(cx, cy + ry * 1.7);
  ctx.stroke();

  // Wispy translucent outer violet harmonic haze trails
  const phaseDrift = (1 - lock) * 0.28;
  for (let tIdx = 0; tIdx < 5; tIdx++) {
    const scale = 1.03 + tIdx * 0.032;
    const pOff = (tIdx - 2) * (0.045 + phaseDrift * 0.35);
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const a = (i / 160) * Math.PI * 2;
      const x = cx + Math.sin(a) * rx * scale;
      const y = cy + Math.sin(a * 2 + pOff) * ry * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle =
      tIdx % 2 === 0
        ? `rgba(167, 139, 250, ${(0.08 + (1 - lock) * 0.06).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.1 + lock * 0.08).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Primary luminous golden-cyan sculptural infinity Lissajous loop
  const loopGrad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  loopGrad.addColorStop(0, 'rgba(253, 224, 71, 0.96)');
  loopGrad.addColorStop(0.45, 'rgba(125, 211, 252, 0.96)');
  loopGrad.addColorStop(0.65, 'rgba(254, 240, 138, 0.98)');
  loopGrad.addColorStop(1, 'rgba(56, 189, 248, 0.94)');

  for (const [lw, al] of [
    [16, 0.16],
    [6.5, 0.42],
    [2.6, 0.95]
  ] as const) {
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      const x = cx + Math.sin(a) * rx;
      const y = cy + Math.sin(a * 2 + phaseDrift * Math.sin(nowSec * 0.4)) * ry;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = loopGrad;
    ctx.globalAlpha = al;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Blazing white-cyan comet head + glowing plasma wake racing along the knot!
  const cometA = (f.breathPhaseRad + nowSec * 0.55) % (Math.PI * 2);
  const trailPts: Pt2[] = [];
  for (let k = 0; k <= 26; k++) {
    const a = cometA - (k / 26) * 0.95;
    trailPts.push({
      x: cx + Math.sin(a) * rx,
      y: cy + Math.sin(a * 2) * ry
    });
  }
  const head = trailPts[0];
  const tail = trailPts[trailPts.length - 1];
  const wakeGrad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
  wakeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  wakeGrad.addColorStop(0.4, 'rgba(103, 232, 249, 0.72)');
  wakeGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.beginPath();
  traceSmoothSpline(ctx, trailPts);
  ctx.strokeStyle = wakeGrad;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  drawStarFlare(ctx, head.x, head.y, 16 + f.beatPulse * 6, '255, 255, 255', '103, 232, 249', 0.98, 0.75);

  ctx.restore();
}

export function renderChamber1Horizon(
  ctx: CanvasRenderingContext2D,
  look: AlienLookIndex,
  frame: AlienRenderFrame
) {
  switch (look) {
    case 0:
      drawRibbonSurfer(ctx, frame);
      break;
    case 1:
      drawOrbitalAstrolabe(ctx, frame);
      break;
    case 2:
      drawSpectralHarp(ctx, frame);
      break;
    case 3:
      drawTidalWaveCanyon(ctx, frame);
      break;
    case 4:
      drawLissajousKnot(ctx, frame);
      break;
  }
}
