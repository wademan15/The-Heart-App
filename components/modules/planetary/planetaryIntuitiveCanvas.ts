/**
 * Pure mood labels, 0-100% alignment math, plain-language coaching, and
 * 60 fps cyan-teal orbital ring-dial renderer for Harmonic Drone (`tuner`).
 *
 * Strictly zero DOM/React dependencies so unit tests execute directly under
 * `node --experimental-strip-types --test`.
 */
import type { TunerOperationalEval } from '../../../services/tunerDsp.ts';

export type PlanetaryMoodFamily = 'EARTH' | 'COSMIC' | 'FLOW' | 'INSIGHT';
export type PlanetaryIntuitiveStageMode = 'rings' | 'drift';
export type PlanetaryCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface PlanetaryLiveCoaching {
  text: string;
  tone: PlanetaryCoachingTone;
}

export const PLANETARY_MOOD_OPTIONS: ReadonlyArray<{
  id: PlanetaryMoodFamily;
  label: string;
  toneHint: string;
}> = [
  { id: 'EARTH', label: 'Earth Calm', toneHint: 'Deep grounded hum' },
  { id: 'COSMIC', label: 'Warm Fifths', toneHint: 'Open fifth intervals' },
  { id: 'FLOW', label: 'Golden Flow', toneHint: 'Soft rolling warmth' },
  { id: 'INSIGHT', label: 'Bright Air', toneHint: 'Clear upper shimmer' }
];

export function friendlyMoodLabel(family: string | null | undefined): string {
  switch (family) {
    case 'COSMIC':
      return 'Warm Fifths';
    case 'FLOW':
      return 'Golden Flow';
    case 'INSIGHT':
      return 'Bright Air';
    default:
      return 'Earth Calm';
  }
}

export interface PlanetaryIntuitiveSummaryInput {
  opEval: TunerOperationalEval;
  exciterBpm: number;
  lockQualityPct: number;
  referenceScore: number | null;
  coherence: number;
  hasActiveLock: boolean;
  activeFamily: PlanetaryMoodFamily | null;
  selectedMood: PlanetaryMoodFamily;
  lockStreakSec: number;
  sessionBestStreakSec: number;
  isPreviewActive: boolean;
}

export interface PlanetaryIntuitiveSummary {
  ready: boolean;
  droneAlignmentPct: number | null;
  toneMatchPct: number;
  breathCoherencePct: number;
  tierLabel: string;
  tierTone: PlanetaryCoachingTone;
  tempoDisplay: string;
  tempoSub: string;
  streakDisplay: string;
  streakSub: string;
}

