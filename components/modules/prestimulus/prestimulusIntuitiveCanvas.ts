/**
 * Pure scoring, sealed-safe plain-language coaching, and LM-007 2-line ring-dial
 * renderer for the Intuitive Bento view of Heart Hunch Check (`prestimulus_lab`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

import { evidenceInWords } from '../../../services/experimentStats.ts';

export type PreStimulusIntuitiveStageMode = 'screen' | 'curve';
export type PreStimulusCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface PreStimulusLiveCoaching {
  text: string;
  tone: PreStimulusCoachingTone;
}

export interface PreStimulusIntuitiveSummaryInput {
  isRunning: boolean;
  phase: 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';
  hideResults: boolean;
  plannedTrials: number;
  currentTrialIdx: number;
  scopeTrialsCount: number;
  totalClean: number;
  hasLiveSignal: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  cleanBeats: number;
  warmupTarget: number;
  inferentialReady: boolean;
  canCompareGroups: boolean;
  diffBpm: number | null;
  /** Evidence for a hunch against chance (Bayes factor) */
  bf10: number | null;
}

export interface PreStimulusIntuitiveSummary {
  dialPct: number | null;
  dialCaption: string;
  cleanCoveragePct: number;
  roundsProgressPct: number;
  tierLabel: string;
  tierTone: PreStimulusCoachingTone;
  shiftDisplay: string;
  shiftSub: string;
  chanceDisplay: string;
  chanceSub: string;
}

