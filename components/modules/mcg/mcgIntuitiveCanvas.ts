/**
 * Pure scoring, plain-language coaching, drop-off curve renderer, and LM-007
 * 2-line ring-dial renderer for the Intuitive Bento view of Magnetic Field (`mcg_dipole`).
 *
 * Strictly zero DOM/React/Three dependencies so unit tests run directly under Node.
 */
import {
  PROBE_MAX_CM,
  PROBE_MIN_CM,
  R0_CM,
  REF_CARRIER_AMP_MV,
  bentovBoundaryPct,
  chartXForCm,
  type McgSignalMode
} from '../../../services/mcg_dipoleDsp.ts';

export type McgIntuitiveStageMode = '3d' | 'dropoff' | 'pulse';

export type McgCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface McgLiveCoaching {
  text: string;
  tone: McgCoachingTone;
}

export interface McgDistancePreset {
  cm: number;
  label: string;
}

export const MCG_INTUITIVE_DISTANCE_PRESETS: readonly McgDistancePreset[] = [
  { cm: 5, label: 'At Chest (2 in)' },
  { cm: 10, label: 'Close (4 in)' },
  { cm: 20, label: 'Hand Span (8 in)' },
  { cm: 46, label: 'Arm Reach (18 in)' },
  { cm: 150, label: 'Across Room (5 ft)' }
] as const;

export interface McgIntuitiveSummaryInput {
  probeCm: number;
  signalMode: McgSignalMode;
  warmupPct: number;
  effectiveCarrierAmpMv: number;
  coherenceScore: number;
  detectingCount: number;
  hasDeskSensor: boolean;
  tiltActive: boolean;
  tiltLabel: string | null;
  sqiGated: boolean;
}

export interface McgIntuitiveSummary {
  nearFieldSharePct: number | null;
  closeZonePct: number;
  /** null when no ECG says how strong this heart's pulse is */
  pulseDrivePct: number | null;
  ratioToChest: number;
  tierLabel: string;
  tierTone: McgCoachingTone;
  distanceDisplay: string;
  distanceSub: string;
  scaleDisplay: string;
  scaleSub: string;
}

