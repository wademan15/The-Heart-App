/**
 * Pure scoring, plain-language coaching, and 60 fps ring-dial renderer for the
 * Intuitive Bento view of Voice Mirror (`sonic`).
 *
 * Strictly zero DOM/React dependencies so scoring math and coaching branches
 * run directly under `node --experimental-strip-types --test`.
 */
import type { HumRecord } from '../../../services/voicePitch.ts';

export type SonicIntuitiveStageMode = 'trail' | 'wave';

export type SonicCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface SonicLiveCoaching {
  text: string;
  tone: SonicCoachingTone;
}

export interface SonicIntuitiveSummaryInput {
  isMicActive: boolean;
  micWarmingUp: boolean;
  clipping: boolean;
  gated: boolean;
  voiced: boolean;
  f0: number;
  cents: number | null;
  targetHz: number;
  liveSteadiness: number | null;
  pertReady: boolean;
  hnr: number;
  holdSec: number;
  locked: boolean;
  lastHum?: HumRecord;
  cardiacConnected: boolean;
  cardiacSimulating: boolean;
  cardiacBlocked: boolean;
  cardiacSyncReady: boolean;
  cardiacSyncPct?: number | null;
}

export interface SonicIntuitiveSummary {
  activeHum: boolean;
  humCalmPct: number | null;
  onNoteFocusPct: number;
  toneSmoothnessPct: number;
  tierLabel: string;
  tierTone: SonicCoachingTone;
  humPitchDisplay: string;
  humPitchSub: string;
  heartSyncDisplay: string;
  heartSyncSub: string;
}

