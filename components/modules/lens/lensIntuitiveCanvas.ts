/**
 * Pure canvas & coaching helpers for FragmentationLensModule (Rhythm Smoothness).
 * Zero React/DOM imports so unit tests run directly under Node.
 */

export interface LensCoachInput {
  hasSignal: boolean;
  isStale: boolean;
  isFlatline: boolean;
  calibrated: boolean;
  beatsRemaining: number;
  sqiGated: boolean;
  paradoxFlag: boolean;
  smoothnessPct: number | null;
  deltaSmoothPct: number | null;
  hasSessionBaseline: boolean;
}

export interface LensGenuineCalmResult {
  label: string;
  detail: string;
  tone: 'teal' | 'amber' | 'slate';
}

export interface LensHaloCanvasInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  hasSignal: boolean;
  isFlatline: boolean;
  calibrated: boolean;
  warmupPct: number;
  smoothnessPct: number | null;
  ringCount: number;
  ringClasses: Uint8Array;
  ringNormDelta: Float32Array;
  segDecel: number;
  segAccel: number;
  segAlt: number;
  ringTotalSlots: number;
  breathOrbScale: number | null;
  elapsed: number;
}

export interface LensRibbonCanvasInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  ringCount: number;
  ringClasses: Uint8Array;
  ringNormDelta: Float32Array;
  segAlt: number;
  trendSmoothPts: ReadonlyArray<{ t: number; smoothnessPct: number }>;
  baselineSmoothPct: number | null;
}

export function computeWaveSmoothnessPct(
  pipPct: number,
  pasPct: number,
  calibrated: boolean,
  hasSignal: boolean,
  isFlatline = false
): number | null {
  if (!hasSignal || !calibrated || isFlatline) return null;
  if (!Number.isFinite(pipPct) || !Number.isFinite(pasPct)) return null;
  const chopScore = 0.55 * pipPct + 0.45 * pasPct;
  return Math.max(1, Math.min(99, Math.round(100 - chopScore)));
}

export function evaluateGenuineCalmCheck(
  smoothnessPct: number | null,
  rmssdMs: number | undefined,
  paradoxFlag: boolean
): LensGenuineCalmResult {
  if (smoothnessPct == null) {
    return {
      label: 'Settling',
      detail: 'Checking whether your variability comes from calm breath waves or quick beat flips.',
      tone: 'slate'
    };
  }
  if (paradoxFlag || smoothnessPct < 45) {
    return {
      label: 'Jittery Steps · Check Fit',
      detail:
        rmssdMs && rmssdMs > 35
          ? 'High swing size right now comes partly from rapid flip-flops rather than smooth breathing.'
          : 'Rapid step-to-step flips detected. Check strap contact or try slow 6-breaths/min nasal breathing.',
      tone: 'amber'
    };
  }
  if (smoothnessPct >= 70) {
    return {
      label: 'Genuine Calm Waves',
      detail: 'Heart rhythm flows in multi-beat waves matching smooth vagal breathing control.',
      tone: 'teal'
    };
  }
  return {
    label: 'Mixed Breath Flow',
    detail: 'Mostly smooth multi-beat waves with occasional short flip steps.',
    tone: 'teal'
  };
}

