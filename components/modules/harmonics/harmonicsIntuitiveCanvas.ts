/**
 * Pure friendly scale labels, 0-100% Harmony Sweetness scoring (preserving the
 * silent flat-RR sympathetic rigidity paradox guard), plain-language coaching,
 * and 60 fps ring-dial renderer for Heart Music (`harmonics`).
 *
 * Strictly zero DOM/React dependencies so unit tests execute directly under
 * `node --experimental-strip-types --test`.
 */
import {
  HARMONICS_LOCK_CENTS,
  HARMONICS_RECENT_BEATS,
  type BeatClassification,
  type HarmonicSessionStats,
  type HarmonicsOperationalState,
  type HarmonicsPersonalRecords,
  type HarmonicsProvenance
} from '../../../services/harmonicsDsp.ts';
import type { TuningSystem } from '../../../types.ts';

export type HarmonicsIntuitiveStageMode = 'orbit' | 'steps';
export type HarmonicsCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface HarmonicsLiveCoaching {
  text: string;
  tone: HarmonicsCoachingTone;
}

export const HARMONICS_INTUITIVE_SCALES: ReadonlyArray<{
  id: TuningSystem;
  label: string;
}> = [
  { id: 'JUST_INTONATION', label: 'Pure Harmony' },
  { id: 'PYTHAGOREAN', label: 'Open Fifths' },
  { id: 'WELL_TEMPERED', label: 'Warm Classic' },
  { id: '12_TET', label: 'Modern Piano' }
];

export function friendlyScaleLabel(sys: TuningSystem): string {
  switch (sys) {
    case 'JUST_INTONATION':
      return 'Pure Harmony';
    case 'PYTHAGOREAN':
      return 'Open Fifths';
    case 'WELL_TEMPERED':
      return 'Warm Classic';
    case '12_TET':
      return 'Modern Piano';
    case 'MEANTONE':
      return 'Warm Vintage';
    case '19_EDO':
      return 'Fine Steps';
    default:
      return 'Pure Harmony';
  }
}

export interface HarmonicsIntuitiveSummaryInput {
  isSettled: boolean;
  stats: HarmonicSessionStats;
  provenance: HarmonicsProvenance;
  opState: HarmonicsOperationalState;
  tuning: TuningSystem;
  rootNote: string;
  rootReady: boolean;
  records: HarmonicsPersonalRecords;
  isAveragedHrOnly: boolean;
}

export interface HarmonicsIntuitiveSummary {
  ready: boolean;
  musicSweetnessPct: number | null;
  inTuneStepsPct: number;
  relaxingOutBreathPct: number;
  tierLabel: string;
  tierTone: HarmonicsCoachingTone;
  tuningOffsetNorm: number;
  tuningLabel: string;
  noteDisplay: string;
  /** The interval most steps land on, once there is one to name. */
  chordDisplay: string | null;
  noteChordSub: string;
  streakDisplay: string;
  streakSub: string;
}

