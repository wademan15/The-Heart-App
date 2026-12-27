/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Two-Heart Sync (`dyadic_sync`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type TwoHeartStageView = 'waves' | 'field3d' | 'compass';
export type TwoHeartCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface TwoHeartLiveCoaching {
  text: string;
  tone: TwoHeartCoachingTone;
}

export interface TwoHeartSyncSummaryInput {
  isLiveReady: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  overlapSec: number;
  warmupPct: number;
  warmupRemainingSec: number;
  plv: number;
  crossCoherence: number;
  antiPhase: boolean;
  leadLagSec: number;
  state: 'CALIBRATING' | 'DEEP_SYNC' | 'ENTRAINING' | 'PARTIAL' | 'INDEPENDENT' | 'ANTI_PHASE';
  youBpm: number;
  partnerBpm: number;
  curDeepStreakSec: number;
  bestDeepStreakSec: number;
  isRealHardwareDyad: boolean;
  /** False while two far-apart devices have not matched their clocks yet. */
  delayKnown?: boolean;
  partnerSource: 'SIM_COUPLED' | 'BLE_HRM_B' | 'REMOTE_PEER';
}

export interface TwoHeartSyncIntuitiveSummary {
  togetherSyncPct: number | null;
  plvPct: number;
  rhythmMatchPct: number;
  tierLabel: string;
  tierTone: TwoHeartCoachingTone;
  dialCaption: string;
  leadDisplay: string;
  leadSub: string;
  ratesDisplay: string;
  ratesSub: string;
}

export interface TwoHeartCoachingInput {
  readinessStatus: 'WAITING_A' | 'WAITING_B' | 'STALE_A' | 'STALE_B' | 'SKEW_EXCEEDED' | 'WARMING_UP' | 'READY';
  warmupRemainingSec: number;
  signalNoisy: boolean;
  state: 'CALIBRATING' | 'DEEP_SYNC' | 'ENTRAINING' | 'PARTIAL' | 'INDEPENDENT' | 'ANTI_PHASE';
  antiPhase: boolean;
  bleStatus: 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'LOST';
  partnerSource: 'SIM_COUPLED' | 'BLE_HRM_B' | 'REMOTE_PEER';
  dyadicContext: 'CO_BREATHING' | 'CONVERSATION' | 'NOVEL_TASK' | 'HIGH_SOCIAL_LOAD';
  /** True while both hearts swing at the running breathing guide's pace. */
  byGuide?: boolean;
}

export const IN_STEP_WITH_GUIDE =
  'The breathing guide is moving both hearts together. Pause it and see if they stay in step on their own.';

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const fmtMmSs = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function computeTwoHeartSyncIntuitiveSummary(
  input: TwoHeartSyncSummaryInput
): TwoHeartSyncIntuitiveSummary {
  const readyClean = input.isLiveReady && !input.signalNoisy && !input.isStale;
  const plvPct = readyClean ? clamp(Math.round(input.plv * 100), 0, 100) : 0;
  const rhythmMatchPct = readyClean ? clamp(Math.round(input.crossCoherence), 0, 100) : 0;
  const rawSyncPct = Math.round(0.55 * plvPct + 0.45 * rhythmMatchPct);

  const togetherSyncPct = readyClean
    ? input.antiPhase
      ? Math.min(48, rawSyncPct)
      : clamp(rawSyncPct, 0, 100)
    : input.overlapSec > 0 && !input.signalNoisy && !input.isStale
      ? clamp(Math.round(input.warmupPct), 0, 99)
      : null;

  let tierLabel = 'Ready to Pair';
  let tierTone: TwoHeartCoachingTone = 'slate';
  if (input.signalNoisy || input.isStale) {
    tierLabel = 'Signal Paused';
    tierTone = 'amber';
  } else if (readyClean) {
    if (input.state === 'DEEP_SYNC') {
      tierLabel = 'Hearts in Step';
      tierTone = 'teal';
    } else if (input.antiPhase || input.state === 'ANTI_PHASE') {
      tierLabel = 'Mirror Opposite';
      tierTone = 'amber';
    } else if (input.state === 'ENTRAINING' || input.state === 'PARTIAL') {
      tierLabel = 'Finding Rhythm';
      tierTone = 'sky';
    } else {
      tierLabel = 'Own Rhythms';
      tierTone = 'slate';
    }
  } else if (input.overlapSec > 0) {
    tierLabel = 'Warming Up';
    tierTone = 'sky';
  }

  const dialCaption = readyClean
    ? 'IN-STEP SCORE'
    : togetherSyncPct !== null
      ? 'WARMING UP'
      : 'TWO-HEART SYNC';

  let leadDisplay = 'Listening';
  let leadSub =
    input.warmupRemainingSec > 0
      ? `About ${input.warmupRemainingSec}s until first sync reading`
      : 'Waiting for both heart signals';

  if (readyClean) {
    if (input.antiPhase) {
      leadDisplay = 'Opposite Turns';
      leadSub = 'Rising while the other eases down';
    } else if (input.delayKnown === false) {
      leadDisplay = 'Measuring';
      leadSub = 'Measuring the delay between your two devices';
    } else if (Math.abs(input.leadLagSec) < 0.45) {
      leadDisplay = 'Right Together';
      leadSub = `Within ${Math.abs(input.leadLagSec).toFixed(1)}s · Moving in step`;
    } else if (input.leadLagSec > 0) {
      leadDisplay = 'You Lead';
      leadSub = `Partner follows by ${Math.abs(input.leadLagSec).toFixed(1)}s`;
    } else {
      leadDisplay = 'Partner Leads';
      leadSub = `You follow by ${Math.abs(input.leadLagSec).toFixed(1)}s`;
    }
  }

  const yBpm = input.youBpm > 0 ? String(Math.round(input.youBpm)) : '--';
  const pBpm = input.partnerBpm > 0 ? String(Math.round(input.partnerBpm)) : '--';
  const ratesDisplay = `${yBpm} & ${pBpm} bpm`;
  const ratesSub = input.isRealHardwareDyad
    ? `In-step streak ${fmtMmSs(input.curDeepStreakSec)} · Best ${fmtMmSs(input.bestDeepStreakSec)}`
    : input.partnerSource === 'SIM_COUPLED'
      ? `Demo partner · Streak ${fmtMmSs(input.curDeepStreakSec)}`
      : input.partnerSource === 'REMOTE_PEER'
        ? 'Two real sensors are needed to save bests'
        : 'Connect second strap to save bests';

  return {
    togetherSyncPct,
    plvPct,
    rhythmMatchPct,
    tierLabel,
    tierTone,
    dialCaption,
    leadDisplay,
    leadSub,
    ratesDisplay,
    ratesSub
  };
}

export function buildTwoHeartSyncIntuitiveCoaching(
  input: TwoHeartCoachingInput
): TwoHeartLiveCoaching {
  if (input.partnerSource === 'BLE_HRM_B' && input.bleStatus === 'RECONNECTING') {
    return {
      text: 'Partner strap dropped briefly. Trying to reconnect automatically while keeping your view paused.',
      tone: 'amber'
    };
  }
  if (input.partnerSource === 'BLE_HRM_B' && input.bleStatus === 'LOST') {
    return {
      text: 'Partner strap is out of reach. Reconnect the strap or switch to Demo Partner to keep practicing.',
      tone: 'amber'
    };
  }
  if (input.signalNoisy) {
    return {
      text: 'Heartbeat signal feels jumpy right now. Adjust chest straps and stay still briefly until beats settle.',
      tone: 'amber'
    };
  }
  if (input.readinessStatus === 'WAITING_A') {
    return {
      text: 'Connect your heart sensor or start demo mode so both rhythms can be compared.',
      tone: 'neutral'
    };
  }
  if (input.readinessStatus === 'WAITING_B' && input.partnerSource === 'REMOTE_PEER') {
    return {
      text: 'Your circle is open. Send the link, and their heartbeat appears here once they join.',
      tone: 'slate'
    };
  }
  if (input.readinessStatus === 'WAITING_B') {
    return {
      text: 'Waiting for your partner heartbeat signal. Connect a second strap or use Demo Partner.',
      tone: 'slate'
    };
  }
  if (input.readinessStatus === 'STALE_A' || input.readinessStatus === 'STALE_B' || input.readinessStatus === 'SKEW_EXCEEDED') {
    return {
      text: 'One heartbeat stream paused briefly. Readings resume as soon as both hearts send fresh beats.',
      tone: 'amber'
    };
  }
  if (input.readinessStatus === 'WARMING_UP') {
    return {
      text: `Listening to both hearts -- about ${input.warmupRemainingSec}s until your first sync reading.`,
      tone: 'sky'
    };
  }
  if (input.antiPhase) {
    return {
      text:
        input.dyadicContext === 'CONVERSATION'
          ? 'Your waves are moving opposite -- completely normal when taking turns speaking and listening.'
          : 'Your heart waves are moving opposite. Start an exhale together with Breathe Together to line them up.',
      tone: 'amber'
    };
  }
  if (input.state === 'DEEP_SYNC' && input.byGuide) return { text: IN_STEP_WITH_GUIDE, tone: 'teal' };
  if (input.state === 'DEEP_SYNC') {
    return {
      text: 'Both heart rhythms are rising and falling in step. Keep your shared out-breath soft and unhurried.',
      tone: 'teal'
    };
  }
  if (input.state === 'ENTRAINING' || input.state === 'PARTIAL') {
    return {
      text: 'Your rhythms are drifting closer together. Match the slow breathing guide to deepen the link.',
      tone: 'sky'
    };
  }
  return {
    text: 'Both hearts are following their own rhythms right now. Tap Breathe Together to move into step.',
    tone: 'slate'
  };
}

export interface TwoHeartDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: TwoHeartCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawTwoHeartSyncDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TwoHeartDialDrawOptions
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

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.45) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(45, 212, 191, ${(0.08 + pulse * 0.10).toFixed(3)})`;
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