export interface McgCoachingInput {
  probeCm: number;
  signalMode: McgSignalMode;
  warmupPct: number;
  sqiGated: boolean;
  detectingCount: number;
  hasDeskSensor: boolean;
  audioActive: boolean;
  masterMuted: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeMcgIntuitiveSummary(
  input: McgIntuitiveSummaryInput
): McgIntuitiveSummary {
  const clampedCm = clamp(input.probeCm, PROBE_MIN_CM, PROBE_MAX_CM);
  const probeIn = clampedCm / 2.54;
  const ratioToChest = Math.pow(R0_CM / clampedCm, 3);
  const logShare = clamp((Math.log10(Math.max(1e-5, ratioToChest)) + 4.43) / 4.43, 0, 1);
  const closeZonePct = clamp(Math.round(bentovBoundaryPct(clampedCm)), 1, 100);

  const pulseDrivePct =
    input.signalMode === 'HR_ONLY'
      ? null
      : input.signalMode === 'REFERENCE'
        ? 0
        : input.signalMode === 'WARMING_UP'
          ? clamp(Math.round(input.warmupPct), 0, 99)
          : clamp(
              Math.round(
                50 +
                  (input.effectiveCarrierAmpMv / REF_CARRIER_AMP_MV - 1) * 35 +
                  input.coherenceScore * 0.25
              ),
              15,
              100
            );

  const nearFieldSharePct =
    input.signalMode === 'WARMING_UP' && input.warmupPct === 0
      ? null
      : clamp(Math.round(0.65 * (logShare * 100) + 0.35 * closeZonePct), 1, 100);

  let tierLabel = 'Close Aura';
  let tierTone: McgCoachingTone = 'teal';
  if (nearFieldSharePct === null) {
    tierLabel = 'Warming Up';
    tierTone = 'amber';
  } else if (input.sqiGated) {
    tierLabel = 'Holding Steady';
    tierTone = 'amber';
  } else if (clampedCm <= 7) {
    tierLabel = 'Right at Chest';
    tierTone = 'teal';
  } else if (clampedCm <= 15) {
    tierLabel = 'Close Aura';
    tierTone = 'teal';
  } else if (clampedCm <= 50) {
    tierLabel = 'Fading Softly';
    tierTone = 'sky';
  } else {
    tierLabel = 'Whisper Faint';
    tierTone = 'slate';
  }

  const distanceDisplay = `${probeIn >= 10 ? Math.round(probeIn) : probeIn.toFixed(1)} inches`;
  const pctShareText =
    ratioToChest >= 0.999
      ? '100% at chest skin'
      : ratioToChest >= 0.1
        ? `${(ratioToChest * 100).toFixed(1)}% of chest-skin peak`
        : ratioToChest >= 0.001
          ? `${(ratioToChest * 100).toFixed(2)}% of chest-skin peak`
          : 'under 0.1% of chest-skin peak';

  const distanceSub = `${Math.round(clampedCm)} cm away · ${pctShareText}`;

  const scaleDisplay =
    input.detectingCount === 0
      ? 'Beyond Lab Reach'
      : input.hasDeskSensor
        ? 'Desk-Sensor Close'
        : 'Lab-Sensor Faint';

  const scaleSub =
    input.detectingCount === 0
      ? 'Too faint at this distance even for shielded lab gear'
      : input.tiltActive && input.tiltLabel
        ? `${input.tiltLabel} · Gentler than a phone compass`
        : 'Shielded lab sensor range · Gentler than a phone compass';

  return {
    nearFieldSharePct,
    closeZonePct,
    pulseDrivePct,
    ratioToChest,
    tierLabel,
    tierTone,
    distanceDisplay,
    distanceSub,
    scaleDisplay,
    scaleSub
  };
}

export function buildMcgIntuitiveCoaching(input: McgCoachingInput): McgLiveCoaching {
  if (input.sqiGated) {
    return {
      text: 'Holding your last clean pulse strength while the chest strap settles.',
      tone: 'amber'
    };
  }
  if (input.signalMode === 'WARMING_UP') {
    return {
      text:
        input.warmupPct > 0
          ? `Syncing live heartbeat trace (${Math.round(input.warmupPct)}%) -- move the distance pills to explore how quickly the bubble fades.`
          : 'Waiting for your chest strap or demo mode while the reference field explorer stays ready.',
      tone: 'sky'
    };
  }
  if (input.signalMode === 'HR_ONLY') {
    return {
      text: 'This sensor sends beat timing only, so the bubble shows a typical heart beating at your pace. A Polar H10 chest strap scales it to yours.',
      tone: 'sky'
    };
  }
  const clampedCm = clamp(input.probeCm, PROBE_MIN_CM, PROBE_MAX_CM);
  const probeIn = clampedCm / 2.54;
  if (input.audioActive && !input.masterMuted) {
    return {
      text: `Proximity tone playing at ${probeIn.toFixed(1)} inches -- slide closer to your chest to warm the pitch upward.`,
      tone: 'teal'
    };
  }
  if (clampedCm <= 7) {
    return {
      text: 'Right at your chest, the heart creates its strongest faint magnetic bubble -- double the distance and it drops to one-eighth.',
      tone: 'teal'
    };
  }
  if (clampedCm <= 15) {
    return {
      text: `At ${probeIn.toFixed(1)} inches from your chest, the magnetic bubble holds gentle close-range strength before fading rapidly outward.`,
      tone: 'teal'
    };
  }
  if (clampedCm <= 50) {
    return {
      text: `At ${Math.round(probeIn)} inches away, the field has faded dramatically -- only sensitive lab gear could sense it here.`,
      tone: 'sky'
    };
  }
  return {
    text: `Across ${Math.round(probeIn)} inches, the modeled heart bubble is whisper-faint and far gentler than a phone compass.`,
    tone: 'slate'
  };
}

export interface McgDialDrawOptions {
  pct: number | null;
  tierTone: McgCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawMcgFieldDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: McgDialDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(44, Math.min(width, height) * 0.41);
  const trackWidth = Math.max(8, radius * 0.145);