export interface HarmonicsCoachingInput {
  audioNotice: string | null;
  isMasterMuted: boolean;
  isAudioActive: boolean;
  isAveragedHrOnly: boolean;
  opState: HarmonicsOperationalState;
  validBeats: number;
  dominantName: string | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/** What most of the last steps did. Each single step is shown by the marker, not in words. */
function usualTuning(beats: readonly BeatClassification[]): string {
  const steps = beats.filter(b => !b.isArtifact).slice(-HARMONICS_RECENT_BEATS);
  if (steps.length === 0) return 'Listening';
  const sharp = steps.filter(b => b.deviation > HARMONICS_LOCK_CENTS).length;
  const flat = steps.filter(b => b.deviation < -HARMONICS_LOCK_CENTS).length;
  if (2 * (sharp + flat) <= steps.length) return 'Mostly in tune';
  if (sharp >= 2 * flat) return 'Mostly a little sharp';
  if (flat >= 2 * sharp) return 'Mostly a little flat';
  return 'In and out of tune';
}

export function computeHarmonicsIntuitiveSummary(
  input: HarmonicsIntuitiveSummaryInput
): HarmonicsIntuitiveSummary {
  const ready =
    !input.isAveragedHrOnly &&
    input.isSettled &&
    !input.provenance.signalNoisy &&
    input.opState !== 'STANDBY' &&
    input.opState !== 'STALE';

  const rawSweet =
    0.75 * clamp(input.stats.consonance, 0, 100) +
    0.25 * clamp(input.stats.lockPct, 0, 100);

  // Preserve the flat-RR sympathetic rigidity paradox guard silently under the hood
  const musicSweetnessPct = !ready
    ? null
    : input.stats.isRigidFlatRr
      ? Math.min(42, Math.round(rawSweet * 0.55))
      : clamp(Math.round(rawSweet), 0, 100);

  const inTuneStepsPct = ready
    ? input.stats.isRigidFlatRr
      ? Math.min(45, Math.round(clamp(input.stats.lockPct, 0, 100) * 0.5))
      : clamp(Math.round(input.stats.lockPct), 0, 100)
    : 0;

  const relaxingOutBreathPct = ready ? clamp(Math.round(input.stats.slowPct), 0, 100) : 0;

  let tierLabel = 'Tuning In';
  let tierTone: HarmonicsCoachingTone = 'slate';
  if (ready && musicSweetnessPct !== null) {
    if (input.stats.isRigidFlatRr) {
      tierLabel = 'Needs Breath Swing';
      tierTone = 'amber';
    } else if (musicSweetnessPct >= 72) {
      tierLabel = 'Sweet Chord';
      tierTone = 'teal';
    } else if (musicSweetnessPct >= 45) {
      tierLabel = 'Gentle Harmony';
      tierTone = 'sky';
    } else {
      tierLabel = 'Shifting Notes';
      tierTone = 'amber';
    }
  }

  const last = input.stats.last;
  const rawDev = last && !last.isArtifact && ready ? last.deviation : 0;
  const tuningOffsetNorm = ready && last && !last.isArtifact ? clamp(rawDev / 50, -1, 1) : 0;
  const tuningLabel = ready ? usualTuning(input.stats.beats) : 'Listening';

  const scaleLabel = friendlyScaleLabel(input.tuning);
  const dominant = input.stats.dominant?.name ?? null;
  const chordDisplay = ready && input.rootReady ? dominant : null;
  const noteDisplay = input.rootReady && (chordDisplay || input.provenance.isFresh) ? input.rootNote : 'Waiting for pulse';
  const noteChordSub = ready
    ? `${tuningLabel} on ${scaleLabel}`
    : input.isAveragedHrOnly
      ? 'Heart note active · beat timing needed for chords'
      : `Scale ready: ${scaleLabel}`;

  return {
    ready,
    musicSweetnessPct,
    inTuneStepsPct,
    relaxingOutBreathPct,
    tierLabel,
    tierTone,
    tuningOffsetNorm,
    tuningLabel,
    noteDisplay,
    chordDisplay,
    noteChordSub,
    streakDisplay: `${input.stats.currentPureLockStreakBeats} beats in tune`,
    streakSub:
      input.records.bestConsonancePct > 0
        ? `Best sweetness: ${Math.round(input.records.bestConsonancePct)}%`
        : 'Your best is saved here with a strap'
  };
}

export function buildHarmonicsIntuitiveCoaching(
  input: HarmonicsCoachingInput
): HarmonicsLiveCoaching {
  if (input.audioNotice) {
    return { text: input.audioNotice, tone: 'amber' };
  }
  if (input.isMasterMuted && input.isAudioActive) {
    return {
      text: 'App sound is muted in the top header. Unmute when you want to listen.',
      tone: 'amber'
    };
  }
  if (input.isAveragedHrOnly) {
    return {
      text: 'Your sensor sends averaged heart speed. You can still listen to your calm root note and follow the 6/min Breath Guide.',
      tone: 'amber'
    };
  }
  if (input.opState === 'STANDBY') {
    return {
      text: 'Connect a chest strap or Demo Mode to turn your heartbeat rhythm into gentle musical chords.',
      tone: 'neutral'
    };
  }
  if (input.opState === 'STALE') {
    return {
      text: 'Heartbeat signal paused briefly -- waiting for fresh beats to continue your chord.',
      tone: 'amber'
    };
  }
  if (input.opState === 'SQI_GATED') {
    return {
      text: 'Adjust your chest strap and rest still briefly while your beats settle.',
      tone: 'amber'
    };
  }
  if (input.opState === 'WARMUP') {
    const done = Math.min(8, Math.max(0, input.validBeats));
    return {
      text: `Listening to your first heartbeats (${done} of 8) to tune your heart note.`,
      tone: 'sky'
    };
  }
  if (input.opState === 'RIGID_FLAT_RR') {
    return {
      text: 'Your beats are nearly identical right now -- gentle, longer exhales help restore natural ebb and flow.',
      tone: 'amber'
    };
  }
  if (input.opState === 'PURE_LOCK' || input.opState === 'CONSONANT') {
    return {
      text: `Your heartbeat is stepping cleanly through a ${input.dominantName || 'sweet interval'} -- keep your exhale unforced.`,
      tone: 'teal'
    };
  }
  return {
    text: 'Soften each out-breath and let it run a little longer so rough steps settle into pleasant chords.',
    tone: 'sky'
  };
}

export interface HarmonicsDialDrawOptions {
  pct: number | null;
  tierLabel: string;
  tierTone: HarmonicsCoachingTone;
  ready: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawHarmonicsSweetnessDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: HarmonicsDialDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(44, Math.min(width, height) * 0.41);
  const trackWidth = Math.max(8, radius * 0.145);

  const trackColor = opts.isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const accentColor =
    opts.tierTone === 'teal'
      ? opts.isDarkMode ? '#34d399' : '#059669'
      : opts.tierTone === 'sky'
        ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
        : opts.tierTone === 'amber'
          ? opts.isDarkMode ? '#fbbf24' : '#d97706'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const breath = opts.ready ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.6) : 0;

  // Soft outer harmonic ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius + trackWidth * 0.72 + breath * 3, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode
    ? `rgba(52, 211, 153, ${(0.07 + breath * 0.09).toFixed(3)})`
    : `rgba(5, 150, 105, ${(0.07 + breath * 0.08).toFixed(3)})`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Track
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

  // Inner faint chord ring
  const innerR = radius - trackWidth * 1.18;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(52, 211, 153, 0.14)' : 'rgba(5, 150, 105, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Strictly 2 centered lines inside ring: numeric/% or '--' (no descenders) + uppercase label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.115))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(
    opts.pct !== null ? 'SWEETNESS' : 'TUNING IN',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.60)
  );
}
