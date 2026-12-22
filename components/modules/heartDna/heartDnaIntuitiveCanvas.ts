/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Harmonic Braid (`heart_dna`).
 *
 * Strictly zero DOM/React/Three dependencies so unit tests run directly under Node.
 */

export type HeartDnaIntuitiveStageMode = '3d' | 'echoes' | 'repeats' | 'trend';

export type HeartDnaCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface HeartDnaLiveCoaching {
  text: string;
  tone: HeartDnaCoachingTone;
}

export interface HeartDnaIntuitiveSummaryInput {
  isReady: boolean;
  readinessState: 'WAITING' | 'WARMUP' | 'STALE' | 'SQI_GATED' | 'READY';
  warmupPct: number;
  sqiGated: boolean;
  dominantMode: 'CALIBRATING' | 'PHI_CASCADE' | 'INTEGER_HARMONIC' | 'MAYER_LOCK' | 'INCOHERENT';
  conformationalCouplingIndex: number;
  integerHarmonicLock: number;
  phiCascadeLock: number;
  fundamentalHz: number;
  peakQuefrency: number;
  surrogateSignificant: boolean;
  streakSec: number;
  bestCoupling: number;
  isRealHardware: boolean;
}

export interface HeartDnaIntuitiveSummary {
  ready: boolean;
  braidHarmonyPct: number | null;
  evenEchoesPct: number;
  goldenEchoesPct: number;
  tierLabel: string;
  tierTone: HeartDnaCoachingTone;
  paceDisplay: string;
  paceSub: string;
  chanceDisplay: string;
  chanceSub: string;
}

