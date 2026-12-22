/**
 * Pure scoring, blind-safe plain-language coaching, and LM-007 2-line ring-dial
 * renderer for the Intuitive Bento view of Heartbeat Sense (`interoception_lab`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type InteroIntuitiveStageMode = 'ring' | 'trend';
export type InteroCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface InteroLiveCoaching {
  text: string;
  tone: InteroCoachingTone;
}

export interface InteroIntuitiveSummaryInput {
  tab: 'SCHANDRY' | 'WHITEHEAD';
  isBlinded: boolean;
  hasLiveSignal: boolean;
  isLiveWarm: boolean;
  countMeanAccPct: number | null;
  countRuns: number;
  syncAccPct: number | null;
  syncRuns: number;
  lastCountTrial: {
    countedBeats: number;
    actualBeats: number;
    accuracy: number;
    biasBeats: number;
    durationSec: number;
  } | null;
  lastSyncTrial: {
    condition: 'SYNC_200' | 'DELAY_500';
    correct: boolean;
  } | null;
  exhaleSchAcc: number | null;
  inhaleSchAcc: number | null;
  exhaleWhAcc: number | null;
  inhaleWhAcc: number | null;
  coherenceScore: number;
}

export interface InteroIntuitiveSummary {
  innerSensePct: number | null;
  countPct: number;
  syncPct: number;
  tierLabel: string;
  tierTone: InteroCoachingTone;
  dialCaption: string;
  latestDisplay: string;
  latestSub: string;
  boostDisplay: string;
  boostSub: string;
}

export interface InteroCoachingInput {
  tab: 'SCHANDRY' | 'WHITEHEAD';
  schandryPhase: 'IDLE' | 'PREP' | 'COUNTING' | 'INPUT';
  whPhase: 'IDLE' | 'LISTENING' | 'JUDGING';
  whTonesPlayed: number;
  waitingExhaleGate: boolean;
  hasLiveSignal: boolean;
  sqiDegraded: boolean;
  isMasterMuted: boolean;
  whiteheadTimingValid: boolean;
  lastCountTrial: {
    countedBeats: number;
    actualBeats: number;
    accuracy: number;
  } | null;
  lastSyncTrial: {
    condition: 'SYNC_200' | 'DELAY_500';
    correct: boolean;
  } | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeInteroIntuitiveSummary(
  input: InteroIntuitiveSummaryInput
): InteroIntuitiveSummary {
  const cPct = input.countMeanAccPct !== null ? clamp(Math.round(input.countMeanAccPct), 0, 100) : null;
  const sPct = input.syncAccPct !== null ? clamp(Math.round(input.syncAccPct), 0, 100) : null;

  // Derived strictly from completed trials and masked to null during blind rounds (LM-007)
  const rawInnerPct =
    cPct !== null && sPct !== null
      ? Math.round(input.tab === 'SCHANDRY' ? 0.65 * cPct + 0.35 * sPct : 0.65 * sPct + 0.35 * cPct)
      : input.tab === 'SCHANDRY'
        ? cPct ?? sPct
        : sPct ?? cPct;
  const innerSensePct = input.isBlinded ? null : rawInnerPct;

  let tierLabel = 'Ready to Feel';
  let tierTone: InteroCoachingTone = 'slate';
  if (input.isBlinded) {
    tierLabel = 'Blind Round';
    tierTone = 'rose';
  } else if (innerSensePct !== null) {
    if (innerSensePct >= 75) {
      tierLabel = 'Strong Sense';
      tierTone = 'teal';
    } else if (innerSensePct >= 52) {
      tierLabel = 'Building Feel';
      tierTone = 'sky';
    } else {
      tierLabel = 'Early Practice';
      tierTone = 'amber';
    }
  }

  const dialCaption = input.isBlinded
    ? 'BLIND ROUND'
    : innerSensePct === null
      ? 'INNER PULSE'
      : input.tab === 'SCHANDRY'
        ? 'PULSE ACCURACY'
        : 'SYNC SCORE';

  let latestDisplay = 'Ready';
  let latestSub = input.tab === 'SCHANDRY' ? 'Run a silent beat count' : 'Try the 8-beep listening test';

  if (input.isBlinded) {
    latestDisplay = 'Hidden';
    latestSub = 'Listening quietly during blind round';
  } else if (input.tab === 'SCHANDRY' && input.lastCountTrial) {
    const t = input.lastCountTrial;
    const pct = Math.round(t.accuracy * 100);
    const biasText =
      t.biasBeats === 0
        ? 'exact match'
        : t.biasBeats < 0
          ? `under by ${Math.abs(t.biasBeats)}`
          : `over by ${t.biasBeats}`;
    latestDisplay = `${t.countedBeats} of ${t.actualBeats} beats`;
    latestSub = `${pct}% match · ${biasText}`;
  } else if (input.tab === 'WHITEHEAD' && input.lastSyncTrial) {
    const kind = input.lastSyncTrial.condition === 'SYNC_200' ? 'In-Sync' : 'Delayed';
    latestDisplay = input.lastSyncTrial.correct ? 'Spot On' : 'Missed';
    latestSub = `Those 8 beeps were ${kind}`;
  } else if (input.tab === 'SCHANDRY' && input.countRuns > 0 && cPct !== null) {
    latestDisplay = `${cPct}% avg`;
    latestSub = `Across ${input.countRuns} beat-count round${input.countRuns === 1 ? '' : 's'}`;
  } else if (input.tab === 'WHITEHEAD' && input.syncRuns > 0 && sPct !== null) {
    latestDisplay = `${sPct}% avg`;
    latestSub = `Across ${input.syncRuns} listening round${input.syncRuns === 1 ? '' : 's'}`;
  }

  let boostDisplay = input.isLiveWarm ? `${Math.round(clamp(input.coherenceScore, 0, 100))}% calm` : 'Waiting';
  let boostSub = input.hasLiveSignal
    ? 'Quieter body makes each beat clearer'
    : 'Connect your chest strap or demo mode';

  if (input.isBlinded) {
    boostDisplay = 'Hidden';
    boostSub = 'Reveals once this round is scored';
  } else if (input.tab === 'SCHANDRY' && input.exhaleSchAcc !== null && input.inhaleSchAcc !== null) {
    boostDisplay = `${input.exhaleSchAcc}% vs ${input.inhaleSchAcc}%`;
    boostSub = 'Out-breath vs in-breath clarity';
  } else if (input.tab === 'WHITEHEAD' && input.exhaleWhAcc !== null && input.inhaleWhAcc !== null) {
    boostDisplay = `${input.exhaleWhAcc}% vs ${input.inhaleWhAcc}%`;
    boostSub = 'Out-breath vs in-breath sync calls';
  }

  return {
    innerSensePct,
    countPct: cPct ?? 0,
    syncPct: sPct ?? 0,
    tierLabel,
    tierTone,
    dialCaption,
    latestDisplay,
    latestSub,
    boostDisplay,
    boostSub
  };
}

export function buildInteroIntuitiveCoaching(input: InteroCoachingInput): InteroLiveCoaching {
  if (input.tab === 'SCHANDRY') {
    if (input.schandryPhase === 'PREP') {
      return {
        text: input.waitingExhaleGate
          ? 'Waiting gently for your next out-breath before starting the silent count.'
          : 'Close your eyes and rest your attention inside your chest. Heart rate stays hidden.',
        tone: 'amber'
      };
    }
    if (input.schandryPhase === 'COUNTING') {
      return {
        text: 'Count every heartbeat you feel inside your chest. Heart rate and timer stay hidden.',
        tone: 'rose'
      };
    }
    if (input.schandryPhase === 'INPUT') {
      return {
        text: 'Enter how many heartbeats you felt above and tap Check Score to reveal the match.',
        tone: 'teal'
      };
    }
  }

  if (input.tab === 'WHITEHEAD') {
    if (input.whPhase === 'LISTENING') {
      return {
        text: input.waitingExhaleGate
          ? `Waiting for your next out-breath (beep ${input.whTonesPlayed} of 8).`
          : `Listen quietly with eyes closed (beep ${input.whTonesPlayed} of 8).`,
        tone: 'amber'
      };
    }
    if (input.whPhase === 'JUDGING') {
      return {
        text: 'Were those 8 beeps in sync with your pulse (S) or delayed in the quiet pause (D)?',
        tone: 'sky'
      };
    }
    if (!input.whiteheadTimingValid) {
      return {
        text: 'Sync or Delayed needs a Polar H10 chest strap or demo mode. Silent Count works with any timing strap.',
        tone: 'amber'
      };
    }
    if (input.isMasterMuted) {
      return {
        text: 'App sound is muted. Unmute top-bar audio to hear the 8 heartbeat test beeps.',
        tone: 'amber'
      };
    }
  }

  if (input.sqiDegraded && input.hasLiveSignal) {
    return {
      text: 'Strap signal feels jumpy right now. Sit still briefly before starting your next round.',
      tone: 'amber'
    };
  }
  if (!input.hasLiveSignal) {
    return {
      text: 'Connect your heart sensor or start demo mode to practice feeling your own heartbeat.',
      tone: 'neutral'
    };
  }
  if (input.tab === 'SCHANDRY' && input.lastCountTrial) {
    return {
      text: `You felt ${input.lastCountTrial.countedBeats} of ${input.lastCountTrial.actualBeats} real heartbeats (${Math.round(input.lastCountTrial.accuracy * 100)}% match). Soft out-breaths make each beat clearer.`,
      tone: input.lastCountTrial.accuracy >= 0.75 ? 'teal' : 'sky'
    };
  }
  if (input.tab === 'WHITEHEAD' && input.lastSyncTrial) {
    const kind = input.lastSyncTrial.condition === 'SYNC_200' ? 'in sync with your pulse' : 'delayed in the quiet pause';
    return {
      text: input.lastSyncTrial.correct
        ? `Spot on. Those 8 beeps were ${kind}.`
        : `Good try. Those 8 beeps were actually ${kind}.`,
      tone: input.lastSyncTrial.correct ? 'teal' : 'amber'
    };
  }
  if (input.tab === 'WHITEHEAD') {
    return {
      text: 'Use wired headphones or built-in speakers so the 8 heartbeat beeps land with crisp timing.',
      tone: 'slate'
    };
  }
  return {
    text: 'Keep your hands off your wrist and neck. Gentle out-breaths relax your chest so each beat feels clearer.',
    tone: 'slate'
  };
}

export interface InteroDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: InteroCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawInteroSenseDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: InteroDialDrawOptions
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
      : opts.tierTone === 'rose'
        ? opts.isDarkMode ? '#fb7185' : '#e11d48'
        : opts.tierTone === 'sky'
          ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
          : opts.tierTone === 'amber'
            ? opts.isDarkMode ? '#fbbf24' : '#d97706'
            : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.45) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'rose'
        ? `rgba(251, 113, 133, ${(0.08 + pulse * 0.10).toFixed(3)})`
        : `rgba(45, 212, 191, ${(0.08 + pulse * 0.08).toFixed(3)})`;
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