export function buildLensIntuitiveCoachingLine(input: LensCoachInput): {
  text: string;
  tone: 'teal' | 'sky' | 'amber' | 'slate' | 'rose';
} {
  if (!input.hasSignal) {
    return {
      text: 'Connect your heart strap or start Demo mode to see whether your heartbeat flows in smooth waves or choppy steps.',
      tone: 'slate'
    };
  }
  if (input.isStale) {
    return {
      text: 'No new heartbeats for several seconds — check your sensor connection.',
      tone: 'amber'
    };
  }
  if (input.isFlatline) {
    return {
      text: 'Beats look frozen at identical spacing — adjust strap contact before checking wave smoothness.',
      tone: 'amber'
    };
  }
  if (input.sqiGated) {
    return {
      text: 'Signal noise detected — adjust your chest strap and stay still while saved marks pause.',
      tone: 'amber'
    };
  }
  if (!input.calibrated) {
    return {
      text: `Collecting steady heartbeats — about ${input.beatsRemaining} more needed before wave smoothness locks in.`,
      tone: 'sky'
    };
  }
  if (input.paradoxFlag) {
    return {
      text: 'Variability looks big right now, mostly from rapid beat flip-flops rather than smooth breath waves. Slow 6/min nasal breathing helps smooth it out.',
      tone: 'amber'
    };
  }
  if (input.deltaSmoothPct !== null) {
    const absDelta = Math.abs(Math.round(input.deltaSmoothPct));
    if (input.deltaSmoothPct >= 4) {
      return {
        text: `Your waves are ${absDelta} pts smoother than your ${input.hasSessionBaseline ? 'session mark' : 'saved calm mark'}.`,
        tone: 'teal'
      };
    }
    if (input.deltaSmoothPct <= -4) {
      return {
        text: `Your rhythm is ${absDelta} pts choppier than your ${input.hasSessionBaseline ? 'session mark' : 'saved calm mark'}. Try slow, unhurried out-breaths.`,
        tone: 'amber'
      };
    }
    return {
      text: `Matching your ${input.hasSessionBaseline ? 'session mark' : 'saved calm mark'} closely.`,
      tone: 'teal'
    };
  }
  if ((input.smoothnessPct ?? 0) >= 70) {
    return {
      text: `Flowing calm breath waves (${input.smoothnessPct}% smooth). Your heart accelerates and slows cleanly across several beats.`,
      tone: 'teal'
    };
  }
  if ((input.smoothnessPct ?? 0) >= 50) {
    return {
      text: `Moderately smooth rhythm (${input.smoothnessPct}%). Guided 6-breaths/min breathing helps link beats into longer calm waves.`,
      tone: 'sky'
    };
  }
  return {
    text: 'Many short flip-flopping steps right now. Check chest-strap moisture/fit first, or try a few slow 6/min breaths.',
    tone: 'amber'
  };
}

export function drawIntuitiveSmoothnessHaloCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  hasSignal,
  isFlatline,
  calibrated,
  warmupPct,
  smoothnessPct,
  ringCount,
  ringClasses,
  ringNormDelta,
  segDecel,
  segAccel,
  segAlt,
  ringTotalSlots,
  breathOrbScale,
  elapsed
}: LensHaloCanvasInput): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.max(46, Math.min(width, height) * 0.36);

  const trackStroke = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';
  const decelCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const accelCol = isDarkMode ? '#38bdf8' : '#0284c7';
  const flipCol = isDarkMode ? '#f472b6' : '#db2777';
  const flatCol = isDarkMode ? 'rgba(148,163,184,0.35)' : 'rgba(100,116,139,0.38)';
  const textStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const textMuted = isDarkMode ? '#94a3b8' : '#475569';

  // Soft breath aura when unified Breath Guide is active
  if (breathOrbScale !== null) {
    const auraR = radius * (0.45 + 0.3 * breathOrbScale);
    const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, auraR);
    aura.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.18)' : 'rgba(13,148,136,0.14)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Track ring
  ctx.strokeStyle = trackStroke;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Warmup outer progress arc when calibrating
  if (hasSignal && !isFlatline && !calibrated) {
    const endA = -Math.PI / 2 + (Math.max(4, Math.min(100, warmupPct)) / 100) * Math.PI * 2;
    ctx.strokeStyle = decelCol;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 9, -Math.PI / 2, endA);
    ctx.stroke();
  }

  // 72-beat smooth arc halo
  if (hasSignal && ringCount > 0) {
    const step = (Math.PI * 2) / Math.max(1, ringTotalSlots);
    const offset = Math.max(0, ringTotalSlots - ringCount);

    // Subtle inner delta ribbon
    if (ringCount >= 4) {
      const innerR = radius * 0.72;
      const amp = radius * 0.12;
      ctx.beginPath();
      for (let i = 0; i < ringCount; i++) {
        const slot = offset + i;
        const midA = -Math.PI / 2 + (slot + 0.5) * step;
        const rad = innerR + (ringNormDelta[i] ?? 0) * amp;
        const px = cx + Math.cos(midA) * rad;
        const py = cy + Math.sin(midA) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    for (let i = 0; i < ringCount; i++) {
      const slot = offset + i;
      const cls = ringClasses[i];
      const isFlip = cls === segAlt;
      const a0 = -Math.PI / 2 + slot * step + step * 0.14;
      const a1 = a0 + step * 0.74;
      const arcR = radius + (isFlip ? 5 : 0);

      ctx.beginPath();
      ctx.arc(cx, cy, arcR, a0, a1);
      ctx.strokeStyle =
        cls === segDecel
          ? decelCol
          : cls === segAccel
            ? accelCol
            : isFlip
              ? flipCol
              : flatCol;
      ctx.lineWidth = isFlip ? 5.5 : 4;
      ctx.lineCap = 'butt';
      ctx.stroke();
    }

    // Subtle breath pulse dot at 12 o'clock
    const dotR = 2.6 + Math.sin(elapsed * 2.5) * 0.5;
    ctx.fillStyle = decelCol;
    ctx.beginPath();
    ctx.arc(cx, cy - radius - 12, dotR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Centered smoothness readout
  ctx.textAlign = 'center';
  if (!hasSignal || isFlatline) {
    ctx.fillStyle = textMuted;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('--', cx, cy + 4);
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(isFlatline ? 'check sensor fit' : 'waiting for beats', cx, cy + 23);
  } else if (!calibrated || smoothnessPct === null) {
    ctx.fillStyle = textStrong;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`${Math.round(warmupPct)}%`, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('warming up waves', cx, cy + 23);
  } else {
    ctx.fillStyle = textStrong;
    ctx.font = '700 32px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`${smoothnessPct}%`, cx, cy + 4);
    ctx.fillStyle = smoothnessPct >= 70 ? decelCol : smoothnessPct >= 50 ? accelCol : flipCol;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(
      smoothnessPct >= 70 ? 'Flowing waves' : smoothnessPct >= 50 ? 'Mixed waves' : 'Choppy steps',
      cx,
      cy + 23
    );
  }
  ctx.textAlign = 'left';
}

export function drawIntuitiveBeatWaveRibbonCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  ringCount,
  ringClasses,
  ringNormDelta,
  segAlt,
  trendSmoothPts,
  baselineSmoothPct
}: LensRibbonCanvasInput): void {
  ctx.clearRect(0, 0, width, height);

  const padL = 10;
  const padR = 10;
  const padT = 18;
  const padB = 10;
  const w = Math.max(24, width - padL - padR);
  const h = Math.max(24, height - padT - padB);

  const muted = isDarkMode ? '#94a3b8' : '#475569';
  const lineCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const fillTop = isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.16)';
  const flipCol = isDarkMode ? '#f472b6' : '#db2777';
  const refCol = isDarkMode ? 'rgba(251,191,36,0.65)' : 'rgba(217,119,6,0.65)';
  const gridCol = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

  // If trend exists (>=2 pts), draw top subtle beat-step ribbon + main smoothness curve
  const midY = padT + h * 0.5;
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, midY);
  ctx.lineTo(padL + w, midY);
  ctx.stroke();

  if (baselineSmoothPct !== null) {
    const refY = padT + h - (Math.max(0, Math.min(100, baselineSmoothPct)) / 100) * h;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = refCol;
    ctx.beginPath();
    ctx.moveTo(padL, refY);
    ctx.lineTo(padL + w, refY);
    ctx.stroke();
    ctx.restore();
  }

  if (trendSmoothPts.length >= 2) {
    const pts = trendSmoothPts.map((pt, i) => ({
      x: padL + (i / Math.max(1, trendSmoothPts.length - 1)) * w,
      y: padT + h - (Math.max(0, Math.min(100, pt.smoothnessPct)) / 100) * h,
      val: pt.smoothnessPct
    }));

    const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    ctx.moveTo(pts[0].x, padT + h);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[pts.length - 1].x, padT + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();

    ctx.fillStyle = lineCol;
    ctx.beginPath();
    ctx.arc(pts[pts.length - 1].x, pts[pts.length - 1].y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = lineCol;
    ctx.fillText(`Wave smoothness · ${Math.round(pts[pts.length - 1].val)}%`, padL, 12);
    return;
  }

  // Fallback before trend accumulates: live beat-step ribbon from ring deltas
  if (ringCount >= 4) {
    const waveY = (norm: number) => midY - Math.max(-1, Math.min(1, norm)) * (h * 0.36);
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < ringCount; i++) {
      const x = padL + (i / Math.max(1, ringCount - 1)) * w;
      const y = waveY(ringNormDelta[i] ?? 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    for (let i = 0; i < ringCount; i++) {
      if (ringClasses[i] === segAlt) {
        const x = padL + (i / Math.max(1, ringCount - 1)) * w;
        const y = waveY(ringNormDelta[i] ?? 0);
        ctx.fillStyle = flipCol;
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = muted;
    ctx.fillText('Live beat-step rhythm (smooth curve builds every 5s)', padL, 12);
    return;
  }

  ctx.font = '11px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillStyle = muted;
  ctx.textAlign = 'center';
  ctx.fillText('Collecting steady beats for live wave ribbon...', width * 0.5, height * 0.5 + 4);
  ctx.textAlign = 'left';
}