  const trackColor = opts.isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const accentColor =
    opts.tierTone === 'teal'
      ? opts.isDarkMode ? '#2dd4bf' : '#0d9488'
      : opts.tierTone === 'sky'
        ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
        : opts.tierTone === 'amber'
          ? opts.isDarkMode ? '#fbbf24' : '#d97706'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 2.0) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'teal'
        ? `rgba(45, 212, 191, ${(0.08 + pulse * 0.10).toFixed(3)})`
        : opts.tierTone === 'sky'
          ? `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`
          : `rgba(251, 191, 36, ${(0.08 + pulse * 0.08).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  if (opts.pct !== null) {
    const frac = clamp(opts.pct / 100, 0, 1);
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + frac * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const innerR = radius - trackWidth * 1.15;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Strictly 2 centered lines inside ring: numeric/% or '--' (no descenders) + uppercase label (LM-007)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.12))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(
    opts.pct !== null ? 'CHEST STRENGTH' : 'MAGNETIC FIELD',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.62)
  );
}

export interface McgDropoffDrawOptions {
  probeCm: number;
  hoverCm: number | null;
  isDarkMode: boolean;
}

export function drawMcgIntuitiveDropoffCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: McgDropoffDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);
  const dark = opts.isDarkMode;

  const padL = 48;
  const padR = 40;
  const padT = 18;
  const padB = 26;
  const plotW = Math.max(10, width - padL - padR);
  const plotH = Math.max(10, height - padT - padB);
  const plotB = padT + plotH;

  const gridCol = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
  const axisCol = dark ? '#94a3b8' : '#475569';
  const fieldCol = dark ? '#22d3ee' : '#0e7490';
  const closeCol = dark ? '#fbbf24' : '#b45309';

  const yForPct = (pct: number) => plotB - (clamp(pct, 0, 100) / 100) * plotH;

  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const pct of [0, 25, 50, 75, 100]) {
    const y = yForPct(pct);
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = axisCol;
    ctx.fillText(`${pct}%`, padL - 6, y);
  }

  const xTicks = [
    { cm: 5, label: '2 in' },
    { cm: 10, label: '4 in' },
    { cm: 20, label: '8 in' },
    { cm: 46, label: '18 in' },
    { cm: 150, label: '5 ft' }
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const t of xTicks) {
    const x = chartXForCm(t.cm, width);
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, plotB);
    ctx.stroke();
    ctx.fillStyle = axisCol;
    ctx.fillText(t.label, x, plotB + 6);
  }

  // Build log-scaled strength curve (100% at 5cm -> 0% at 150cm) & close-zone curve
  const pts = 72;
  const xs: number[] = [];
  const yField: number[] = [];
  const yClose: number[] = [];
  const minLog = Math.log10(PROBE_MIN_CM);
  const maxLog = Math.log10(PROBE_MAX_CM);
  for (let i = 0; i < pts; i++) {
    const cm = Math.pow(10, minLog + (i / (pts - 1)) * (maxLog - minLog));
    const ratio = Math.pow(R0_CM / cm, 3);
    const logPct = clamp((Math.log10(Math.max(1e-5, ratio)) + 4.43) / 4.43, 0, 1) * 100;
    const closePct = bentovBoundaryPct(cm);
    xs.push(chartXForCm(cm, width));
    yField.push(yForPct(logPct));
    yClose.push(yForPct(closePct));
  }

  // Soft shaded fill under main field curve
  const grad = ctx.createLinearGradient(0, padT, 0, plotB);
  grad.addColorStop(0, dark ? 'rgba(34,211,238,0.22)' : 'rgba(14,116,144,0.16)');
  grad.addColorStop(1, 'rgba(34,211,238,0.0)');
  ctx.beginPath();
  ctx.moveTo(xs[0], plotB);
  for (let i = 0; i < pts; i++) ctx.lineTo(xs[i], yField[i]);
  ctx.lineTo(xs[pts - 1], plotB);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Plain-English zone guide lines
  const guides = [
    { pct: 78, label: 'Close Lab Sensor', color: dark ? '#34d399' : '#047857' },
    { pct: 46, label: 'Shielded Room', color: dark ? '#a78bfa' : '#6d28d9' },
    { pct: 18, label: 'Far Faint Tail', color: dark ? '#94a3b8' : '#64748b' }
  ];
  ctx.setLineDash([4, 4]);
  for (const g of guides) {
    const gy = yForPct(g.pct);
    ctx.strokeStyle = g.color;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(padL + plotW, gy);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = g.color;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(g.label, padL + plotW - 4, gy - 2);
  }

  // Close-zone amber curve
  ctx.strokeStyle = closeCol;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < pts; i++) {
    if (i === 0) ctx.moveTo(xs[i], yClose[i]);
    else ctx.lineTo(xs[i], yClose[i]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Primary relative strength curve
  ctx.strokeStyle = fieldCol;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < pts; i++) {
    if (i === 0) ctx.moveTo(xs[i], yField[i]);
    else ctx.lineTo(xs[i], yField[i]);
  }
  ctx.stroke();

  const readCm = clamp(opts.hoverCm ?? opts.probeCm, PROBE_MIN_CM, PROBE_MAX_CM);
  const ratio = Math.pow(R0_CM / readCm, 3);
  const readPct = clamp((Math.log10(Math.max(1e-5, ratio)) + 4.43) / 4.43, 0, 1) * 100;
  const px = chartXForCm(readCm, width);
  const py = yForPct(readPct);

  ctx.strokeStyle = fieldCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px, padT);
  ctx.lineTo(px, plotB);
  ctx.stroke();

  ctx.fillStyle = dark ? 'rgba(34,211,238,0.22)' : 'rgba(14,116,144,0.20)';
  ctx.beginPath();
  ctx.arc(px, py, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = fieldCol;
  ctx.beginPath();
  ctx.arc(px, py, 4, 0, Math.PI * 2);
  ctx.fill();

  const readIn = readCm / 2.54;
  const tag = `${readIn >= 10 ? Math.round(readIn) : readIn.toFixed(1)} in · ${Math.round(readPct)}% log scale`;
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  const tw = ctx.measureText(tag).width + 12;
  const bx = Math.max(padL + 2, Math.min(padL + plotW - tw - 2, px + 8));
  ctx.fillStyle = dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
  ctx.fillRect(bx, padT + 2, tw, 18);
  ctx.strokeStyle = dark ? '#334155' : '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, padT + 2, tw, 18);
  ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, bx + 6, padT + 11);
}