export interface PlanetaryCoachingInput {
  audioNotice: string | null;
  masterMuted: boolean;
  audioEnabled: boolean;
  opEval: TunerOperationalEval;
  validRrCount: number;
  exciterBpm: number;
  selectedMood: PlanetaryMoodFamily;
  activeFamily: PlanetaryMoodFamily | null;
  isPreviewActive: boolean;
  nearestTargetBpm: number | null;
  nearestDeltaBpm: number | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const formatDur = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function computePlanetaryIntuitiveSummary(
  input: PlanetaryIntuitiveSummaryInput
): PlanetaryIntuitiveSummary {
  const ready =
    input.opEval.canLock &&
    input.exciterBpm > 25 &&
    input.opEval.state !== 'SQI_GATED' &&
    input.opEval.state !== 'STALE';

  const toneMatchPct = ready ? clamp(Math.round(input.lockQualityPct), 0, 100) : 0;
  const refPct =
    input.referenceScore !== null && Number.isFinite(input.referenceScore)
      ? clamp(Math.round(input.referenceScore), 0, 100)
      : toneMatchPct;
  const droneAlignmentPct = ready
    ? clamp(Math.round(0.65 * toneMatchPct + 0.35 * refPct), 0, 100)
    : null;
  const breathCoherencePct = ready ? clamp(Math.round(input.coherence), 0, 100) : 0;

  let tierLabel = 'Listening';
  let tierTone: PlanetaryCoachingTone = 'slate';
  if (ready && droneAlignmentPct !== null) {
    if (input.hasActiveLock || droneAlignmentPct >= 75) {
      tierLabel = 'In Tune';
      tierTone = 'teal';
    } else if (droneAlignmentPct >= 45) {
      tierLabel = 'Drifting Close';
      tierTone = 'sky';
    } else {
      tierLabel = 'Gentle Drift';
      tierTone = 'amber';
    }
  }

  const activeMoodLabel = friendlyMoodLabel(input.activeFamily ?? input.selectedMood);
  const tempoDisplay =
    ready && input.exciterBpm > 0
      ? `${Math.round(input.exciterBpm)} beats/min`
      : 'Waiting for pulse';
  const tempoSub = input.isPreviewActive
    ? `Preview pace · ${activeMoodLabel}`
    : !ready
      ? 'Connect a strap or tap 60 BPM Preview'
      : input.hasActiveLock
        ? `In tune with ${activeMoodLabel}`
        : `Drifting gently near ${activeMoodLabel}`;

  return {
    ready,
    droneAlignmentPct,
    toneMatchPct,
    breathCoherencePct,
    tierLabel,
    tierTone,
    tempoDisplay,
    tempoSub,
    streakDisplay: formatDur(input.lockStreakSec),
    streakSub: `Best: ${formatDur(input.sessionBestStreakSec)} · Stereo headphones`
  };
}

export function buildPlanetaryIntuitiveCoaching(
  input: PlanetaryCoachingInput
): PlanetaryLiveCoaching {
  if (input.audioNotice) {
    return { text: input.audioNotice, tone: 'amber' };
  }
  if (input.masterMuted && input.audioEnabled) {
    return {
      text: 'App sound is muted in the top header. Unmute when you want to listen.',
      tone: 'amber'
    };
  }
  const moodLabel = friendlyMoodLabel(input.activeFamily ?? input.selectedMood);
  if (input.opEval.state === 'DISCONNECTED') {
    return {
      text: 'Connect a heart strap or tap 60 BPM Preview to listen to soft, heart-paced tones.',
      tone: 'neutral'
    };
  }
  if (input.opEval.state === 'WARMUP') {
    const done = Math.min(4, Math.max(0, input.validRrCount));
    return {
      text: `Settling onto your live heartbeat rhythm (${done} of 4 beats).`,
      tone: 'sky'
    };
  }
  if (input.opEval.state === 'SQI_GATED') {
    return {
      text: 'Adjust your strap and sit still briefly while your heartbeat settles.',
      tone: 'amber'
    };
  }
  if (input.opEval.state === 'STALE') {
    return {
      text: 'Heartbeat feed paused briefly -- checking sensor contact.',
      tone: 'amber'
    };
  }
  if (input.opEval.state === 'LOCKED' || input.activeFamily) {
    return {
      text: `Holding ${moodLabel} harmony at ${input.exciterBpm.toFixed(1)} beats/min -- keep breathing slowly with stereo headphones.`,
      tone: 'teal'
    };
  }
  if (input.isPreviewActive) {
    return {
      text: `Playing soft ${moodLabel} preview at ${input.exciterBpm.toFixed(0)} beats/min with stereo headphones.`,
      tone: 'sky'
    };
  }
  if (input.nearestTargetBpm !== null && input.nearestDeltaBpm !== null) {
    return {
      text: `Easy exhales gently guide your heart rate toward the ${moodLabel} ring (${input.nearestTargetBpm.toFixed(0)} beats/min).`,
      tone: 'sky'
    };
  }
  return {
    text: `Gentle ${moodLabel} soundscape ready -- start slow breathing to drift into tune.`,
    tone: 'slate'
  };
}

export interface PlanetaryDialDrawOptions {
  pct: number | null;
  tierLabel: string;
  tierTone: PlanetaryCoachingTone;
  moodLabel: string;
  ready: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawPlanetaryAlignmentDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: PlanetaryDialDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(44, Math.min(width, height) * 0.41);
  const trackWidth = Math.max(8, radius * 0.145);

  const trackColor = opts.isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const accentColor =
    opts.tierTone === 'teal'
      ? opts.isDarkMode ? '#22d3ee' : '#0891b2'
      : opts.tierTone === 'sky'
        ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
        : opts.tierTone === 'amber'
          ? opts.isDarkMode ? '#fbbf24' : '#d97706'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const breath = opts.ready ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.4) : 0;

  // Faint orbital outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius + trackWidth * 0.8 + breath * 3, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode
    ? `rgba(34, 211, 238, ${(0.08 + breath * 0.10).toFixed(3)})`
    : `rgba(8, 145, 178, ${(0.07 + breath * 0.08).toFixed(3)})`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Background track
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  // Progress arc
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

  // Concentric inner orbital ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius - trackWidth * 1.2, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(56, 189, 248, 0.14)' : 'rgba(2, 132, 199, 0.12)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center numeric reading
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.50)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : 'Standby', cx, cy - radius * 0.12);

  // Label
  ctx.fillStyle = opts.isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(8.5, Math.round(radius * 0.115))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('HARMONIC ALIGNMENT', cx, cy + radius * 0.20);

  // Mood / tier sublabel
  ctx.fillStyle = accentColor;
  ctx.font = `600 ${Math.max(10, Math.round(radius * 0.135))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(opts.ready ? opts.tierLabel : opts.moodLabel, cx, cy + radius * 0.42);
}