export interface SonicCoachingInput {
  isMicActive: boolean;
  micError: string | null;
  audioNotice: string | null;
  micWarmingUp: boolean;
  clipping: boolean;
  gated: boolean;
  voiced: boolean;
  f0: number;
  cents: number | null;
  targetHz: number;
  pertReady: boolean;
  hnr: number;
  locked: boolean;
  holdSec: number;
  isHumPlaying: boolean;
  headphones: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const smoothWordPlain = (hnr: number): string =>
  hnr >= 20 ? 'very smooth' : hnr >= 12 ? 'smooth' : hnr >= 7 ? 'a bit breathy' : 'breathy';

const pitchWordPlain = (cents: number | null): string => {
  if (cents === null) return 'waiting for a gentle hum';
  if (Math.abs(cents) <= 25) return 'right on target';
  if (Math.abs(cents) <= 100) return cents > 0 ? 'a little high' : 'a little low';
  return cents > 0 ? 'above target' : 'below target';
};

export function computeSonicIntuitiveSummary(
  input: SonicIntuitiveSummaryInput
): SonicIntuitiveSummary {
  const activeHum =
    input.isMicActive &&
    !input.micWarmingUp &&
    !input.clipping &&
    !input.gated &&
    (input.voiced || input.liveSteadiness !== null);

  const steadyScore =
    input.liveSteadiness !== null
      ? clamp(input.liveSteadiness, 0, 100)
      : input.cents !== null
        ? clamp(100 - Math.abs(input.cents) * 0.9, 0, 100)
        : 0;

  const smoothScore = input.pertReady
    ? clamp(Math.round(((input.hnr - 4) / 18) * 100), 0, 100)
    : Math.round(steadyScore);

  const onNoteFocusPct =
    input.voiced && input.cents !== null
      ? clamp(Math.round(100 - (Math.abs(input.cents) / 100) * 100), 0, 100)
      : activeHum
        ? Math.round(steadyScore)
        : input.lastHum
          ? clamp(Math.round(input.lastHum.lockFraction * 100), 0, 100)
          : 0;

  const toneSmoothnessPct = activeHum
    ? smoothScore
    : input.lastHum
      ? clamp(Math.round(((input.lastHum.hnr - 4) / 18) * 100), 0, 100)
      : 0;

  const humCalmPct = activeHum
    ? clamp(Math.round(0.65 * steadyScore + 0.35 * smoothScore), 0, 100)
    : input.lastHum
      ? clamp(Math.round(input.lastHum.steadiness), 0, 100)
      : null;

  let tierLabel = 'Ready to Hum';
  let tierTone: SonicCoachingTone = 'slate';
  if (humCalmPct !== null) {
    if (humCalmPct >= 75) {
      tierLabel = 'Steady & Smooth';
      tierTone = 'teal';
    } else if (humCalmPct >= 48) {
      tierLabel = 'Settling In';
      tierTone = 'sky';
    } else {
      tierLabel = 'Wobbly / Breathy';
      tierTone = 'amber';
    }
  }

  const humPitchDisplay =
    input.isMicActive && input.voiced && input.f0 > 0
      ? `${Math.round(input.f0)} Hz`
      : input.lastHum
        ? `${Math.round(input.lastHum.meanF0)} Hz`
        : `${input.targetHz} Hz`;

  const humPitchSub =
    input.isMicActive && input.voiced && input.f0 > 0
      ? input.locked
        ? `Right on target · Held ${input.holdSec.toFixed(1)} sec`
        : `${pitchWordPlain(input.cents)} · Held ${input.holdSec.toFixed(1)} sec`
      : input.lastHum
        ? `Last hum · ${input.lastHum.durationSec.toFixed(1)} sec`
        : 'Target note ready to hum';

  let heartSyncDisplay = 'Smooth tone · Mic-only';
  let heartSyncSub = 'Connect a chest strap to pair heart rhythm';
  if (input.cardiacBlocked) {
    heartSyncDisplay = 'Paused';
    heartSyncSub = 'Waiting for clearer chest-strap contact';
  } else if (input.cardiacConnected || input.cardiacSimulating) {
    if (input.cardiacSyncReady && input.cardiacSyncPct !== null && input.cardiacSyncPct !== undefined) {
      const pct = clamp(Math.round(input.cardiacSyncPct), 0, 100);
      heartSyncDisplay = `${pct}% in step`;
      heartSyncSub = input.cardiacSimulating
        ? 'Demo heartbeat paired with voice'
        : 'Heart rhythm moving with your hum';
    } else if (input.isMicActive && input.voiced) {
      heartSyncDisplay = 'Listening...';
      heartSyncSub = 'Gathering a few steady heartbeats';
    } else {
      heartSyncDisplay = 'Ready';
      heartSyncSub = 'Hum on an out-breath to check sync';
    }
  }

  return {
    activeHum,
    humCalmPct,
    onNoteFocusPct,
    toneSmoothnessPct,
    tierLabel,
    tierTone,
    humPitchDisplay,
    humPitchSub,
    heartSyncDisplay,
    heartSyncSub
  };
}

export function buildSonicIntuitiveCoaching(input: SonicCoachingInput): SonicLiveCoaching {
  if (input.micError) {
    return { text: input.micError, tone: 'rose' };
  }
  if (input.audioNotice) {
    return { text: input.audioNotice, tone: 'amber' };
  }
  if (!input.isMicActive) {
    return {
      text: `Tap Start Microphone, breathe in gently, then hum softly on a long out-breath toward ${input.targetHz} Hz.`,
      tone: 'neutral'
    };
  }
  if (input.micWarmingUp) {
    return {
      text: 'Warming up the microphone for a split second...',
      tone: 'sky'
    };
  }
  if (input.clipping) {
    return {
      text: 'Voice is a bit loud for the mic -- step back slightly or hum softer for a clear reading.',
      tone: 'rose'
    };
  }
  if (input.gated) {
    return {
      text: 'Listen to the reference note -- hum it back softly as it fades.',
      tone: 'amber'
    };
  }
  if (!input.voiced) {
    if (input.isHumPlaying && input.headphones) {
      return {
        text: `Reference note ${input.targetHz} Hz is playing in headphones. Hum softly along whenever ready.`,
        tone: 'teal'
      };
    }
    return {
      text: 'Ready when you are. Breathe in gently, then hum a relaxed "mmm" on a long out-breath.',
      tone: 'slate'
    };
  }
  const smoothPart = input.pertReady ? ` -- your hum sounds ${smoothWordPlain(input.hnr)}` : '';
  const holdPart = input.locked ? `. Holding steady for ${input.holdSec.toFixed(0)} s.` : '.';
  return {
    text: `${Math.round(input.f0)} Hz, ${pitchWordPlain(input.cents)}${smoothPart}${holdPart}`,
    tone: input.locked || (input.cents !== null && Math.abs(input.cents) <= 25) ? 'teal' : 'sky'
  };
}

export interface SonicDialDrawOptions {
  pct: number | null;
  tierLabel: string;
  tierTone: SonicCoachingTone;
  targetHz: number;
  activeHum: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawSonicSteadinessDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: SonicDialDrawOptions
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

  const pulse = opts.activeHum ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 2.2) : 0;
  if (opts.activeHum) {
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

  // Background track
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  // Active arc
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

  // Inner faint halo ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius - trackWidth * 1.15, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Main value
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.50)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : 'Ready', cx, cy - radius * 0.12);

  // Subtitle
  ctx.fillStyle = opts.isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(9, Math.round(radius * 0.13))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('HUM STEADINESS', cx, cy + radius * 0.20);

  // Tier line
  ctx.fillStyle = accentColor;
  ctx.font = `600 ${Math.max(10, Math.round(radius * 0.14))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(opts.pct !== null ? opts.tierLabel : `${opts.targetHz} Hz Target`, cx, cy + radius * 0.42);
}
