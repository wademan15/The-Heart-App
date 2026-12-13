/**
 * Pure canvas & intuitive translation helpers for PoincareModule (Beat Scatter Map).
 * Zero React/DOM imports so unit tests run directly under Node.
 */

export interface IntuitiveCloudShapeInfo {
  label: string;
  summary: string;
  tone: 'teal' | 'sky' | 'amber' | 'slate';
}

export interface PoincareCoachInput {
  hasSignal: boolean;
  sqiGated: boolean;
  hasLocal: boolean;
  validCount: number;
  minPairs: number;
  dSd1Pct: number | null;
  refName: string;
  sd1Ms: number;
}

export interface IntuitiveCloudCanvasInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  hasSignal: boolean;
  sqiGated: boolean;
  hasLocal: boolean;
  meanRr: number;
  sd1: number;
  sd2: number;
  pairs: ReadonlyArray<{ x: number; y: number; valid: boolean }>;
  reference: { meanRr: number; sd1: number; sd2: number } | null;
  referenceLabel: string;
  ellipseScale: number;
  trailWindow: number;
  breathPhaseLabel: string | null;
  elapsed: number;
}

export interface IntuitiveFlexWaveInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  sqiGated: boolean;
  trend: ReadonlyArray<{ t: number; sd1: number; ratio: number }>;
  hoverRelX: number | null;
}

export function computeBeatFlexibilityPct(
  sd1Ms: number,
  hasLocal: boolean,
  hasSignal: boolean
): number | null {
  if (!hasSignal || !hasLocal || !Number.isFinite(sd1Ms) || sd1Ms <= 0) return null;
  // Smooth saturating transform: ~18ms -> 43%, ~32ms -> 63%, ~55ms -> 82%, ~90ms -> 94%
  const raw = Math.round(100 * (1 - Math.exp(-sd1Ms / 32)));
  return Math.max(4, Math.min(99, raw));
}

export function translateCloudShapeIntuitive(
  espererClass: string,
  hasExtended: boolean
): IntuitiveCloudShapeInfo {
  if (!hasExtended) {
    return {
      label: 'Settling',
      summary: 'Gathering calm beats to read your scatter pattern.',
      tone: 'slate'
    };
  }
  switch (espererClass) {
    case 'COMET':
    case 'TORPEDO':
      return {
        label: 'Open Oval · Relaxed',
        summary: 'Healthy, wide beat-to-beat spread anchored along the steady diagonal.',
        tone: 'teal'
      };
    case 'FAN':
      return {
        label: 'Wide Fan · Deep Breath Waves',
        summary: 'Strong, relaxed beat shifts during long slow breaths.',
        tone: 'teal'
      };
    case 'TIGHT':
    case 'CIGAR':
      return {
        label: 'Tight Cluster · Focused',
        summary: 'Compact beat spacing typical of high concentration or tension.',
        tone: 'amber'
      };
    case 'SIDE_LOBE':
    case 'ISLAND':
    case 'COMPLEX':
      return {
        label: 'Split Pattern · Settling',
        summary: 'Irregular jumps outside the main oval; sit still briefly to let it smooth out.',
        tone: 'amber'
      };
    default:
      return {
        label: 'Balanced Cloud',
        summary: 'Steady mix of quick beat adjustments and slower breath rhythm.',
        tone: 'sky'
      };
  }
}

export function computeSlowingSharePct(
  guzikGiPct: number | null | undefined,
  hraDefined: boolean
): number {
  if (!hraDefined || guzikGiPct == null || !Number.isFinite(guzikGiPct)) return 50;
  return Math.max(15, Math.min(85, Math.round(guzikGiPct)));
}

export function buildPoincareIntuitiveCoachingLine(input: PoincareCoachInput): {
  text: string;
  tone: 'teal' | 'sky' | 'amber' | 'slate' | 'rose';
} {
  if (!input.hasSignal) {
    return {
      text: 'Connect your heart strap or start Demo mode to watch each heartbeat paint your flexibility cloud.',
      tone: 'slate'
    };
  }
  if (input.sqiGated) {
    return {
      text: 'Signal looks shaky right now — sit still and check strap fit while saved references pause.',
      tone: 'amber'
    };
  }
  if (!input.hasLocal) {
    return {
      text: `Sit still and breathe easily while clean heartbeats gather (${input.validCount}/${input.minPairs}).`,
      tone: 'sky'
    };
  }
  if (input.dSd1Pct !== null) {
    if (input.dSd1Pct >= 10) {
      return {
        text: `Your live cloud spread is ${Math.round(input.dSd1Pct)}% wider than your ${input.refName}. Your calming brake is active and open.`,
        tone: 'teal'
      };
    }
    if (input.dSd1Pct <= -10) {
      return {
        text: `Your live cloud spread is ${Math.abs(Math.round(input.dSd1Pct))}% tighter than your ${input.refName}. Slow extended exhales help widen it again.`,
        tone: 'amber'
      };
    }
    return {
      text: `Right around your ${input.refName}, showing balanced beat-to-beat flexibility.`,
      tone: 'teal'
    };
  }
  if (input.sd1Ms >= 36) {
    return {
      text: 'Wide, open oval across the diagonal — your heart shifts speed freely with every breath.',
      tone: 'teal'
    };
  }
  if (input.sd1Ms >= 18) {
    return {
      text: 'Moderate beat flexibility. Longer, unhurried out-breaths widen the teal oval cleanly.',
      tone: 'sky'
    };
  }
  return {
    text: 'Tight heartbeat cluster right now. Try slow 6-breaths/min pacing or save a calm baseline when relaxed.',
    tone: 'amber'
  };
}

export function drawIntuitiveBeatCloudCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  hasSignal,
  hasLocal,
  meanRr,
  sd1,
  sd2,
  pairs,
  reference,
  referenceLabel,
  ellipseScale,
  trailWindow,
  breathPhaseLabel,
  elapsed
}: IntuitiveCloudCanvasInput): void {
  ctx.clearRect(0, 0, width, height);

  const padL = 26;
  const padR = 26;
  const padT = 24;
  const padB = 28;
  const size = Math.max(84, Math.min(width - padL - padR, height - padT - padB));
  const originX = Math.floor((width - size) * 0.5);
  const originY = Math.floor(padT + (height - padT - padB - size) * 0.5);

  const gridStroke = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
  const frameStroke = isDarkMode ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.16)';
  const diagStroke = isDarkMode ? 'rgba(148,163,184,0.24)' : 'rgba(71,85,105,0.24)';
  const textMuted = isDarkMode ? '#94a3b8' : '#475569';
  const liveTeal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const liveTealFill = isDarkMode ? 'rgba(45,212,191,0.11)' : 'rgba(13,148,136,0.09)';
  const refAmber = isDarkMode ? '#fbbf24' : '#d97706';
  const headAmber = isDarkMode ? '#fbbf24' : '#d97706';

  // Soft grid lines
  ctx.strokeStyle = gridStroke;
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const f = i / 4;
    ctx.beginPath();
    ctx.moveTo(originX + size * f, originY);
    ctx.lineTo(originX + size * f, originY + size);
    ctx.moveTo(originX, originY + size * f);
    ctx.lineTo(originX + size, originY + size * f);
    ctx.stroke();
  }

  ctx.strokeStyle = frameStroke;
  ctx.strokeRect(originX, originY, size, size);

  // Diagonal identity guide (steady speed)
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = diagStroke;
  ctx.beginPath();
  ctx.moveTo(originX, originY + size);
  ctx.lineTo(originX + size, originY);
  ctx.stroke();
  ctx.restore();

  // Plain corner orientation captions
  ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillStyle = textMuted;
  ctx.textAlign = 'left';
  ctx.fillText('Faster beats', originX, originY + size + 16);
  ctx.textAlign = 'right';
  ctx.fillText('Slower beats', originX + size, originY + size + 16);

  const validPairs = pairs.filter(p => p.valid);
  if (!hasSignal || validPairs.length < 3) {
    ctx.fillStyle = textMuted;
    ctx.font = '12px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      hasSignal ? 'Gathering steady heartbeats...' : 'Connect strap or start Demo mode',
      originX + size * 0.5,
      originY + size * 0.5 + 4
    );
    ctx.textAlign = 'left';
    return;
  }

  // Adaptive centered viewport covering clean pairs + reference oval
  let center = Number.isFinite(meanRr) && meanRr > 300 ? meanRr : 800;
  let spread = Math.max(85, sd2 * 2.9, sd1 * 3.1);
  if (reference) {
    center = (center + reference.meanRr) * 0.5;
    spread = Math.max(spread, reference.sd2 * 2.9 + Math.abs(meanRr - reference.meanRr) * 0.65);
  }
  const half = Math.max(95, Math.min(420, spread));
  const span = half * 2;
  const minRr = center - half;
  const mapX = (rr: number) => originX + ((rr - minRr) / span) * size;
  const mapY = (rr: number) => originY + size - ((rr - minRr) / span) * size;

  ctx.save();
  ctx.beginPath();
  ctx.rect(originX, originY, size, size);
  ctx.clip();

  // Optional saved calm baseline oval (amber dashed)
  if (reference) {
    ctx.save();
    ctx.translate(mapX(reference.meanRr), mapY(reference.meanRr));
    ctx.rotate(-Math.PI / 4);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = refAmber;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(
      0,
      0,
      Math.max(6, ((reference.sd2 * ellipseScale) / span) * size),
      Math.max(6, ((reference.sd1 * ellipseScale) / span) * size),
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();
  }

  // Glowing live teal spread oval
  if (hasLocal) {
    const rx = Math.max(6, ((sd2 * ellipseScale) / span) * size);
    const ry = Math.max(6, ((sd1 * ellipseScale) / span) * size);
    const breathPulse = 1 + 0.018 * Math.sin(elapsed * 2.2);
    ctx.save();
    ctx.translate(mapX(meanRr), mapY(meanRr));
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = liveTealFill;
    ctx.strokeStyle = liveTeal;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * breathPulse, ry * breathPulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Clean fading heartbeat dots
  const sliceStart = Math.max(0, validPairs.length - trailWindow);
  const shown = validPairs.slice(sliceStart);
  for (let i = 0; i < shown.length; i++) {
    const pt = shown[i];
    const ageFrac = (i + 1) / Math.max(1, shown.length);
    const px = mapX(pt.x);
    const py = mapY(pt.y);
    ctx.fillStyle = isDarkMode
      ? `rgba(45, 212, 191, ${(0.18 + ageFrac * 0.65).toFixed(2)})`
      : `rgba(13, 148, 136, ${(0.18 + ageFrac * 0.65).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py, 2 + ageFrac * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Warm glowing cursor on newest beat pair
  const latest = shown[shown.length - 1];
  const lx = mapX(latest.x);
  const ly = mapY(latest.y);
  const aura = ctx.createRadialGradient(lx, ly, 0, lx, ly, 12);
  aura.addColorStop(0, headAmber);
  aura.addColorStop(0.5, isDarkMode ? 'rgba(251,191,36,0.28)' : 'rgba(217,119,6,0.22)');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(lx, ly, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = headAmber;
  ctx.beginPath();
  ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
  ctx.fill();

  if (breathPhaseLabel) {
    ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = liveTeal;
    ctx.textAlign = 'left';
    ctx.fillText(breathPhaseLabel, originX + 8, originY + 15);
  }

  ctx.restore();

  // Top caption tags strictly above plot frame
  ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = liveTeal;
  ctx.fillText('Live Spread', originX, originY - 7);

  if (reference) {
    ctx.textAlign = 'right';
    ctx.fillStyle = refAmber;
    ctx.fillText(referenceLabel, originX + size, originY - 7);
  }
  ctx.textAlign = 'left';
}

export function drawIntuitiveFlexSessionCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  sqiGated,
  trend,
  hoverRelX
}: IntuitiveFlexWaveInput): void {
  ctx.clearRect(0, 0, width, height);

  const padL = 8;
  const padR = 8;
  const padT = 18;
  const padB = 6;
  const plotW = Math.max(24, width - padL - padR);
  const plotH = Math.max(18, height - padT - padB);
  const lineCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const fillTop = isDarkMode ? 'rgba(45,212,191,0.24)' : 'rgba(13,148,136,0.16)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  if (trend.length < 2) {
    ctx.font = '11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(
      sqiGated
        ? 'Wave paused briefly while strap settles'
        : 'Session flexibility wave grows every 5 seconds',
      width * 0.5,
      height * 0.5 + 3
    );
    ctx.textAlign = 'left';
    return;
  }

  const pts = trend.map((pt, idx) => {
    const pct = Math.max(4, Math.min(99, Math.round(100 * (1 - Math.exp(-pt.sd1 / 32)))));
    return {
      x: padL + (idx / Math.max(1, trend.length - 1)) * plotW,
      y: padT + plotH - (pct / 100) * plotH,
      pct
    };
  });

  // Fill
  const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  fillGrad.addColorStop(0, fillTop);
  fillGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.moveTo(pts[0].x, padT + plotH);
  for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineTo(pts[pts.length - 1].x, padT + plotH);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  // Stroke
  ctx.strokeStyle = lineCol;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();

  let shownIdx = pts.length - 1;
  if (hoverRelX != null && hoverRelX >= 0 && hoverRelX <= 1) {
    shownIdx = Math.max(0, Math.min(pts.length - 1, Math.round(hoverRelX * (pts.length - 1))));
    const hp = pts[shownIdx];
    ctx.fillStyle = lineCol;
    ctx.beginPath();
    ctx.arc(hp.x, hp.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillStyle = lineCol;
  ctx.textAlign = 'left';
  ctx.fillText(`Flexibility wave · ${pts[shownIdx].pct}%`, padL, 12);
}