export interface PreStimulusCoachingInput {
  isRunning: boolean;
  phase: 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';
  status: 'NO_RANDOM' | 'NO_SIGNAL' | 'STALE' | 'NOISY_SQI' | 'WARMING_UP' | 'READY';
  cleanBeats: number;
  warmupTarget: number;
  currentTrialIdx: number;
  plannedTrials: number;
  sealed: boolean;
  hideResults: boolean;
  totalClean: number;
  inferentialReady: boolean;
  /** Evidence for a hunch against chance (Bayes factor) */
  bf10: number | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const signed = (v: number, digits = 2): string => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

export function computePreStimulusIntuitiveSummary(
  input: PreStimulusIntuitiveSummaryInput
): PreStimulusIntuitiveSummary {
  const planned = Math.max(10, input.plannedTrials);
  const roundsProgressPct = input.isRunning
    ? clamp(Math.round((input.currentTrialIdx / planned) * 100), 0, 100)
    : input.scopeTrialsCount > 0
      ? clamp(Math.round((Math.min(input.totalClean, planned) / planned) * 100), 0, 100)
      : 0;

  const cleanCoveragePct =
    input.scopeTrialsCount > 0
      ? clamp(Math.round((input.totalClean / input.scopeTrialsCount) * 100), 0, 100)
      : input.hasLiveSignal && input.isSignalFresh && !input.signalNoisy
        ? clamp(
            Math.round(
              (Math.min(input.cleanBeats, input.warmupTarget) / Math.max(1, input.warmupTarget)) * 100
            ),
            0,
            100
          )
        : 0;

  const hasResult = !input.hideResults && input.inferentialReady && input.bf10 !== null;

  const dialPct = input.isRunning
    ? roundsProgressPct
    : hasResult
      ? cleanCoveragePct
      : input.hasLiveSignal && input.isSignalFresh && !input.signalNoisy
        ? cleanCoveragePct
        : null;

  const dialCaption = input.isRunning
    ? 'ROUND PROGRESS'
    : hasResult
      ? 'CLEAN ROUNDS'
      : input.hasLiveSignal && input.isSignalFresh && !input.signalNoisy
        ? 'SIGNAL READY'
        : 'HEART HUNCH';

  let tierLabel = 'Ready to Start';
  let tierTone: PreStimulusCoachingTone = 'slate';
  if (input.hideResults) {
    tierLabel = 'Sealed Round';
    tierTone = 'amber';
  } else if (input.isRunning) {
    tierLabel = 'Round Active';
    tierTone = 'sky';
  } else if (input.inferentialReady && input.bf10 !== null) {
    if (input.bf10 >= 3) {
      tierLabel = 'Hunch Gap Spotted';
      tierTone = 'teal';
    } else if (input.bf10 <= 1 / 3) {
      tierLabel = 'Everyday Chance';
      tierTone = 'sky';
    } else {
      tierLabel = 'Undecided';
      tierTone = 'slate';
    }
  } else if (input.hasLiveSignal && input.cleanBeats < input.warmupTarget && !input.signalNoisy) {
    tierLabel = 'Warming Up';
    tierTone = 'amber';
  } else if (input.phase === 'COMPLETE') {
    tierLabel = 'Session Unsealed';
    tierTone = 'teal';
  }

  let shiftDisplay = 'Waiting for rounds';
  let shiftSub = 'Needs 2+ calm & 2+ startling pictures';
  if (input.hideResults) {
    shiftDisplay = 'Sealed until finish';
    shiftSub = 'Unlocks after all planned pictures';
  } else if (input.canCompareGroups && input.diffBpm !== null && Number.isFinite(input.diffBpm)) {
    shiftDisplay = `${signed(input.diffBpm, 2)} beats/min`;
    shiftSub = 'Before startling vs calm pictures';
  }

  let chanceDisplay = `${input.totalClean} of 10 clean`;
  let chanceSub = 'Finish 10 clean pictures (5 each) to check';
  if (input.hideResults) {
    chanceDisplay = 'Locked for fairness';
    chanceSub = 'Prevents peeking mid-session';
  } else if (input.inferentialReady && input.bf10 !== null) {
    chanceDisplay = evidenceInWords(input.bf10, 'a hunch');
    chanceSub = 'How far your clean pictures tip the scale';
  }

  return {
    dialPct,
    dialCaption,
    cleanCoveragePct,
    roundsProgressPct,
    tierLabel,
    tierTone,
    shiftDisplay,
    shiftSub,
    chanceDisplay,
    chanceSub
  };
}

export function buildPreStimulusIntuitiveCoaching(
  input: PreStimulusCoachingInput
): PreStimulusLiveCoaching {
  if (input.status === 'NO_RANDOM') {
    return {
      text: 'This browser has no true random source, so a fair draw is not possible here. Open the app in another browser.',
      tone: 'neutral'
    };
  }
  if (input.status === 'NO_SIGNAL' && !input.isRunning) {
    return {
      text: 'Connect your heart sensor or start demo mode first. This game uses live beat-to-beat timing.',
      tone: 'neutral'
    };
  }
  if (input.status === 'STALE' && !input.isRunning) {
    return {
      text: 'Your heartbeat stream paused briefly. Check strap contact before starting a round.',
      tone: 'amber'
    };
  }
  if (input.status === 'NOISY_SQI') {
    return {
      text: 'Signal feels jumpy right now. Sit still briefly so every waiting window stays fair.',
      tone: 'amber'
    };
  }
  if (input.status === 'WARMING_UP' && !input.isRunning) {
    return {
      text: `Collecting ${input.warmupTarget} steady heartbeats before unlocking Start (${input.cleanBeats} of ${input.warmupTarget}).`,
      tone: 'sky'
    };
  }
  if (input.phase === 'ANTICIPATION') {
    return {
      text: 'Stay relaxed and still. The next picture is chosen by a fair coin flip the instant it appears.',
      tone: 'amber'
    };
  }
  if (input.isRunning) {
    return {
      text: `Round ${input.currentTrialIdx + 1} of ${input.plannedTrials}. Breathe normally while gaps between pictures vary naturally.`,
      tone: 'sky'
    };
  }
  if (input.phase === 'COMPLETE' && !input.hideResults) {
    return {
      text: 'All rounds complete and unsealed. Compare your heart curve in the 5-second waiting window before each picture.',
      tone: 'teal'
    };
  }
  if (input.inferentialReady && input.bf10 !== null && !input.hideResults) {
    const words = evidenceInWords(input.bf10, 'a hunch');
    if (input.bf10 >= 3) {
      return {
        text: `Your heart shifted differently before startling and calm scenes: ${words}. More sessions will firm it up.`,
        tone: 'teal'
      };
    }
    return input.bf10 <= 1 / 3
      ? { text: `So far your heart does the same before calm and startling scenes: ${words}.`, tone: 'sky' }
      : { text: 'The scale has not tipped either way yet. More pictures will settle it.', tone: 'slate' };
  }
  if (input.totalClean > 0 && !input.inferentialReady) {
    return {
      text: `${input.totalClean} clean pictures so far. Finish at least 10 (5 of each kind) before checking fair-chance odds.`,
      tone: 'slate'
    };
  }
  return {
    text: `Each round: rest, wait 5 seconds, then see a calm or startling scene chosen at random.${input.sealed ? ' Results stay sealed until finish.' : ''}`,
    tone: 'slate'
  };
}

export interface PreStimulusDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: PreStimulusCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawPreStimulusReadinessDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: PreStimulusDialDrawOptions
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
      : opts.tierTone === 'amber'
        ? opts.isDarkMode ? '#fbbf24' : '#d97706'
        : opts.tierTone === 'sky'
          ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.6) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`;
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

export interface EvidenceCurveOptions {
  /** Pooled z after each session; null while there were too few rounds */
  curve: readonly (number | null)[];
  isDarkMode: boolean;
  labels: { above: string; below: string; band: string };
}

/** Result after each session, drawn against the band pure chance stays inside 95% of the time. */
export function drawEvidenceCurve(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  { curve, isDarkMode, labels }: EvidenceCurveOptions
): void {
  ctx.clearRect(0, 0, width, height);
  const pad = 12;
  const yMax = Math.max(3, ...curve.map(z => Math.abs(z ?? 0) * 1.15));
  const yOf = (z: number) => height / 2 - (z / yMax) * (height / 2 - pad);
  const xOf = (i: number) =>
    curve.length === 1 ? width / 2 : pad + (i / (curve.length - 1)) * (width - pad * 2);

  ctx.fillStyle = isDarkMode ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.07)';
  ctx.fillRect(0, yOf(1.96), width, yOf(-1.96) - yOf(1.96));
  ctx.strokeStyle = isDarkMode ? 'rgba(148, 163, 184, 0.38)' : 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, yOf(0));
  ctx.lineTo(width, yOf(0));
  ctx.stroke();

  const accent = isDarkMode ? '#2dd4bf' : '#0d9488';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let started = false;
  let lastX = 0;
  let lastY = 0;
  curve.forEach((z, i) => {
    if (z === null) return;
    lastX = xOf(i);
    lastY = yOf(z);
    if (started) ctx.lineTo(lastX, lastY);
    else ctx.moveTo(lastX, lastY);
    started = true;
  });
  ctx.stroke();
  if (started) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(labels.above, 8, 12);
  ctx.fillText(labels.below, 8, height - 5);
  ctx.textAlign = 'right';
  ctx.fillText(labels.band, width - 8, height - 5);
}
