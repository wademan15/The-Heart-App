/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of All Raw Numbers (`diagnostics`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type DiagnosticsCoachingTone = 'teal' | 'sky' | 'amber' | 'rose' | 'slate' | 'neutral';

export interface DiagnosticsLiveCoaching {
  text: string;
  tone: DiagnosticsCoachingTone;
}

export interface DiagnosticsSummaryInput {
  isOffline: boolean;
  isSimulating: boolean;
  isHeld: boolean;
  sqiPct: number;
  artifactPct: number;
  sqiGateActive: boolean;
  warmupStage: 'STANDBY' | 'ACQUIRING_HRV' | 'ACQUIRING_SPECTRAL' | 'ACQUIRING_DFA' | 'READY';
  warmupOverallPct: number;
  timeDomainReady: boolean;
  bpm: number;
  rmssd: number;
  activeMetricCount: number;
  outOfRangeCount: number;
}

export interface DiagnosticsIntuitiveSummary {
  readinessPct: number | null;
  cleanPct: number;
  unlockedPct: number;
  tierLabel: string;
  tierTone: DiagnosticsCoachingTone;
  dialCaption: string;
  snapshotDisplay: string;
  snapshotSub: string;
  readingsDisplay: string;
  readingsSub: string;
}

export interface DiagnosticsCoachingInput {
  isOffline: boolean;
  isSimulating: boolean;
  isHeld: boolean;
  sqiGateActive: boolean;
  sqiPct: number;
  warmupStage: 'STANDBY' | 'ACQUIRING_HRV' | 'ACQUIRING_SPECTRAL' | 'ACQUIRING_DFA' | 'READY';
  rrCount: number;
  activeMetricCount: number;
  outOfRangeCount: number;
  exportFeedback: string | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeDiagnosticsIntuitiveSummary(
  input: DiagnosticsSummaryInput
): DiagnosticsIntuitiveSummary {
  const cleanPct = !input.isOffline
    ? Number.isFinite(input.sqiPct)
      ? clamp(Math.round(input.sqiPct), 0, 100)
      : clamp(Math.round(100 - input.artifactPct), 0, 100)
    : 0;

  const unlockedPct = input.isOffline ? 0 : clamp(Math.round(input.warmupOverallPct), 0, 100);

  const readinessPct = input.isOffline
    ? null
    : clamp(Math.round(0.55 * cleanPct + 0.45 * unlockedPct), 0, 100);

  let tierLabel = 'Offline';
  let tierTone: DiagnosticsCoachingTone = 'slate';
  if (!input.isOffline) {
    if (input.sqiGateActive) {
      tierLabel = 'Check Strap Fit';
      tierTone = 'amber';
    } else if (input.isSimulating && input.warmupStage === 'READY') {
      tierLabel = 'Demo Stream';
      tierTone = 'slate';
    } else if (input.warmupStage !== 'READY') {
      tierLabel = 'Warming Up';
      tierTone = 'sky';
    } else {
      tierLabel = 'All Systems Ready';
      tierTone = 'teal';
    }
  }

  let dialCaption = 'RAW NUMBERS';
  if (!input.isOffline && readinessPct !== null) {
    if (input.warmupStage !== 'READY') dialCaption = 'FILLING IN';
    else if (input.isSimulating) dialCaption = 'DEMO STREAM';
    else dialCaption = 'DATA READINESS';
  }

  const snapshotDisplay = input.isOffline
    ? '--'
    : `${input.bpm > 0 ? `${Math.round(input.bpm)} bpm` : '--'} · ${
        input.timeDomainReady && Number.isFinite(input.rmssd) ? `${Math.round(input.rmssd)} ms` : '--'
      }`;

  const snapshotSub = input.isOffline
    ? 'Connect your strap or start Demo to populate numbers'
    : input.isHeld
      ? 'Paused on hold'
      : 'Heart rate & beat flex · Settled every 3s';

  const readingsDisplay = input.isOffline
    ? '0 live readings'
    : `${input.activeMetricCount} live reading${input.activeMetricCount === 1 ? '' : 's'}`;

  const readingsSub = input.isOffline
    ? 'Background calculations start automatically once beats arrive'
    : input.outOfRangeCount === 0
      ? 'All checked ranges look usual · Open drawer below to search'
      : `${input.outOfRangeCount} outside usual range · Open drawer below to inspect`;

  return {
    readinessPct,
    cleanPct,
    unlockedPct,
    tierLabel,
    tierTone,
    dialCaption,
    snapshotDisplay,
    snapshotSub,
    readingsDisplay,
    readingsSub
  };
}

export function buildDiagnosticsIntuitiveCoaching(
  input: DiagnosticsCoachingInput
): DiagnosticsLiveCoaching {
  if (input.exportFeedback) {
    return {
      text: `${input.exportFeedback} -- your background readings snapshot is ready.`,
      tone: 'teal'
    };
  }
  if (input.isOffline) {
    return {
      text: 'No sensor connected yet. Put on a chest strap or switch on Demo mode to see live readings.',
      tone: 'slate'
    };
  }
  if (input.isHeld) {
    return {
      text: 'Numbers are held still so you can read or save them calmly. Tap Live Updates to resume.',
      tone: 'amber'
    };
  }
  if (input.sqiGateActive) {
    return {
      text: 'Signal feels jumpy right now. Sit still briefly and check strap contact while noisy beats settle.',
      tone: 'amber'
    };
  }
  if (input.warmupStage !== 'READY') {
    return {
      text: `Gathering heartbeats for the full picture (${Math.min(64, input.rrCount)}/64 beats collected).`,
      tone: 'sky'
    };
  }
  if (input.isSimulating) {
    return {
      text: `Demo stream is active -- ${input.activeMetricCount} preview readings are live and settled every 3 seconds.`,
      tone: 'slate'
    };
  }
  const clarityText = Number.isFinite(input.sqiPct) ? `${Math.round(input.sqiPct)}% clear` : 'clear';
  return {
    text: `Signal is ${clarityText} -- ${input.activeMetricCount} live background readings are active and settled every 3 seconds.`,
    tone: 'teal'
  };
}

export interface DiagnosticsDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: DiagnosticsCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawDiagnosticsDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: DiagnosticsDialDrawOptions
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
        : opts.tierTone === 'rose'
          ? opts.isDarkMode ? '#fb7185' : '#e11d48'
          : opts.tierTone === 'amber'
            ? opts.isDarkMode ? '#fbbf24' : '#d97706'
            : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.15) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'amber'
        ? `rgba(251, 191, 36, ${(0.08 + pulse * 0.09).toFixed(3)})`
        : opts.tierTone === 'sky'
          ? `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`
          : `rgba(45, 212, 191, ${(0.08 + pulse * 0.09).toFixed(3)})`;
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

  // Strictly 2 centered lines inside ring (LM-007): digits/% or '--' + uppercase label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.12))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(opts.caption, cx, cy + radius * 0.28, Math.round(innerR * 1.62));
}
