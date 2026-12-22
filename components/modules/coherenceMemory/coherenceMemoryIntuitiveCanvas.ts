/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Calm Journal (`coherence_memory`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type CalmJournalStageView = 'TREND' | 'CIRCADIAN' | 'CADENCE';
export type CalmJournalCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface CalmJournalLiveCoaching {
  text: string;
  tone: CalmJournalCoachingTone;
}

export interface CalmJournalSummaryInput {
  isHardwareLive: boolean;
  isSimulating: boolean;
  signalNoisy: boolean;
  isFeedStale: boolean;
  liveBpm: number;
  effectiveCoherence: number;
  latestSavedCoherence: number | null;
  coherenceZ: number | null;
  bucketLabel: string;
  bucketCount: number;
  bucketMeanCoherence: number;
  confidence: 'LOW' | 'BUILDING' | 'HIGH';
  guidanceSource: 'LEARNED' | 'CALIBRATED_PROFILE' | 'WARMUP_DEFAULT';
  verifiedCadenceBpm: number | null;
  inhaleSec: number;
  exhaleSec: number;
  pacedCount: number;
  profileSourceLabel: string | null;
  totalRuns: number;
  bestCoherence: number | null;
  bestWindowLabel: string | null;
}

export interface CalmJournalIntuitiveSummary {
  settledCalmPct: number | null;
  normalMatchPct: number;
  paceConfidencePct: number;
  tierLabel: string;
  tierTone: CalmJournalCoachingTone;
  dialCaption: string;
  paceDisplay: string;
  paceSub: string;
  journalDisplay: string;
  journalSub: string;
}

export interface CalmJournalCoachingInput {
  reason: 'READY' | 'SIMULATION_ACTIVE' | 'SENSOR_OFFLINE' | 'SQI_REJECTED' | 'FEED_STALE' | 'WARMING_UP';
  bucketLabel: string;
  coherenceZ: number | null;
  verifiedCadenceBpm: number | null;
  pacedCount: number;
  totalRuns: number;
  bufferCount: number;
  captureSettled: boolean;
  rollingWindowSec: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeCalmJournalIntuitiveSummary(
  input: CalmJournalSummaryInput
): CalmJournalIntuitiveSummary {
  const liveValid = input.isHardwareLive && !input.signalNoisy && !input.isFeedStale;
  const hasLivePreview = liveValid || (input.isSimulating && input.liveBpm > 0 && !input.isFeedStale);

  const settledCalmPct = hasLivePreview
    ? clamp(Math.round(input.effectiveCoherence), 0, 100)
    : input.latestSavedCoherence !== null
      ? clamp(Math.round(input.latestSavedCoherence), 0, 100)
      : null;

  const normalMatchPct =
    input.coherenceZ !== null && Number.isFinite(input.coherenceZ)
      ? clamp(Math.round(50 + input.coherenceZ * 25), 0, 100)
      : input.bucketCount > 0 && Number.isFinite(input.bucketMeanCoherence)
        ? clamp(Math.round(input.bucketMeanCoherence), 0, 100)
        : 0;

  const paceConfidencePct =
    input.confidence === 'HIGH'
      ? 100
      : input.confidence === 'BUILDING'
        ? clamp(Math.round((input.pacedCount / 3) * 75), 25, 75)
        : input.guidanceSource === 'CALIBRATED_PROFILE'
          ? 80
          : clamp(Math.round((input.pacedCount / 3) * 50), 0, 50);

  let tierLabel = 'Ready to Log';
  let tierTone: CalmJournalCoachingTone = 'slate';
  if (input.isSimulating) {
    tierLabel = 'Demo Preview';
    tierTone = 'slate';
  } else if (input.coherenceZ !== null && Number.isFinite(input.coherenceZ)) {
    if (input.coherenceZ >= 0.5) {
      tierLabel = 'Calmer Than Usual';
      tierTone = 'teal';
    } else if (input.coherenceZ <= -0.5) {
      tierLabel = 'Below Usual';
      tierTone = 'amber';
    } else {
      tierLabel = 'Right on Normal';
      tierTone = 'sky';
    }
  } else if (input.totalRuns > 0) {
    tierLabel = 'Building Baseline';
    tierTone = 'sky';
  }

  const dialCaption = hasLivePreview
    ? 'SETTLED CALM'
    : settledCalmPct !== null
      ? 'LAST SAVED'
      : 'CALM JOURNAL';

  const paceDisplay =
    input.verifiedCadenceBpm !== null
      ? `${input.verifiedCadenceBpm.toFixed(1)} breaths/min`
      : `Learning (${Math.min(3, input.pacedCount)}/3)`;

  const paceSub =
    input.guidanceSource === 'LEARNED'
      ? `${input.inhaleSec}s in, ${input.exhaleSec}s out · Learned from ${input.pacedCount} guided saves`
      : input.guidanceSource === 'CALIBRATED_PROFILE'
        ? `${input.inhaleSec}s in, ${input.exhaleSec}s out · From ${input.profileSourceLabel ?? 'your saved pace'}`
        : `Save ${Math.max(0, 3 - input.pacedCount)} guided session${3 - input.pacedCount === 1 ? '' : 's'} to lock your sweet spot`;

  const journalDisplay = `${input.totalRuns} saved`;
  const parts: string[] = [];
  if (input.bestCoherence !== null) parts.push(`Best calm ${Math.round(input.bestCoherence)}%`);
  if (input.bestWindowLabel) parts.push(`Peak in ${input.bestWindowLabel}`);
  parts.push('Kept on this device');
  const journalSub = parts.join(' · ');

  return {
    settledCalmPct,
    normalMatchPct,
    paceConfidencePct,
    tierLabel,
    tierTone,
    dialCaption,
    paceDisplay,
    paceSub,
    journalDisplay,
    journalSub
  };
}

export function buildCalmJournalIntuitiveCoaching(
  input: CalmJournalCoachingInput
): CalmJournalLiveCoaching {
  if (input.reason === 'SIMULATION_ACTIVE') {
    return {
      text: 'Demo preview is live. Your saved journal and personal normal range stay protected until your real strap connects.',
      tone: 'slate'
    };
  }
  if (input.reason === 'SQI_REJECTED') {
    return {
      text: 'Heart signal feels jumpy right now. Hold still briefly or check strap contact before saving a snapshot.',
      tone: 'amber'
    };
  }
  if (input.reason === 'FEED_STALE') {
    return {
      text: 'Waiting for fresh heartbeats from your chest strap before updating your calm baseline.',
      tone: 'amber'
    };
  }
  if (input.reason === 'SENSOR_OFFLINE') {
    return {
      text:
        input.totalRuns > 0
          ? `Showing your ${input.totalRuns} saved snapshot${input.totalRuns === 1 ? '' : 's'}. Connect your chest strap to log today's reading.`
          : 'Connect your chest strap and settle for a minute to save your first personal baseline.',
      tone: 'neutral'
    };
  }
  if (input.captureSettled && input.bufferCount < input.rollingWindowSec) {
    return {
      text: `Settling a smooth ${input.rollingWindowSec}-second average (${input.bufferCount} of ${input.rollingWindowSec}s ready). Breathe easily.`,
      tone: 'sky'
    };
  }
  if (input.coherenceZ !== null && Number.isFinite(input.coherenceZ)) {
    const pctDiff = Math.round(Math.abs(input.coherenceZ) * 20);
    if (input.coherenceZ >= 0.5) {
      return {
        text: `${input.bucketLabel} calm is about ${Math.max(5, pctDiff)}% above your usual range.${input.verifiedCadenceBpm ? ` Your ${input.verifiedCadenceBpm.toFixed(1)} breaths/min sweet spot is ready.` : ''}`,
        tone: 'teal'
      };
    }
    if (input.coherenceZ <= -0.5) {
      return {
        text: `${input.bucketLabel} calm sits below your usual range today. A few slow out-breaths help restore steadiness.`,
        tone: 'amber'
      };
    }
    return {
      text: `Right inside your usual ${input.bucketLabel.toLowerCase()} calm range. Tap Log Calm Snapshot to keep building your curve.`,
      tone: 'sky'
    };
  }
  if (input.verifiedCadenceBpm !== null) {
    return {
      text: `Your ${input.verifiedCadenceBpm.toFixed(1)} breaths/min pace is ready. Save snapshots at different times of day to map your normal.`,
      tone: 'teal'
    };
  }
  return {
    text: `Save 3 guided breathing sessions (currently ${input.pacedCount}/3) so Calm Journal can learn your best breathing pace.`,
    tone: 'slate'
  };
}

export interface CalmJournalDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: CalmJournalCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawCalmJournalDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: CalmJournalDialDrawOptions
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

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.35) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(45, 212, 191, ${(0.08 + pulse * 0.09).toFixed(3)})`;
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