export interface HeartDnaCoachingInput {
  readinessState: 'WAITING' | 'WARMUP' | 'STALE' | 'SQI_GATED' | 'READY';
  warmupPct: number;
  sqiGated: boolean;
  sqiReason: 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT';
  fundamentalHz: number;
  surrogateSignificant: boolean;
  pacerActive: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export function computeHeartDnaIntuitiveSummary(
  input: HeartDnaIntuitiveSummaryInput
): HeartDnaIntuitiveSummary {
  const ready = input.isReady && !input.sqiGated;

  const evenEchoesPct = ready ? clamp(Math.round(input.integerHarmonicLock), 0, 100) : 0;
  const goldenEchoesPct = ready ? clamp(Math.round(input.phiCascadeLock), 0, 100) : 0;
  const braidHarmonyPct = ready
    ? clamp(Math.round(input.conformationalCouplingIndex), 0, 100)
    : null;

  let tierLabel = 'Listening';
  let tierTone: HeartDnaCoachingTone = 'slate';
  if (!ready) {
    if (input.readinessState === 'WARMUP') {
      tierLabel = 'Warming Up';
      tierTone = 'sky';
    } else if (input.sqiGated || input.readinessState === 'SQI_GATED') {
      tierLabel = 'Settling Motion';
      tierTone = 'amber';
    } else {
      tierLabel = 'Listening';
      tierTone = 'slate';
    }
  } else if (input.dominantMode === 'PHI_CASCADE') {
    tierLabel = 'Golden Harmony';
    tierTone = 'amber';
  } else if (input.dominantMode === 'INTEGER_HARMONIC') {
    tierLabel = 'Clean Overtones';
    tierTone = 'sky';
  } else if (
    input.dominantMode === 'MAYER_LOCK' ||
    (braidHarmonyPct !== null && braidHarmonyPct >= 70)
  ) {
    tierLabel = '10s Sweet Spot';
    tierTone = 'teal';
  } else {
    tierLabel = 'Rhythm Settling';
    tierTone = 'sky';
  }

  const paceBpm = ready && input.fundamentalHz > 0 ? input.fundamentalHz * 60 : 0;
  const repeatSec =
    input.peakQuefrency > 0
      ? input.peakQuefrency
      : input.fundamentalHz > 0
        ? 1 / input.fundamentalHz
        : 0;

  const paceDisplay = paceBpm > 0 ? `${paceBpm.toFixed(1)} /min` : '--';
  const paceSub = !ready
    ? input.readinessState === 'WARMUP'
      ? `Warming up (${Math.round(input.warmupPct)}%)`
      : 'Connect strap or start demo mode'
    : paceBpm >= 5 && paceBpm <= 7
      ? `Inside 5 to 7/min calm zone · Repeats every ${repeatSec.toFixed(1)}s`
      : repeatSec > 0
        ? `Gentle cue toward 6/min · Repeats every ${repeatSec.toFixed(1)}s`
        : 'Gentle cue toward 6 breaths per minute';

  const chanceDisplay = !ready
    ? 'Waiting'
    : input.surrogateSignificant
      ? 'Clears Chance'
      : braidHarmonyPct !== null && braidHarmonyPct >= 60
        ? 'Building Echoes'
        : 'Everyday Pattern';

  const chanceSub =
    !ready
      ? 'Steady heartbeats light up the 22 braid rungs'
      : input.streakSec > 0
        ? `Steady streak ${fmtDuration(input.streakSec)} · ${input.surrogateSignificant ? 'Above random baseline' : 'Tracking live echoes'}`
        : input.isRealHardware && input.bestCoupling > 0
          ? `Best harmony ${Math.round(input.bestCoupling)}% · Above random check active`
          : input.surrogateSignificant
            ? 'Rises above 199 random ratio checks'
            : 'Checked against 199 random ratios';

  return {
    ready,
    braidHarmonyPct,
    evenEchoesPct,
    goldenEchoesPct,
    tierLabel,
    tierTone,
    paceDisplay,
    paceSub,
    chanceDisplay,
    chanceSub
  };
}

export function buildHeartDnaIntuitiveCoaching(
  input: HeartDnaCoachingInput
): HeartDnaLiveCoaching {
  if (input.sqiGated || input.readinessState === 'SQI_GATED') {
    return {
      text:
        input.sqiReason === 'EPOCH_REJECTED'
          ? 'Strap signal had a brief bump -- sit softly still while the rhythm braid settles cleanly.'
          : 'Signal noise detected -- stay still briefly and check strap moisture while the echoes clear.',
      tone: 'amber'
    };
  }
  if (input.readinessState === 'WAITING') {
    return {
      text: 'Connect your heart strap or start demo mode to watch repeating heartbeat echoes light up the 3D braid.',
      tone: 'neutral'
    };
  }
  if (input.readinessState === 'STALE') {
    return {
      text: 'Heartbeat updates paused -- check your chest strap connection to resume the live braid.',
      tone: 'amber'
    };
  }
  if (input.readinessState === 'WARMUP') {
    return {
      text: `Warming up (${Math.round(input.warmupPct)}%) -- breathe calmly near 6 breaths per minute as your first rhythm echoes gather.`,
      tone: 'sky'
    };
  }
  if (input.fundamentalHz > 0.12) {
    return {
      text: input.pacerActive
        ? 'Follow the 6/min guide gently to draw the bright main rung down into the calm sweet spot.'
        : 'Slow your breathing slightly toward 6 breaths per minute (about 4 s in, 6 s out) to sharpen the main rhythm.',
      tone: 'sky'
    };
  }
  if (input.fundamentalHz > 0 && input.fundamentalHz < 0.08) {
    return {
      text: 'Your rhythm is slightly slower than the 10-second sweet spot -- breathe a touch lighter and easier.',
      tone: 'sky'
    };
  }
  if (input.surrogateSignificant) {
    return {
      text: 'Golden echo rungs currently rise above the random baseline -- keep breathing smooth and effortless.',
      tone: 'amber'
    };
  }
  return {
    text: 'Steady rhythm near 6 breaths per minute -- even and golden echo rungs brighten as your heartbeat settles.',
    tone: 'teal'
  };
}

export interface HeartDnaDialDrawOptions {
  pct: number | null;
  tierTone: HeartDnaCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawHeartDnaDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: HeartDnaDialDrawOptions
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

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.9) : 0;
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
    opts.pct !== null ? 'BRAID HARMONY' : 'HARMONIC BRAID',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.62)
  );
}
